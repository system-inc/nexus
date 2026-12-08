// Holds compress and decompress to what each format's own tools read and write, and decompress to the failure it
// answers for data too large, cut off or not of its format, as a value.

// Dependencies - Node
import * as NodeZlib from 'node:zlib';

// Dependencies - Nexus
import { concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import {
    compress,
    compressInPieces,
    type CompressionFormatType,
    decompress,
    decompressInPieces,
} from '@nexus/source/encoding/compression/Compression';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';
import type { TestRandom } from '@nexus/source/testing/TestRandom';

const formats: readonly { readonly name: string; readonly format: CompressionFormatType }[] = [
    { name: 'Zstandard', format: 'Zstandard' },
    { name: 'Gzip', format: 'Gzip' },
    { name: 'Deflate', format: 'Deflate' },
];

// Text that compresses well, long enough to span more than one of zlib's pieces of output.
const repeatedText = 'the quick brown fox jumps over the lazy dog. '.repeat(2_000);

// Bytes that don't compress, drawn from the case's seeded randomness, so a zstd frame holds raw blocks among its own.
function randomBytes(random: TestRandom, length: number): Uint8Array {
    const bytes = new Uint8Array(length);
    random.fillBytes(bytes);
    return bytes;
}

// Words drawn from the case's randomness out of a few dozen, text whose repeats lie far apart and vary, where a higher
// level finds more of them than a lower one; a text that only repeats one sentence is as small at every level.
function wordyText(random: TestRandom): string {
    const words = 'amber birch cedar delta ember fable grove harbor island jasper kettle lantern meadow north orchard'
        .split(' ')
        .flatMap(function(word) {
            return [word, `${word}s`, `${word}ed`];
        });
    return Array.from({ length: 40_000 }, function() {
        return random.pick(words);
    }).join(' ');
}

// The same bytes with one byte in the middle flipped, so a checksum or the data itself no longer holds.
function damaged(bytes: Uint8Array): Uint8Array {
    const copy = bytes.slice();
    const middle = Math.floor(copy.length / 2);
    copy[middle] = (copy[middle] ?? 0) ^ 0xff;
    return copy;
}

// A zstd frame written in pieces through Node's stream, which knows no size ahead, so its header names a window rather
// than the content's size, as the zstd command's frames do for a pipe.
async function zstandardFrameInPieces(pieces: readonly Uint8Array[]): Promise<Uint8Array> {
    const compressor = NodeZlib.createZstdCompress();
    const written: Uint8Array[] = [];
    compressor.on('data', function(piece: Uint8Array) {
        written.push(piece);
    });
    const ended = new Promise<void>(function(resolve, reject) {
        compressor.on('end', resolve);
        compressor.on('error', reject);
    });
    for(const piece of pieces) {
        compressor.write(piece);
    }
    compressor.end();
    await ended;
    return concatenateBytes(written);
}

Test.group('compress and decompress', function() {
    Test.table('gives back the bytes compressed, in each format', formats, function(testContext, row) {
        const content = concatenateBytes([utf8ToBytes(repeatedText), randomBytes(testContext.random, 70_000)]);
        const compressed = compress(content, { format: row.format });
        const decompressed = decompress(compressed, { format: row.format, maximumBytes: content.length });
        Assert.succeeded(decompressed);
        Assert.equal(decompressed.bytes, content);
    });

    Test.table('compresses text as UTF-8', formats, function(testContext, row) {
        const decompressed = decompress(compress('naïve ✓', { format: row.format }), {
            format: row.format,
            maximumBytes: 100,
        });
        Assert.succeeded(decompressed);
        Assert.equal(decompressed.bytes, utf8ToBytes('naïve ✓'));
    });

    Test.table('gives back nothing compressed as nothing, with a bound of zero', formats, function(testContext, row) {
        const decompressed = decompress(compress(new Uint8Array(0), { format: row.format }), {
            format: row.format,
            maximumBytes: 0,
        });
        Assert.succeeded(decompressed);
        Assert.equal(decompressed.bytes.length, 0);
    });

    Test.table(
        'compresses smaller at a higher level, and reads both back',
        [
            { name: 'Zstandard', format: 'Zstandard', low: 1, high: 19 },
            { name: 'Gzip', format: 'Gzip', low: 0, high: 9 },
            { name: 'Deflate', format: 'Deflate', low: 0, high: 9 },
        ] as const,
        function(testContext, row) {
            const content = utf8ToBytes(wordyText(testContext.random));
            const low = compress(content, { format: row.format, level: row.low });
            const high = compress(content, { format: row.format, level: row.high });
            Assert.true(high.length < low.length, `level ${String(row.high)} is smaller than level ${String(row.low)}`);
            for(const compressed of [low, high]) {
                const decompressed = decompress(compressed, { format: row.format, maximumBytes: content.length });
                Assert.succeeded(decompressed);
                Assert.equal(decompressed.bytes, content);
            }
        },
    );

    Test.table(
        "refuses a level outside the format's range, which Node would clamp or throw for unseen",
        [
            { name: 'Zstandard below 1', format: 'Zstandard', level: 0 },
            { name: 'Zstandard past 22', format: 'Zstandard', level: 23 },
            { name: 'Gzip past 9', format: 'Gzip', level: 10 },
            { name: 'Deflate below 0', format: 'Deflate', level: -1 },
            { name: 'a fraction', format: 'Gzip', level: 4.5 },
        ] as const,
        function(testContext, row) {
            Assert.throws(
                function() {
                    compress(repeatedText, { format: row.format, level: row.level });
                },
                { name: 'RangeError', message: /level is a whole number from/ },
            );
        },
    );
});

Test.group('compress', function() {
    Test.case('writes Gzip and Deflate that Node reads, and zstd that carries its checksum', function() {
        Assert.equal(new TextDecoder().decode(NodeZlib.gunzipSync(compress('gzip', { format: 'Gzip' }))), 'gzip');
        Assert.equal(
            new TextDecoder().decode(NodeZlib.inflateSync(compress('deflate', { format: 'Deflate' }))),
            'deflate',
        );
        const zstandard = compress('zstd', { format: 'Zstandard' });
        // The frame header's descriptor byte follows the four magic bytes; its bit 2 says a checksum ends the frame.
        Assert.equal((zstandard[4] ?? 0) & 0b100, 0b100);
        Assert.equal(new TextDecoder().decode(NodeZlib.zstdDecompressSync(zstandard)), 'zstd');
    });
});

Test.group('decompress', function() {
    Test.table('answers TooLarge for data past maximumBytes, and Success at it', formats, function(testContext, row) {
        const content = utf8ToBytes(repeatedText);
        const compressed = compress(content, { format: row.format });
        const over = decompress(compressed, { format: row.format, maximumBytes: content.length - 1 });
        Assert.failed(over, {
            message: `the ${row.format} data decompresses to more than ${String(content.length - 1)} bytes`,
        });
        Assert.equal(over.failure, 'TooLarge');
        Assert.succeeded(decompress(compressed, { format: row.format, maximumBytes: content.length }));
    });

    Test.table(
        'answers TooLarge for a small file that decompresses huge, without making all of it',
        formats,
        function(testContext, row) {
            const compressed = compress(new Uint8Array(64 * 1024 * 1024), { format: row.format });
            Assert.atMost(compressed.length, 128 * 1024);
            const result = decompress(compressed, { format: row.format, maximumBytes: 1024 * 1024 });
            Assert.failed(result);
            Assert.equal(result.failure, 'TooLarge');
        },
    );

    Test.table('answers Truncated for data cut off before its end', formats, function(testContext, row) {
        const compressed = compress(
            concatenateBytes([utf8ToBytes(repeatedText), randomBytes(testContext.random, 20_000)]),
            { format: row.format },
        );
        for(const length of [0, 3, 10, Math.floor(compressed.length / 2), compressed.length - 1]) {
            const result = decompress(compressed.subarray(0, length), {
                format: row.format,
                maximumBytes: 1024 * 1024,
            });
            Assert.failed(result, { message: `the ${row.format} data is cut off before its end` });
            Assert.equal(result.failure, 'Truncated', `cut to ${String(length)} bytes`);
        }
    });

    Test.table('answers Invalid for bytes that are not the format', formats, function(testContext, row) {
        const result = decompress(utf8ToBytes('plain text, never compressed'), {
            format: row.format,
            maximumBytes: 1024,
        });
        Assert.failed(result, { message: new RegExp(`^the data is not valid ${row.format}: `) });
        Assert.equal(result.failure, 'Invalid');
    });

    Test.table('answers Invalid for data damaged in the middle', formats, function(testContext, row) {
        const compressed = compress(
            concatenateBytes([utf8ToBytes(repeatedText), randomBytes(testContext.random, 20_000)]),
            { format: row.format },
        );
        const result = decompress(damaged(compressed), { format: row.format, maximumBytes: 1024 * 1024 });
        Assert.failed(result);
        Assert.equal(result.failure, 'Invalid');
    });

    Test.case('reads every zstd frame of several, where Node reads only the first', function() {
        const frames = concatenateBytes([
            compress('first ', { format: 'Zstandard' }),
            NodeZlib.zstdCompressSync('second '),
            compress('third', { format: 'Zstandard' }),
        ]);
        Assert.equal(NodeZlib.zstdDecompressSync(frames).length, 'first '.length);
        const result = decompress(frames, { format: 'Zstandard', maximumBytes: 100 });
        Assert.succeeded(result);
        Assert.equal(new TextDecoder().decode(result.bytes), 'first second third');
    });

    Test.case('answers Truncated for a zstd frame cut off, where Node answers nothing as a success', function() {
        const compressed = NodeZlib.zstdCompressSync(repeatedText);
        const cut = compressed.subarray(0, compressed.length - 1);
        Assert.equal(NodeZlib.zstdDecompressSync(cut).length, 0);
        const result = decompress(cut, { format: 'Zstandard', maximumBytes: repeatedText.length });
        Assert.failed(result);
        Assert.equal(result.failure, 'Truncated');
    });

    Test.case('reads a zstd frame Node wrote without a checksum, as the house has kept them', function() {
        const result = decompress(NodeZlib.zstdCompressSync(repeatedText), {
            format: 'Zstandard',
            maximumBytes: repeatedText.length,
        });
        Assert.succeeded(result);
        Assert.equal(result.bytes, utf8ToBytes(repeatedText));
    });

    Test.case(
        'reads a zstd frame written in pieces, whose header names a window rather than a size',
        async function(testContext) {
            const pieces = [
                utf8ToBytes(repeatedText),
                randomBytes(testContext.random, 300_000),
                new Uint8Array(200_000),
            ];
            const frame = await zstandardFrameInPieces(pieces);
            // A descriptor byte with no single-segment bit is followed by a window descriptor, which this frame has.
            Assert.equal((frame[4] ?? 0) & 0b10_0000, 0);
            const content = concatenateBytes(pieces);
            const result = decompress(frame, { format: 'Zstandard', maximumBytes: content.length });
            Assert.succeeded(result);
            Assert.equal(result.bytes, content);
        },
    );

    Test.case('skips a skippable zstd frame, as the format says a reader does', function() {
        // Magic 0x184D2A53, then four bytes of length, little-endian, then that many bytes of anything.
        const skippable = new Uint8Array([0x53, 0x2a, 0x4d, 0x18, 3, 0, 0, 0, 0xaa, 0xbb, 0xcc]);
        const result = decompress(concatenateBytes([skippable, compress('kept', { format: 'Zstandard' })]), {
            format: 'Zstandard',
            maximumBytes: 100,
        });
        Assert.succeeded(result);
        Assert.equal(new TextDecoder().decode(result.bytes), 'kept');
    });

    Test.case('answers Invalid for bytes after the last zstd frame, which the zstd command refuses too', function() {
        const result = decompress(concatenateBytes([compress('kept', { format: 'Zstandard' }), utf8ToBytes('junk')]), {
            format: 'Zstandard',
            maximumBytes: 100,
        });
        Assert.failed(result, { message: /^the data is not valid Zstandard: / });
        Assert.equal(result.failure, 'Invalid');
    });

    Test.case('holds maximumBytes across every zstd frame together', function() {
        const frames = concatenateBytes([
            compress('12345', { format: 'Zstandard' }),
            compress('678', { format: 'Zstandard' }),
        ]);
        const over = decompress(frames, { format: 'Zstandard', maximumBytes: 7 });
        Assert.failed(over);
        Assert.equal(over.failure, 'TooLarge');
        Assert.succeeded(decompress(frames, { format: 'Zstandard', maximumBytes: 8 }));
    });

    Test.case('reads every Gzip member of several, as gzip -d does', function() {
        const members = concatenateBytes([compress('one ', { format: 'Gzip' }), compress('two', { format: 'Gzip' })]);
        const result = decompress(members, { format: 'Gzip', maximumBytes: 100 });
        Assert.succeeded(result);
        Assert.equal(new TextDecoder().decode(result.bytes), 'one two');
    });

    Test.case("leaves bytes after a Deflate stream's end unread, as a git pack's next entry follows one", function() {
        const result = decompress(concatenateBytes([compress('object', { format: 'Deflate' }), utf8ToBytes('next')]), {
            format: 'Deflate',
            maximumBytes: 100,
        });
        Assert.succeeded(result);
        Assert.equal(new TextDecoder().decode(result.bytes), 'object');
    });

    Test.table(
        'refuses a maximumBytes that is not a whole number from zero',
        [
            { name: 'below zero', maximumBytes: -1 },
            { name: 'a fraction', maximumBytes: 1.5 },
            { name: 'not a number', maximumBytes: Number.NaN },
            { name: 'past a safe whole number', maximumBytes: 2 ** 53 },
        ],
        function(testContext, row) {
            Assert.throws(
                function() {
                    return decompress(compress('text', { format: 'Gzip' }), {
                        format: 'Gzip',
                        maximumBytes: row.maximumBytes,
                    });
                },
                { name: 'RangeError', message: /maximumBytes is a whole number from 0/ },
            );
        },
    );
});

// Content of several file pieces, text that compresses and bytes that don't, so a zstd frame holds raw blocks too.
function mixedContent(random: TestRandom): Uint8Array {
    return concatenateBytes([
        utf8ToBytes(wordyText(random)),
        randomBytes(random, 300_000),
        utf8ToBytes(repeatedText),
        new Uint8Array(200_000),
    ]);
}

// The bytes as a stream of pieces of sizes drawn from the case's randomness, some of one byte, so headers are split.
async function* inRandomPieces(bytes: Uint8Array, random: TestRandom): AsyncGenerator<Uint8Array, void, undefined> {
    let offset = 0;
    while(offset < bytes.length) {
        const length = random.pick([1, 2, 3, 7, 1_000, 65_536]);
        yield bytes.subarray(offset, offset + length);
        offset += length;
    }
}

// The bytes as one stream piece, which a stream source of a whole buffer is.
async function* asOnePiece(bytes: Uint8Array): AsyncGenerator<Uint8Array, void, undefined> {
    yield bytes;
}

// A write function that keeps every piece, and the bytes it was handed, joined.
function collector(): {
    readonly write: (bytes: Uint8Array) => void | Promise<void>;
    readonly bytes: () => Uint8Array;
} {
    const pieces: Uint8Array[] = [];
    return {
        write: function(bytes) {
            pieces.push(bytes.slice());
        },
        bytes: function() {
            return concatenateBytes(pieces);
        },
    };
}

// A file's bytes as a plain Uint8Array, which compares equal to the same bytes where File.readBytes's Buffer doesn't.
function fileBytes(path: string): Uint8Array {
    const read = File.readBytes(path);
    Assert.succeeded(read);
    return new Uint8Array(read.bytes);
}

// The names in a directory, so a case can say a failed write left nothing beside its destination.
function namesIn(directory: string): readonly string[] {
    const listed = Directory.list(directory);
    Assert.succeeded(listed);
    return listed.entries
        .map(function(entry) {
            return entry.name;
        })
        .sort();
}

// The zstd command, found on the PATH or in Homebrew's bin, or undefined on a machine without it.
const zstdCommand =
    Program.findOnPath('zstd', process.env.PATH) ?? Program.findOnPath('zstd', '/opt/homebrew/bin:/usr/local/bin');

Test.group('compressInPieces and decompressInPieces', function() {
    Test.table('give back a file compressed to a file, in each format', formats, async function(testContext, row) {
        const directory = testContext.temporaryDirectory();
        const content = mixedContent(testContext.random);
        const sourcePath = Path.join(directory, 'content.bin');
        const compressedPath = Path.join(directory, 'content.compressed');
        const restoredPath = Path.join(directory, 'restored.bin');
        Assert.succeeded(File.write(sourcePath, content));
        const compressed = await compressInPieces(
            { path: sourcePath },
            { path: compressedPath },
            { format: row.format },
        );
        Assert.succeeded(compressed);
        Assert.equal(compressed.readBytes, content.length);
        const compressedBytes = File.readBytes(compressedPath);
        Assert.succeeded(compressedBytes);
        Assert.equal(compressed.writtenBytes, compressedBytes.bytes.length);
        // What the whole-buffer reader reads, so the two forms write one format.
        const whole = decompress(compressedBytes.bytes, { format: row.format, maximumBytes: content.length });
        Assert.succeeded(whole);
        Assert.equal(whole.bytes, content);
        const restored = await decompressInPieces(
            { path: compressedPath },
            { path: restoredPath },
            {
                format: row.format,
                maximumBytes: content.length,
            },
        );
        Assert.succeeded(restored);
        Assert.equal(restored.writtenBytes, content.length);
        Assert.equal(fileBytes(restoredPath), content);
        Assert.equal(namesIn(directory), ['content.bin', 'content.compressed', 'restored.bin']);
    });

    Test.table(
        'read a stream in pieces of any size, headers split across them, into a write function',
        formats,
        async function(testContext, row) {
            const content = mixedContent(testContext.random);
            const compressedCollector = collector();
            Assert.succeeded(
                await compressInPieces({ pieces: inRandomPieces(content, testContext.random) }, compressedCollector, {
                    format: row.format,
                    level: row.format === 'Zstandard' ? 9 : 6,
                }),
            );
            const restoredCollector = collector();
            const restored = await decompressInPieces(
                { pieces: inRandomPieces(compressedCollector.bytes(), testContext.random) },
                restoredCollector,
                { format: row.format, maximumBytes: content.length },
            );
            Assert.succeeded(restored);
            Assert.equal(restoredCollector.bytes(), content);
        },
    );

    Test.table(
        'give back nothing compressed as nothing, with a bound of zero',
        formats,
        async function(testContext, row) {
            const restoredCollector = collector();
            const restored = await decompressInPieces(
                { pieces: asOnePiece(compress(new Uint8Array(0), { format: row.format })) },
                restoredCollector,
                { format: row.format, maximumBytes: 0 },
            );
            Assert.succeeded(restored);
            Assert.equal(restoredCollector.bytes().length, 0);
        },
    );

    Test.table(
        'answer Truncated for data cut off before its end, and for none at all',
        formats,
        async function(testContext, row) {
            const compressed = compress(mixedContent(testContext.random), { format: row.format });
            // cohere-disable-next-line nexus/performance-no-independent-await-in-loop -- each cut draws its pieces from the case's seeded randomness in turn, so a rerun with the seed draws the same ones
            for(const length of [0, 3, 10, Math.floor(compressed.length / 2), compressed.length - 1]) {
                const result = await decompressInPieces(
                    { pieces: inRandomPieces(compressed.subarray(0, length), testContext.random) },
                    collector(),
                    { format: row.format, maximumBytes: 4 * 1024 * 1024 },
                );
                Assert.failed(result, { message: `the ${row.format} data is cut off before its end` });
                Assert.equal(result.failure, 'Truncated', `cut to ${String(length)} bytes`);
            }
        },
    );

    Test.table('answer Invalid for bytes that are not the format', formats, async function(testContext, row) {
        const result = await decompressInPieces(
            { pieces: asOnePiece(utf8ToBytes('plain text, never compressed')) },
            collector(),
            { format: row.format, maximumBytes: 1024 },
        );
        Assert.failed(result, { message: new RegExp(`^the data is not valid ${row.format}: `) });
        Assert.equal(result.failure, 'Invalid');
    });

    Test.table('answer Invalid for data damaged in the middle', formats, async function(testContext, row) {
        const compressed = compress(
            concatenateBytes([utf8ToBytes(repeatedText), randomBytes(testContext.random, 20_000)]),
            { format: row.format },
        );
        const result = await decompressInPieces({ pieces: asOnePiece(damaged(compressed)) }, collector(), {
            format: row.format,
            maximumBytes: 1024 * 1024,
        });
        Assert.failed(result);
        Assert.equal(result.failure, 'Invalid');
    });

    Test.table(
        'answer TooLarge past maximumBytes, writing nothing past it, and leave no file behind',
        formats,
        async function(testContext, row) {
            const directory = testContext.temporaryDirectory();
            const compressedPath = Path.join(directory, 'zeros.compressed');
            Assert.succeeded(
                File.write(compressedPath, compress(new Uint8Array(64 * 1024 * 1024), { format: row.format })),
            );
            const restoredCollector = collector();
            const streamed = await decompressInPieces({ path: compressedPath }, restoredCollector, {
                format: row.format,
                maximumBytes: 1024 * 1024,
            });
            Assert.failed(streamed, {
                message: `the ${row.format} data decompresses to more than ${String(1024 * 1024)} bytes`,
            });
            Assert.equal(streamed.failure, 'TooLarge');
            Assert.atMost(restoredCollector.bytes().length, 1024 * 1024);
            const filed = await decompressInPieces(
                { path: compressedPath },
                { path: Path.join(directory, 'zeros.bin') },
                { format: row.format, maximumBytes: 1024 * 1024 },
            );
            Assert.failed(filed);
            Assert.equal(filed.failure, 'TooLarge');
            Assert.equal(namesIn(directory), ['zeros.compressed']);
        },
    );

    Test.case(
        'reads every zstd frame of several, skippable ones passed over, and holds the bound across them',
        async function() {
            // Magic 0x184D2A53, then four bytes of length, little-endian, then that many bytes of anything.
            const skippable = new Uint8Array([0x53, 0x2a, 0x4d, 0x18, 3, 0, 0, 0, 0xaa, 0xbb, 0xcc]);
            const frames = concatenateBytes([
                compress('first ', { format: 'Zstandard' }),
                skippable,
                NodeZlib.zstdCompressSync('second '),
                compress('third', { format: 'Zstandard' }),
            ]);
            const restoredCollector = collector();
            const restored = await decompressInPieces({ pieces: asOnePiece(frames) }, restoredCollector, {
                format: 'Zstandard',
                maximumBytes: 'first second third'.length,
            });
            Assert.succeeded(restored);
            Assert.equal(new TextDecoder().decode(restoredCollector.bytes()), 'first second third');
            const over = await decompressInPieces({ pieces: asOnePiece(frames) }, collector(), {
                format: 'Zstandard',
                maximumBytes: 'first second third'.length - 1,
            });
            Assert.failed(over);
            Assert.equal(over.failure, 'TooLarge');
        },
    );

    Test.case(
        'answers Invalid for bytes after the last zstd frame, which the zstd command refuses too',
        async function() {
            const results = await Promise.all(
                ['j', 'junk', 'junk after the frame'].map(function(junk) {
                    return decompressInPieces(
                        {
                            pieces: asOnePiece(
                                concatenateBytes([compress('kept', { format: 'Zstandard' }), utf8ToBytes(junk)]),
                            ),
                        },
                        collector(),
                        { format: 'Zstandard', maximumBytes: 100 },
                    );
                }),
            );
            for(const result of results) {
                Assert.failed(result, {
                    message: 'the data is not valid Zstandard: bytes that are no frame follow its last frame',
                });
                Assert.equal(result.failure, 'Invalid');
            }
        },
    );

    Test.case('answers Truncated for a zstd frame cut off, where Node answers nothing as a success', async function() {
        const compressed = NodeZlib.zstdCompressSync(repeatedText);
        const result = await decompressInPieces(
            { pieces: asOnePiece(compressed.subarray(0, compressed.length - 1)) },
            collector(),
            { format: 'Zstandard', maximumBytes: repeatedText.length },
        );
        Assert.failed(result);
        Assert.equal(result.failure, 'Truncated');
    });

    Test.table(
        'answer Interrupted for a source that fails before its end, and leave no file behind',
        formats,
        async function(testContext, row) {
            const directory = testContext.temporaryDirectory();
            const compressed = compress(mixedContent(testContext.random), { format: row.format });
            async function* failing(): AsyncGenerator<Uint8Array, void, undefined> {
                yield compressed.subarray(0, 1000);
                throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
            }
            const decompressed = await decompressInPieces(
                { pieces: failing() },
                { path: Path.join(directory, 'restored.bin') },
                { format: row.format, maximumBytes: 4 * 1024 * 1024 },
            );
            Assert.failed(decompressed, { message: 'the input failed before its end: read ECONNRESET' });
            Assert.has(decompressed, { failure: 'Interrupted', code: 'ECONNRESET' });
            const compressedAgain = await compressInPieces(
                { pieces: failing() },
                { path: Path.join(directory, 'again.compressed') },
                { format: row.format },
            );
            Assert.failed(compressedAgain);
            Assert.equal(compressedAgain.failure, 'Interrupted');
            Assert.empty(namesIn(directory));
        },
    );

    Test.case('answers Missing for a source file that is not there', async function(testContext) {
        const directory = testContext.temporaryDirectory();
        const result = await decompressInPieces(
            { path: Path.join(directory, 'absent.zst') },
            { path: Path.join(directory, 'restored.bin') },
            { format: 'Zstandard', maximumBytes: 100 },
        );
        Assert.failed(result);
        Assert.equal(result.failure, 'Missing');
        Assert.empty(namesIn(directory));
    });

    Test.case('leaves a file at the destination as it was when the read fails', async function(testContext) {
        const directory = testContext.temporaryDirectory();
        const destinationPath = Path.join(directory, 'kept.bin');
        Assert.succeeded(File.write(destinationPath, 'what was there'));
        const result = await decompressInPieces(
            { pieces: asOnePiece(utf8ToBytes('never compressed')) },
            {
                path: destinationPath,
            },
            { format: 'Zstandard', maximumBytes: 100 },
        );
        Assert.failed(result);
        const kept = File.readText(destinationPath);
        Assert.succeeded(kept);
        Assert.equal(kept.text, 'what was there');
        Assert.equal(namesIn(directory), ['kept.bin']);
    });

    Test.case("lets what the caller's write throws go on up, as its own", async function() {
        const thrown = new Error('the reader went away');
        await Assert.rejects(
            decompressInPieces(
                { pieces: asOnePiece(compress(repeatedText, { format: 'Zstandard' })) },
                {
                    write: function() {
                        throw thrown;
                    },
                },
                { format: 'Zstandard', maximumBytes: repeatedText.length },
            ),
            { message: 'the reader went away' },
        );
    });

    Test.case(
        'throws for a level or a maximumBytes outside its range at the call, as the whole-buffer forms do',
        function() {
            Assert.throws(
                function() {
                    return compressInPieces({ pieces: asOnePiece(utf8ToBytes('text')) }, collector(), {
                        format: 'Zstandard',
                        level: 23,
                    });
                },
                { name: 'RangeError', message: /level is a whole number from/ },
            );
            Assert.throws(
                function() {
                    return decompressInPieces({ pieces: asOnePiece(utf8ToBytes('text')) }, collector(), {
                        format: 'Gzip',
                        maximumBytes: -1,
                    });
                },
                { name: 'RangeError', message: /maximumBytes is a whole number from 0/ },
            );
        },
    );
});

// Why the cases beside the zstd command skip, on a machine without it.
const skip = zstdCommand === undefined ? 'the zstd command is not installed here' : undefined;

Test.group('compressInPieces and decompressInPieces beside the zstd command', function() {
    Test.case(
        'reads what the zstd command wrote, on several threads with a long window, to the same bytes',
        { skip },
        async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const content = concatenateBytes([mixedContent(testContext.random), mixedContent(testContext.random)]);
            const sourcePath = Path.join(directory, 'content.bin');
            const compressedPath = Path.join(directory, 'content.bin.zst');
            const restoredPath = Path.join(directory, 'restored.bin');
            Assert.succeeded(File.write(sourcePath, content));
            Assert.succeeded(
                Program.run(
                    zstdCommand ?? 'zstd',
                    ['-q', '-12', '-T4', '--long=27', sourcePath, '-o', compressedPath],
                    {
                        standardOutput: 'Ignore',
                    },
                ),
            );
            const restored = await decompressInPieces(
                { path: compressedPath },
                { path: restoredPath },
                {
                    format: 'Zstandard',
                    maximumBytes: content.length,
                },
            );
            Assert.succeeded(restored);
            Assert.equal(fileBytes(restoredPath), content);
        },
    );

    Test.case(
        'writes what the zstd command reads, and tests, to the same bytes',
        { skip },
        async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const content = mixedContent(testContext.random);
            const sourcePath = Path.join(directory, 'content.bin');
            const compressedPath = Path.join(directory, 'content.bin.zst');
            const restoredPath = Path.join(directory, 'restored.bin');
            Assert.succeeded(File.write(sourcePath, content));
            Assert.succeeded(
                await compressInPieces(
                    { path: sourcePath },
                    { path: compressedPath },
                    { format: 'Zstandard', level: 12 },
                ),
            );
            Assert.succeeded(Program.run(zstdCommand ?? 'zstd', ['-q', '-t', compressedPath]));
            Assert.succeeded(
                Program.run(zstdCommand ?? 'zstd', ['-q', '-d', compressedPath, '-o', restoredPath], {
                    standardOutput: 'Ignore',
                }),
            );
            Assert.equal(fileBytes(restoredPath), content);
        },
    );
});
