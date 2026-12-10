// Streaming codecs across file and iterable sources, file and callback destinations, and each format's own tools.

// Dependencies - Node
import * as NodeZlib from 'node:zlib';

// Dependencies - Nexus
import { runSequentially } from '@nexus/source/coordination/Concurrency';
import { delay } from '@nexus/source/coordination/Delay';
import { bytesAreEqual, bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { compress, type CompressionFormatType, decompress } from '@nexus/source/encoding/Compression';
import { zstandardParameters } from '@nexus/source/encoding/CompressionFormat';
import { StreamCompression, streamCompressionOver } from '@nexus/source/encoding/StreamCompression';
import {
    startCompressionWorkers,
    type StartCompressionWorkersType,
} from '@nexus/source/encoding/stream-compression/CompressionWorkers';
import { EnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { FileStream } from '@nexus/source/file-system/FileStream';
import { runWithFileSystemPolicy } from '@nexus/source/file-system/FileSystemPolicy';
import { Path } from '@nexus/source/file-system/Path';
import { Random } from '@nexus/source/security/Random';
import type { RandomTestAdapter } from '@nexus/source/security/random/RandomTestAdapter';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import { damaged, RepeatedCompressionText, wordyText } from './tests/CompressionSamples';

const formats: readonly { readonly name: string; readonly format: CompressionFormatType }[] = [
    { name: 'Zstandard', format: 'Zstandard' },
    { name: 'Gzip', format: 'Gzip' },
    { name: 'Deflate', format: 'Deflate' },
];

// Content of several file pieces, text that compresses and bytes that don't, so a zstd frame holds raw blocks too.
function mixedContent(random: RandomTestAdapter): Uint8Array {
    return concatenateBytes([
        utf8ToBytes(wordyText(random)),
        Random.bytes(300_000, random.fillBytes),
        utf8ToBytes(RepeatedCompressionText),
        new Uint8Array(200_000),
    ]);
}

// The bytes as a stream of pieces of sizes drawn from the case's randomness, some of one byte, so headers are split.
async function* inRandomPieces(
    bytes: Uint8Array,
    random: RandomTestAdapter,
): AsyncGenerator<Uint8Array, void, undefined> {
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

// The size of a piece the cases on many threads cut their input into, so a megabyte of content is a dozen pieces.
const smallPieceBytes = 64 * 1024;

// What threads handed in by a case saw: how many times they were started and terminated, and the pieces held at most.
interface ThreadsSeenInterface {
    started: number;
    terminated: number;
    handed: number;
    written: number;
    mostInFlight: number;
}

/*
 * Threads that compress each piece on this one, as a thread of startCompressionWorkers would, every third piece taking
 * longer than the two after it, so later pieces finish first, with a write function that keeps every frame, as
 * collector does, counting each as written. The piece at failAt, if given, answers Thrown.
 */
function unevenThreads(failAt?: number): {
    readonly seen: ThreadsSeenInterface;
    readonly startWorkers: StartCompressionWorkersType;
    readonly destination: { readonly write: (bytes: Uint8Array) => void | Promise<void> };
    readonly bytes: () => Uint8Array;
} {
    const seen: ThreadsSeenInterface = { started: 0, terminated: 0, handed: 0, written: 0, mostInFlight: 0 };
    const packed = collector();
    return {
        seen,
        startWorkers: function(threads, parameters) {
            seen.started += 1;
            return {
                compress: async function(piece) {
                    const index = seen.handed;
                    seen.handed += 1;
                    seen.mostInFlight = Math.max(seen.mostInFlight, seen.handed - seen.written);
                    await delay(index % 3 === 0 ? 20 : 1);
                    if(index === failAt) {
                        return { outcome: 'Thrown', thrown: new Error('the thread ran out of memory') };
                    }
                    return {
                        outcome: 'Compressed',
                        frame: new Uint8Array(NodeZlib.zstdCompressSync(piece, { params: parameters })),
                    };
                },
                terminate: async function() {
                    seen.terminated += 1;
                },
            };
        },
        destination: {
            write: function(bytes) {
                seen.written += 1;
                return packed.write(bytes);
            },
        },
        bytes: packed.bytes,
    };
}

// The zstd command, found on the PATH or in Homebrew's bin, or undefined on a machine without it.
const zstdCommand =
    Program.findOnPath('zstd', EnvironmentVariables.get('PATH')) ??
    Program.findOnPath('zstd', '/opt/homebrew/bin:/usr/local/bin');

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
                Assert.has(read, { outcome: 'Failure', failure: 'Sealed' });
                const written = await StreamCompression.decompress(
                    { pieces: asOnePiece(compress('new', { format: 'Gzip' })) },
                    { path: outside },
                    { format: 'Gzip', maximumBytes: 3 },
                );
                Assert.has(written, { outcome: 'Failure', failure: 'Sealed' });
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
            // One cut at a time, each drawing its pieces from the case's seeded randomness in turn, so a rerun with the
            // seed draws the same ones.
            await runSequentially(
                [0, 3, 10, Math.floor(compressed.length / 2), compressed.length - 1],
                async function(length) {
                    const result = await StreamCompression.decompress(
                        { pieces: inRandomPieces(compressed.subarray(0, length), testContext.random) },
                        collector(),
                        { format: row.format, maximumBytes: 4 * 1024 * 1024 },
                    );
                    Assert.failed(result, { message: `the ${row.format} data is cut off before its end` });
                    Assert.equal(result.failure, 'Truncated', `cut to ${String(length)} bytes`);
                },
            );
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
            concatenateBytes([
                utf8ToBytes(RepeatedCompressionText),
                Random.bytes(20_000, testContext.random.fillBytes),
            ]),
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

    Test.case('answers NotFound for a source file that is not there', async function(testContext) {
        const directory = testContext.temporaryDirectory();
        const result = await StreamCompression.decompress(
            { path: Path.join(directory, 'absent.zst') },
            { path: Path.join(directory, 'restored.bin') },
            { format: 'Zstandard', maximumBytes: 100 },
        );
        Assert.failed(result);
        Assert.equal(result.failure, 'NotFound');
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

Test.group('StreamCompression.compress on many threads', function() {
    Test.case(
        'writes a frame a piece on real threads, which decompress reads back byte for byte',
        async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const content = mixedContent(testContext.random);
            const sourcePath = Path.join(directory, 'content.bin');
            const compressedPath = Path.join(directory, 'content.zst');
            Assert.succeeded(File.write(sourcePath, content));
            const terminated: string[] = [];
            const codec = streamCompressionOver(
                { file: File, fileStream: FileStream },
                {
                    startWorkers: function(threads, parameters) {
                        const workers = startCompressionWorkers(threads, parameters);
                        return {
                            compress: workers.compress,
                            terminate: async function() {
                                await workers.terminate();
                                terminated.push('terminated');
                            },
                        };
                    },
                    pieceBytes: smallPieceBytes,
                },
            );
            const compressed = await codec.compress(
                { path: sourcePath },
                { path: compressedPath },
                { format: 'Zstandard', level: 3, threads: 4 },
            );
            Assert.succeeded(compressed);
            Assert.equal(compressed.readBytes, content.length);
            Assert.equal(terminated, ['terminated']);
            const compressedBytes = fileBytes(compressedPath);
            // The output differs from one stream's, so it was written as many frames.
            Assert.notEqual(compressedBytes, compress(content, { format: 'Zstandard', level: 3 }));
            const whole = decompress(compressedBytes, { format: 'Zstandard', maximumBytes: content.length });
            Assert.succeeded(whole);
            Assert.equal(whole.bytes, content);
            const streamed = collector();
            Assert.succeeded(
                await StreamCompression.decompress({ path: compressedPath }, streamed, {
                    format: 'Zstandard',
                    maximumBytes: content.length,
                }),
            );
            Assert.equal(streamed.bytes(), content);
            Assert.equal(namesIn(directory), ['content.bin', 'content.zst']);
        },
    );

    Test.case('reads back what the default pieces write, tens of megabytes on every core', async function(testContext) {
        // Two of the default 32 MiB pieces and part of a third, from content that varies.
        const samples = [mixedContent(testContext.random), mixedContent(testContext.random)];
        const parts: Uint8Array[] = [];
        for(let index = 0; index < 80; index++) {
            parts.push(utf8ToBytes(`part ${String(index)} `), samples[index % samples.length] ?? new Uint8Array(0));
        }
        const content = concatenateBytes(parts);
        const packed = collector();
        const compressed = await StreamCompression.compress({ pieces: asOnePiece(content) }, packed, {
            format: 'Zstandard',
            level: 1,
        });
        Assert.succeeded(compressed);
        Assert.equal(compressed.readBytes, content.length);
        const restored = decompress(packed.bytes(), { format: 'Zstandard', maximumBytes: content.length });
        Assert.succeeded(restored);
        // Compared in one pass, since Assert.equal's walk over seventy megabytes takes seconds.
        Assert.true(bytesAreEqual(restored.bytes, content), 'the bytes read back are the bytes compressed');
    });

    Test.case(
        'writes the frames in the input order when later pieces finish first, with few pieces in flight',
        async function(testContext) {
            const content = concatenateBytes([mixedContent(testContext.random), mixedContent(testContext.random)]);
            const threads = unevenThreads();
            const codec = streamCompressionOver(
                { file: File, fileStream: FileStream },
                { startWorkers: threads.startWorkers, pieceBytes: smallPieceBytes },
            );
            Assert.succeeded(
                await codec.compress({ pieces: inRandomPieces(content, testContext.random) }, threads.destination, {
                    format: 'Zstandard',
                    threads: 3,
                }),
            );
            Assert.equal(threads.seen.handed, Math.ceil(content.length / smallPieceBytes));
            Assert.equal(threads.seen.written, threads.seen.handed);
            // Two pieces a thread at most are read and not yet written, so the read waits on a full window.
            Assert.atMost(threads.seen.mostInFlight, 2 * 3);
            Assert.true(threads.seen.mostInFlight >= 3, 'the threads were given work at once');
            Assert.equal([threads.seen.started, threads.seen.terminated], [1, 1]);
            const restored = decompress(threads.bytes(), { format: 'Zstandard', maximumBytes: content.length });
            Assert.succeeded(restored);
            Assert.equal(restored.bytes, content);
        },
    );

    Test.case(
        'answers Interrupted for a source that fails mid-stream, terminates the threads and leaves no file',
        async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const content = mixedContent(testContext.random);
            async function* failing(): AsyncGenerator<Uint8Array, void, undefined> {
                yield content.subarray(0, 10 * smallPieceBytes);
                throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
            }
            const threads = unevenThreads();
            const codec = streamCompressionOver(
                { file: File, fileStream: FileStream },
                { startWorkers: threads.startWorkers, pieceBytes: smallPieceBytes },
            );
            const result = await codec.compress(
                { pieces: failing() },
                { path: Path.join(directory, 'cut.zst') },
                {
                    format: 'Zstandard',
                    threads: 4,
                },
            );
            Assert.failed(result, { message: 'the input failed before its end: read ECONNRESET' });
            Assert.has(result, { failure: 'Interrupted', code: 'ECONNRESET' });
            Assert.equal([threads.seen.started, threads.seen.terminated], [1, 1]);
            Assert.empty(namesIn(directory));
        },
    );

    Test.case(
        'throws what a thread could not compress, terminates the threads and leaves no file',
        async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const threads = unevenThreads(4);
            const codec = streamCompressionOver(
                { file: File, fileStream: FileStream },
                { startWorkers: threads.startWorkers, pieceBytes: smallPieceBytes },
            );
            const result = codec.compress(
                { pieces: asOnePiece(mixedContent(testContext.random)) },
                { path: Path.join(directory, 'never.zst') },
                { format: 'Zstandard', threads: 2 },
            );
            await Assert.rejects(result, { message: 'the thread ran out of memory' });
            Assert.equal([threads.seen.started, threads.seen.terminated], [1, 1]);
            Assert.empty(namesIn(directory));
        },
    );

    Test.case('passes a write failure back and terminates the threads', async function(testContext) {
        const threads = unevenThreads();
        const codec = streamCompressionOver(
            { file: File, fileStream: FileStream },
            { startWorkers: threads.startWorkers, pieceBytes: smallPieceBytes },
        );
        const thrown = new Error('the reader went away');
        const result = codec.compress(
            { pieces: asOnePiece(mixedContent(testContext.random)) },
            {
                write: function() {
                    throw thrown;
                },
            },
            { format: 'Zstandard', threads: 2 },
        );
        Assert.same(await Assert.rejects(result), thrown);
        Assert.equal([threads.seen.started, threads.seen.terminated], [1, 1]);
    });

    Test.case(
        'one thread writes the single stream Node writes, as an input that fits in one piece does on any number',
        async function(testContext) {
            const content = mixedContent(testContext.random);
            const options = { format: 'Zstandard', level: 7 } as const;
            // What Node's own writer makes of the content in one write, the bytes one thread wrote before threads were.
            const nodeStream = NodeZlib.createZstdCompress({ params: zstandardParameters(options) });
            const nodePieces: Uint8Array[] = [];
            nodeStream.on('data', function(piece: Uint8Array) {
                nodePieces.push(piece);
            });
            const nodeEnded = new Promise(function(resolve) {
                nodeStream.on('end', resolve);
            });
            nodeStream.end(content);
            await nodeEnded;
            const threads = unevenThreads();
            const codec = streamCompressionOver(
                { file: File, fileStream: FileStream },
                { startWorkers: threads.startWorkers, pieceBytes: smallPieceBytes },
            );
            const oneThread = collector();
            Assert.succeeded(
                await codec.compress({ pieces: asOnePiece(content) }, oneThread, { ...options, threads: 1 }),
            );
            Assert.equal(oneThread.bytes(), concatenateBytes(nodePieces));
            const small = content.subarray(0, smallPieceBytes);
            const smallOnOne = collector();
            Assert.succeeded(
                await codec.compress({ pieces: asOnePiece(small) }, smallOnOne, { ...options, threads: 1 }),
            );
            const smallOnMany = collector();
            Assert.succeeded(
                await codec.compress({ pieces: asOnePiece(small) }, smallOnMany, { ...options, threads: 8 }),
            );
            Assert.equal(smallOnMany.bytes(), smallOnOne.bytes());
            Assert.equal(threads.seen.started, 0, 'no thread starts for an input of one piece');
        },
    );

    Test.table(
        "finds a repeat past the level's window with a long window, on one thread and on many",
        [
            { name: 'one thread', threads: 1 },
            { name: 'four threads', threads: 4 },
        ],
        async function(testContext, row) {
            // A megabyte that doesn't compress, then four more, then the first again: level 1's window of 512 KiB
            // can't reach back to it, and an 8 MiB long window can.
            const repeated = Random.bytes(1024 * 1024, testContext.random.fillBytes);
            const farApart = concatenateBytes([
                repeated,
                Random.bytes(4 * 1024 * 1024, testContext.random.fillBytes),
                repeated,
            ]);
            // The first piece holds the repeat whole, and a short second piece after it starts the threads.
            const content = concatenateBytes([farApart, utf8ToBytes(RepeatedCompressionText)]);
            const codec = streamCompressionOver(
                { file: File, fileStream: FileStream },
                { startWorkers: startCompressionWorkers, pieceBytes: farApart.length },
            );
            const plain = collector();
            Assert.succeeded(
                await codec.compress({ pieces: asOnePiece(content) }, plain, {
                    format: 'Zstandard',
                    level: 1,
                    threads: row.threads,
                }),
            );
            const long = collector();
            Assert.succeeded(
                await codec.compress({ pieces: asOnePiece(content) }, long, {
                    format: 'Zstandard',
                    level: 1,
                    longWindowBytes: 8 * 1024 * 1024,
                    threads: row.threads,
                }),
            );
            Assert.atMost(long.bytes().length, plain.bytes().length - 900_000);
            const restored = decompress(long.bytes(), { format: 'Zstandard', maximumBytes: content.length });
            Assert.succeeded(restored);
            Assert.true(bytesAreEqual(restored.bytes, content), 'the bytes read back are the bytes compressed');
        },
    );

    Test.case('throws for a thread count or a long window outside its range at the call', function() {
        const cases = [
            { options: { format: 'Zstandard', threads: 0 }, message: /threads is a whole number from 1, not 0/ },
            { options: { format: 'Zstandard', threads: 1.5 }, message: /threads is a whole number from 1/ },
            { options: { format: 'Zstandard', longWindowBytes: 3000 }, message: /a long window is a power of two/ },
            { options: { format: 'Zstandard', longWindowBytes: 2 ** 28 }, message: /a long window is a power of two/ },
            { options: { format: 'Gzip', longWindowBytes: 2 ** 20 }, message: /a long window is Zstandard's alone/ },
        ] as const;
        for(const row of cases) {
            Assert.throws(
                function() {
                    return StreamCompression.compress(
                        { pieces: asOnePiece(utf8ToBytes('text')) },
                        collector(),
                        row.options,
                    );
                },
                { name: 'RangeError', message: row.message },
            );
        }
        Assert.throws(
            function() {
                return compress('text', { format: 'Deflate', longWindowBytes: 2 ** 20 });
            },
            { name: 'RangeError', message: /a long window is Zstandard's alone/ },
        );
    });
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

    Test.case(
        'writes frames on many threads with a 128 MiB long window that the zstd command reads with no flag of its own',
        { skip },
        async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const content = concatenateBytes([mixedContent(testContext.random), mixedContent(testContext.random)]);
            const sourcePath = Path.join(directory, 'content.bin');
            const compressedPath = Path.join(directory, 'content.bin.zst');
            const restoredPath = Path.join(directory, 'restored.bin');
            Assert.succeeded(File.write(sourcePath, content));
            const codec = streamCompressionOver(
                { file: File, fileStream: FileStream },
                { startWorkers: startCompressionWorkers, pieceBytes: 4 * smallPieceBytes },
            );
            Assert.succeeded(
                await codec.compress(
                    { path: sourcePath },
                    { path: compressedPath },
                    { format: 'Zstandard', level: 19, longWindowBytes: 128 * 1024 * 1024, threads: 4 },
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
