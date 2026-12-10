// Holds compress and decompress to what each format's own tools read and write, and decompress to the failure it
// answers for data too large, cut off or not of its format, as a value.

// Dependencies - Node
import * as NodeZlib from 'node:zlib';

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { compress, type CompressionFormatType, decompress } from '@nexus/source/encoding/Compression';
import { Assert } from '@nexus/source/errors/Assert';
import { Random } from '@nexus/source/security/Random';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import { damaged, RepeatedCompressionText, wordyText } from './tests/CompressionSamples';

const formats: readonly { readonly name: string; readonly format: CompressionFormatType }[] = [
    { name: 'Zstandard', format: 'Zstandard' },
    { name: 'Gzip', format: 'Gzip' },
    { name: 'Deflate', format: 'Deflate' },
];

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
        const content = concatenateBytes([
            utf8ToBytes(RepeatedCompressionText),
            Random.bytes(70_000, testContext.random.fillBytes),
        ]);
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
                    compress(RepeatedCompressionText, { format: row.format, level: row.level });
                },
                { name: 'RangeError', message: /level is a whole number from/ },
            );
        },
    );
});

Test.group('compress', function() {
    Test.case('writes Gzip and Deflate that Node reads, and zstd that carries its checksum', function() {
        Assert.equal(bytesToUtf8(NodeZlib.gunzipSync(compress('gzip', { format: 'Gzip' }))), 'gzip');
        Assert.equal(bytesToUtf8(NodeZlib.inflateSync(compress('deflate', { format: 'Deflate' }))), 'deflate');
        const zstandard = compress('zstd', { format: 'Zstandard' });
        // The frame header's descriptor byte follows the four magic bytes; its bit 2 says a checksum ends the frame.
        Assert.equal((zstandard[4] ?? 0) & 0b100, 0b100);
        Assert.equal(bytesToUtf8(NodeZlib.zstdDecompressSync(zstandard)), 'zstd');
    });
});

Test.group('decompress', function() {
    Test.table('answers TooLarge for data past maximumBytes, and Success at it', formats, function(testContext, row) {
        const content = utf8ToBytes(RepeatedCompressionText);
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
            concatenateBytes([
                utf8ToBytes(RepeatedCompressionText),
                Random.bytes(20_000, testContext.random.fillBytes),
            ]),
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
            concatenateBytes([
                utf8ToBytes(RepeatedCompressionText),
                Random.bytes(20_000, testContext.random.fillBytes),
            ]),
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
        Assert.equal(bytesToUtf8(result.bytes), 'first second third');
    });

    Test.case('answers Truncated for a zstd frame cut off, where Node answers nothing as a success', function() {
        const compressed = NodeZlib.zstdCompressSync(RepeatedCompressionText);
        const cut = compressed.subarray(0, compressed.length - 1);
        Assert.equal(NodeZlib.zstdDecompressSync(cut).length, 0);
        const result = decompress(cut, { format: 'Zstandard', maximumBytes: RepeatedCompressionText.length });
        Assert.failed(result);
        Assert.equal(result.failure, 'Truncated');
    });

    Test.case('reads a zstd frame Node wrote without a checksum, as the house has kept them', function() {
        const result = decompress(NodeZlib.zstdCompressSync(RepeatedCompressionText), {
            format: 'Zstandard',
            maximumBytes: RepeatedCompressionText.length,
        });
        Assert.succeeded(result);
        Assert.equal(result.bytes, utf8ToBytes(RepeatedCompressionText));
    });

    Test.case(
        'reads a zstd frame written in pieces, whose header names a window rather than a size',
        async function(testContext) {
            const pieces = [
                utf8ToBytes(RepeatedCompressionText),
                Random.bytes(300_000, testContext.random.fillBytes),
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
        Assert.equal(bytesToUtf8(result.bytes), 'kept');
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
        Assert.equal(bytesToUtf8(result.bytes), 'one two');
    });

    Test.case("leaves bytes after a Deflate stream's end unread, as a git pack's next entry follows one", function() {
        const result = decompress(concatenateBytes([compress('object', { format: 'Deflate' }), utf8ToBytes('next')]), {
            format: 'Deflate',
            maximumBytes: 100,
        });
        Assert.succeeded(result);
        Assert.equal(bytesToUtf8(result.bytes), 'object');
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

Test.case('enforces the declared frame window separately from the decoded byte count', function() {
    const content = new Uint8Array(16384).fill(42);
    const encoded = compress(content, { format: 'Zstandard' });
    const options = { format: 'Zstandard', maximumBytes: content.length } as const;
    Assert.succeeded(decompress(encoded, { ...options, maximumWindowBytes: 16384 }));
    const refused = decompress(encoded, { ...options, maximumWindowBytes: 1024 });
    Assert.failed(refused);
    Assert.same(refused.failure, 'Invalid');
});
