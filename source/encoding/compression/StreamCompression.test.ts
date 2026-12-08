// Streaming codecs across file and iterable sources, file and callback destinations, and each format's own tools.

// Dependencies - Node
import * as NodeZlib from 'node:zlib';

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { compress, type CompressionFormatType, decompress } from '@nexus/source/encoding/compression/Compression';
import { StreamCompression, streamCompressionOver } from '@nexus/source/encoding/compression/StreamCompression';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { FileStream } from '@nexus/source/file-system/FileStream';
import { runWithFileSystemPolicy } from '@nexus/source/file-system/FileSystemPolicy';
import { Path } from '@nexus/source/file-system/Path';
import { randomBytes } from '@nexus/source/security/random/Random';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';
import type { TestRandom } from '@nexus/source/testing/TestRandom';

// Dependencies - Local Components
import { damaged, RepeatedCompressionText, wordyText } from './tests/CompressionSamples';

const formats: readonly { readonly name: string; readonly format: CompressionFormatType }[] = [
    { name: 'Zstandard', format: 'Zstandard' },
    { name: 'Gzip', format: 'Gzip' },
    { name: 'Deflate', format: 'Deflate' },
];

// Content of several file pieces, text that compresses and bytes that don't, so a zstd frame holds raw blocks too.
function mixedContent(random: TestRandom): Uint8Array {
    return concatenateBytes([
        utf8ToBytes(wordyText(random)),
        randomBytes(300_000, random.fillBytes),
        utf8ToBytes(RepeatedCompressionText),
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

Test.group('StreamCompression', function() {
    Test.case('pieces and callback endpoints read and write without touching any file capability', async function() {
        const unexpected = function(): never {
            throw new Error('a byte stream touched the file system');
        };
        const codec = streamCompressionOver({
            file: { move: unexpected, remove: unexpected },
            fileStream: { openReader: unexpected, openAppender: unexpected },
        });
        const bytes = utf8ToBytes('a source outside the file system');
        const packed = collector();
        Assert.succeeded(await codec.compress({ pieces: asOnePiece(bytes) }, packed, { format: 'Gzip' }));
        const restored = collector();
        Assert.succeeded(
            await codec.decompress({ pieces: asOnePiece(packed.bytes()) }, restored, {
                format: 'Gzip',
                maximumBytes: bytes.length,
            }),
        );
        Assert.equal(restored.bytes(), bytes);
    });

    Test.case('file endpoints respect the file seal for both reads and writes', async function(testContext) {
        const directory = testContext.temporaryDirectory();
        const inside = Path.join(directory, 'allowed');
        Assert.succeeded(Directory.create(inside));
        const outside = Path.join(directory, 'outside');
        Assert.succeeded(File.write(outside, 'previous'));
        const refused: string[] = [];
        await runWithFileSystemPolicy(
            {
                caseName: 'stream codec',
                mode: 'Refuse',
                readRoots: [inside],
                writeRoots: [inside],
                record: function(line) {
                    refused.push(line);
                },
            },
            async function() {
                const read = await StreamCompression.compress({ path: outside }, collector(), { format: 'Gzip' });
                Assert.has(read, { outcome: 'Failure', failure: 'Refused' });
                const written = await StreamCompression.decompress(
                    { pieces: asOnePiece(compress('new', { format: 'Gzip' })) },
                    { path: outside },
                    { format: 'Gzip', maximumBytes: 3 },
                );
                Assert.has(written, { outcome: 'Failure', failure: 'Refused' });
            },
        );
        Assert.count(refused, 2);
        Assert.equal(fileBytes(outside), utf8ToBytes('previous'));
        Assert.equal(namesIn(directory), ['allowed', 'outside']);
    });

    Test.case('uses the supplied file capabilities for either endpoint of a mixed stream', async function(testContext) {
        const directory = testContext.temporaryDirectory();
        const packedPath = Path.join(directory, 'archive.zst');
        const restoredPath = Path.join(directory, 'restored');
        const bytes = utf8ToBytes('one path endpoint at a time');
        const opened: string[] = [];
        const published: string[] = [];
        const openedForWriting: string[] = [];
        const codec = streamCompressionOver({
            fileStream: {
                openReader: function(path, options) {
                    opened.push(path);
                    return FileStream.openReader(path, options);
                },
                openAppender: function(path, options) {
                    openedForWriting.push(path);
                    Assert.true(options?.onlyIfMissing === true);
                    return FileStream.openAppender(path, options);
                },
            },
            file: {
                move: function(from, to) {
                    Assert.equal(from, openedForWriting[published.length]);
                    published.push(to);
                    return File.move(from, to);
                },
                remove: File.remove,
            },
        });

        Assert.succeeded(
            await codec.compress({ pieces: asOnePiece(bytes) }, { path: packedPath }, { format: 'Zstandard' }),
        );
        const restored = collector();
        Assert.succeeded(
            await codec.decompress({ path: packedPath }, restored, { format: 'Zstandard', maximumBytes: bytes.length }),
        );
        Assert.equal(restored.bytes(), bytes);

        const packed = collector();
        Assert.succeeded(await codec.compress({ path: packedPath }, packed, { format: 'Gzip' }));
        Assert.succeeded(
            await codec.decompress(
                { pieces: asOnePiece(packed.bytes()) },
                { path: restoredPath },
                { format: 'Gzip', maximumBytes: fileBytes(packedPath).length },
            ),
        );
        Assert.equal(fileBytes(restoredPath), fileBytes(packedPath));
        Assert.equal(opened, [packedPath, packedPath]);
        Assert.count(openedForWriting, 2);
        Assert.equal(published, [packedPath, restoredPath]);
        Assert.equal(namesIn(directory), ['archive.zst', 'restored']);
    });

    Test.case(
        'a failed final rename removes the temporary file and leaves the previous destination whole',
        async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const destination = Path.join(directory, 'published');
            Assert.succeeded(File.write(destination, 'previous'));
            const removed: string[] = [];
            const codec = streamCompressionOver({
                fileStream: FileStream,
                file: {
                    move: function(from) {
                        return {
                            outcome: 'Failure',
                            failure: 'NotPermitted',
                            path: from,
                            code: 'EPERM',
                            message: 'rename refused',
                        };
                    },
                    remove: function(path) {
                        removed.push(path);
                        return File.remove(path);
                    },
                },
            });
            const result = await codec.compress(
                { pieces: asOnePiece(utf8ToBytes('replacement')) },
                { path: destination },
                { format: 'Deflate' },
            );
            Assert.failed(result, { message: 'rename refused' });
            Assert.count(removed, 1);
            Assert.true(removed[0]?.startsWith(`${destination}.`) === true);
            Assert.equal(fileBytes(destination), utf8ToBytes('previous'));
            Assert.equal(namesIn(directory), ['published']);
        },
    );
    Test.table('give back a file compressed to a file, in each format', formats, async function(testContext, row) {
        const directory = testContext.temporaryDirectory();
        const content = mixedContent(testContext.random);
        const sourcePath = Path.join(directory, 'content.bin');
        const compressedPath = Path.join(directory, 'content.compressed');
        const restoredPath = Path.join(directory, 'restored.bin');
        Assert.succeeded(File.write(sourcePath, content));
        const compressed = await StreamCompression.compress(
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
        const restored = await StreamCompression.decompress(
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
                await StreamCompression.compress(
                    { pieces: inRandomPieces(content, testContext.random) },
                    compressedCollector,
                    {
                        format: row.format,
                        level: row.format === 'Zstandard' ? 9 : 6,
                    },
                ),
            );
            const restoredCollector = collector();
            const restored = await StreamCompression.decompress(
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
            const restored = await StreamCompression.decompress(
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
                const result = await StreamCompression.decompress(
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
        const result = await StreamCompression.decompress(
            { pieces: asOnePiece(utf8ToBytes('plain text, never compressed')) },
            collector(),
            { format: row.format, maximumBytes: 1024 },
        );
        Assert.failed(result, { message: new RegExp(`^the data is not valid ${row.format}: `) });
        Assert.equal(result.failure, 'Invalid');
    });

    Test.table('answer Invalid for data damaged in the middle', formats, async function(testContext, row) {
        const compressed = compress(
            concatenateBytes([utf8ToBytes(RepeatedCompressionText), randomBytes(20_000, testContext.random.fillBytes)]),
            { format: row.format },
        );
        const result = await StreamCompression.decompress({ pieces: asOnePiece(damaged(compressed)) }, collector(), {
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
            const streamed = await StreamCompression.decompress({ path: compressedPath }, restoredCollector, {
                format: row.format,
                maximumBytes: 1024 * 1024,
            });
            Assert.failed(streamed, {
                message: `the ${row.format} data decompresses to more than ${String(1024 * 1024)} bytes`,
            });
            Assert.equal(streamed.failure, 'TooLarge');
            Assert.atMost(restoredCollector.bytes().length, 1024 * 1024);
            const filed = await StreamCompression.decompress(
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
            const restored = await StreamCompression.decompress({ pieces: asOnePiece(frames) }, restoredCollector, {
                format: 'Zstandard',
                maximumBytes: 'first second third'.length,
            });
            Assert.succeeded(restored);
            Assert.equal(bytesToUtf8(restoredCollector.bytes()), 'first second third');
            const over = await StreamCompression.decompress({ pieces: asOnePiece(frames) }, collector(), {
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
                    return StreamCompression.decompress(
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
        const compressed = NodeZlib.zstdCompressSync(RepeatedCompressionText);
        const result = await StreamCompression.decompress(
            { pieces: asOnePiece(compressed.subarray(0, compressed.length - 1)) },
            collector(),
            { format: 'Zstandard', maximumBytes: RepeatedCompressionText.length },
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
            const decompressed = await StreamCompression.decompress(
                { pieces: failing() },
                { path: Path.join(directory, 'restored.bin') },
                { format: row.format, maximumBytes: 4 * 1024 * 1024 },
            );
            Assert.failed(decompressed, { message: 'the input failed before its end: read ECONNRESET' });
            Assert.has(decompressed, { failure: 'Interrupted', code: 'ECONNRESET' });
            const compressedAgain = await StreamCompression.compress(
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
        const result = await StreamCompression.decompress(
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
        const result = await StreamCompression.decompress(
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

    Test.table(
        'passes a write failure back to the caller',
        [
            { name: 'a synchronous throw', asynchronous: false },
            { name: 'an asynchronous rejection', asynchronous: true },
        ],
        async function(testContext, row) {
            const thrown = new Error('the reader went away');
            const result = StreamCompression.decompress(
                { pieces: asOnePiece(compress(RepeatedCompressionText, { format: 'Zstandard' })) },
                {
                    write: function() {
                        if(row.asynchronous) return Promise.reject(thrown);
                        throw thrown;
                    },
                },
                { format: 'Zstandard', maximumBytes: RepeatedCompressionText.length },
            );
            Assert.same(await Assert.rejects(result), thrown);
        },
    );

    Test.case(
        'throws for a level or a maximumBytes outside its range at the call, as the whole-buffer forms do',
        function() {
            Assert.throws(
                function() {
                    return StreamCompression.compress({ pieces: asOnePiece(utf8ToBytes('text')) }, collector(), {
                        format: 'Zstandard',
                        level: 23,
                    });
                },
                { name: 'RangeError', message: /level is a whole number from/ },
            );
            Assert.throws(
                function() {
                    return StreamCompression.decompress({ pieces: asOnePiece(utf8ToBytes('text')) }, collector(), {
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

Test.group('StreamCompression.compress and StreamCompression.decompress beside the zstd command', function() {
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
            const restored = await StreamCompression.decompress(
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
                await StreamCompression.compress(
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
