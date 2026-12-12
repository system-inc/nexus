// Held readers, writers and appenders, short transfers and streaming callbacks.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { BugError } from '@nexus/source/errors/Bug';
import { OutcomeFailureError } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { FilePipe } from '@nexus/source/file-system/FilePipe';
import { FileStream } from '@nexus/source/file-system/FileStream';
import type { FileSystemAdapterInterface } from '@nexus/source/file-system/FileSystem';
import { currentFileSystem, runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailureOfCode } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import { succeededIdentity, systemError, textAt, writeText } from '@nexus/source/file-system/tests/FileFixtures';
import {
    builtinImportsReachedFrom,
    builtinImportText,
    reasonsByPath,
} from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { standInBuiltinExport } from '@nexus/source/testing/ModuleHooks';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

// How many reads and closes the readers a watched file system opened were asked for.
interface ReaderCallCountsInterface {
    reads: number;
    closes: number;
}

/*
 * The case's file system, with each asynchronous reader it opens counting its reads and closes, so a case sees when a
 * stream reads and when it lets the file go. answerRead, given the read's number from one, answers that read in the
 * file's place, or undefined to read the file.
 */
function watchedReaders(
    answerRead?: (readNumber: number) => FileSystemResultType<{ readonly bytesRead: number }> | undefined,
): { readonly fileSystem: FileSystemAdapterInterface; readonly counts: ReaderCallCountsInterface } {
    const inner = currentFileSystem();
    const counts: ReaderCallCountsInterface = { reads: 0, closes: 0 };
    const fileSystem: FileSystemAdapterInterface = {
        ...inner,
        stream: {
            ...inner.stream,
            openReaderAsynchronously: async function(path, options) {
                const opened = await inner.stream.openReaderAsynchronously(path, options);
                if(opened.outcome === 'Failure') {
                    return opened;
                }
                return {
                    outcome: 'Success',
                    reader: {
                        ...opened.reader,
                        readInto: async function(bytes, fromByte) {
                            counts.reads += 1;
                            return answerRead?.(counts.reads) ?? opened.reader.readInto(bytes, fromByte);
                        },
                        close: async function() {
                            counts.closes += 1;
                            return opened.reader.close();
                        },
                    },
                };
            },
        },
    };
    return { fileSystem, counts };
}

// Each piece a stream hands, read to its end.
async function piecesOf(stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<Uint8Array<ArrayBuffer>[]> {
    const reader = stream.getReader();
    const pieces: Uint8Array<ArrayBuffer>[] = [];
    for(let read = await reader.read(); !read.done; read = await reader.read()) {
        pieces.push(read.value);
    }
    return pieces;
}

Test.case(
    'an asynchronous reader refuses symlinks and reads only its held file into the supplied view',
    async function(testContext) {
        const directory = testContext.temporaryDirectory();
        const path = Path.join(directory, 'data');
        const link = Path.join(directory, 'symlink');
        const moved = Path.join(directory, 'moved');
        Assert.succeeded(File.write(path, 'abcd'));
        Assert.succeeded(File.createSymbolicLink(path, link));
        const options = { followSymbolicLinks: false, withoutBlocking: true };
        Assert.has(await FileStream.openReaderAsynchronously(link, options), {
            outcome: 'Failure',
            failure: 'IsSymbolicLink',
        });
        const opened = await FileStream.openReaderAsynchronously(path, options);
        Assert.succeeded(opened);
        try {
            Assert.succeeded(File.move(path, moved));
            Assert.succeeded(File.write(path, 'replacement'));
            const held = await opened.reader.status();
            Assert.succeeded(held);
            const retained = File.identifiedStatus(moved);
            Assert.succeeded(retained);
            Assert.equal(held.identity, retained.identity);
            Assert.equal(held.ownerUserId, retained.ownerUserId);
            const buffer = new Uint8Array(6);
            Assert.has(await opened.reader.readInto(buffer.subarray(1, 5), 2), {
                outcome: 'Success',
                bytesRead: 2,
            });
            Assert.equal([...buffer], [0, 99, 100, 0, 0, 0]);
        }
        finally {
            Assert.succeeded(await opened.reader.close());
        }
        Assert.succeeded(await opened.reader.close());
        await Assert.rejects(opened.reader.status(), { name: 'BugError' });
    },
);

Test.group('openWriter', function() {
    Test.case('writes pieces in order, replacing what the file held', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Export.jsonl');
        writeText(path, 'an earlier export, longer than this one');

        const opened = FileStream.openWriter(path);
        Assert.succeeded(opened);
        opened.writer.write('{"one":1}\n');
        opened.writer.write(utf8ToBytes('{"grüße":2}\n'));

        Assert.equal(await opened.writer.close(), { outcome: 'Success' });
        Assert.equal(textAt(path), '{"one":1}\n{"grüße":2}\n');
    });

    Test.case('adds to the end of the file with append', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Transcript.md');
        writeText(path, 'first session\n');

        const opened = FileStream.openWriter(path, { append: true });
        Assert.succeeded(opened);
        opened.writer.write('second session\n');

        Assert.succeeded(await opened.writer.close());
        Assert.equal(textAt(path), 'first session\nsecond session\n');
    });

    Test.case('fails at the open when the directory above the file is not there', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Absent', 'Log.txt');

        Assert.equal(FileStream.openWriter(path, { append: true }), {
            outcome: 'Failure',
            failure: 'NotFound',
            message: `cannot append to ${path}: no such file`,
            path,
            code: 'ENOENT',
        });
    });

    Test.case(
        'answers a failed write from close, and the process hears it rather than ending',
        async function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Log.txt');
            // A write stream writes one piece through write and several buffered pieces through writev; each fails.
            const failWrite = function(...values: unknown[]): void {
                const callback = values.at(-1);
                Assert.true(typeof callback === 'function', 'a stream writes with a callback last');
                process.nextTick(callback, systemError('EIO'));
            };
            standInBuiltinExport(
                testContext,
                NodeFileSystem,
                'write',
                Object.assign(failWrite, { __promisify__: NodeFileSystem.write.__promisify__ }),
            );
            standInBuiltinExport(
                testContext,
                NodeFileSystem,
                'writev',
                Object.assign(failWrite, { __promisify__: NodeFileSystem.writev.__promisify__ }),
            );

            const opened = FileStream.openWriter(path);
            Assert.succeeded(opened);
            opened.writer.write('lost\n');
            opened.writer.write('let go\n');

            Assert.equal(await opened.writer.close(), {
                outcome: 'Failure',
                failure: 'DeviceFailed',
                message: `cannot write ${path}: the disk failed to read or write`,
                path,
                code: 'EIO',
            });
        },
    );

    Test.case('answers the same from a second close, and throws on a write after one', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Log.txt');
        const opened = FileStream.openWriter(path);
        Assert.succeeded(opened);

        Assert.succeeded(await opened.writer.close());
        Assert.succeeded(await opened.writer.close());
        Assert.throws(
            function() {
                opened.writer.write('late');
            },
            { name: 'BugError', message: `FileStream.openWriter: wrote to ${path} after its writer was closed` },
        );
    });
});

Test.group('readInPieces', function() {
    Test.case(
        'hands every piece in order, each its own and no larger than the size asked for',
        async function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');
            const pieces: Uint8Array[] = [];

            const read = await FileStream.readInPieces(
                path,
                function(bytes) {
                    pieces.push(bytes);
                },
                { pieceSizeInBytes: 4 },
            );

            Assert.equal(read, { outcome: 'Success' });
            // Read once every piece is in, so a piece a later read wrote over would show.
            Assert.equal(
                pieces.map(function(bytes) {
                    return bytesToUtf8(bytes);
                }),
                ['0123', '4567', '89'],
            );
        },
    );

    Test.case('waits on a piece answered with a promise before reading the next', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
        writeText(path, '0123456789');
        const events: string[] = [];

        Assert.succeeded(
            await FileStream.readInPieces(
                path,
                async function(bytes) {
                    const text = bytesToUtf8(bytes);
                    events.push(`began ${text}`);
                    await delay(5);
                    events.push(`ended ${text}`);
                },
                { pieceSizeInBytes: 5 },
            ),
        );

        Assert.equal(events, ['began 01234', 'ended 01234', 'began 56789', 'ended 56789']);
    });

    Test.case('hands over no piece for an empty file', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Empty.txt');
        writeText(path, '');
        const pieces: Uint8Array[] = [];

        Assert.succeeded(
            await FileStream.readInPieces(path, function(bytes) {
                pieces.push(bytes);
            }),
        );

        Assert.empty(pieces);
    });

    Test.case('fails NotFound for a path with nothing at it, handing over nothing', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Absent.txt');
        const eachPiece = testContext.fake(function(): undefined {
            // Nothing is read, so nothing is handed over, and the fake answers as a piece's handler that waits on nothing.
            return undefined;
        });

        Assert.equal(await FileStream.readInPieces(path, eachPiece), {
            outcome: 'Failure',
            failure: 'NotFound',
            message: `cannot read ${path}: no such file`,
            path,
            code: 'ENOENT',
        });
        Assert.empty(eachPiece.calls);
    });

    Test.case('lets what eachPiece throws go on up as its own', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
        writeText(path, '0123456789');

        await Assert.rejects(
            FileStream.readInPieces(path, function() {
                throw new Error('the consumer failed');
            }),
            { message: 'the consumer failed' },
        );
    });

    Test.case(
        'throws a RangeError for a piece size that is not a whole number above zero',
        async function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');

            await Assert.rejects(
                FileStream.readInPieces(
                    path,
                    function() {
                        // Never called.
                    },
                    { pieceSizeInBytes: 0 },
                ),
                { name: 'RangeError' },
            );
        },
    );
});

Test.group('readLines', function() {
    Test.case(
        'hands each line without its line feed or carriage return, and a last line with no line feed',
        async function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Lines.txt');
            writeText(path, 'first\r\nsecond\n\nfourth');
            const lines: string[] = [];

            Assert.succeeded(
                await FileStream.readLines(path, function(line) {
                    lines.push(line);
                }),
            );

            Assert.equal(lines, ['first', 'second', '', 'fourth']);
        },
    );

    Test.case('hands no empty last line after a final line feed', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Lines.txt');
        writeText(path, 'only\n');
        const lines: string[] = [];

        Assert.succeeded(
            await FileStream.readLines(path, function(line) {
                lines.push(line);
            }),
        );

        Assert.equal(lines, ['only']);
    });

    Test.case('keeps a character whole when its bytes fall in two pieces', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Lines.txt');
        writeText(path, 'grüße\nwelt\n');
        const lines: string[] = [];

        Assert.succeeded(
            await FileStream.readLines(
                path,
                function(line) {
                    lines.push(line);
                },
                { pieceSizeInBytes: 1 },
            ),
        );

        Assert.equal(lines, ['grüße', 'welt']);
    });

    Test.case('fails NotFound for a path with nothing at it', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Absent.txt');

        Assert.failed(
            await FileStream.readLines(path, function() {
                // Never called.
            }),
            { message: `cannot read ${path}: no such file` },
        );
    });
});

Test.group('openReadableStream', function() {
    Test.case(
        'reads a large file a piece at a time, each no larger than the default, the bytes whole and in order',
        async function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Video.mp4');
            const content = new Uint8Array(200_000);
            for(let index = 0; index < content.length; index++) {
                content[index] = (index * 31) % 251;
            }
            Assert.succeeded(File.write(path, content));

            const opened = await FileStream.openReadableStream(path);
            Assert.succeeded(opened);
            const pieces = await piecesOf(opened.stream);

            Assert.equal(
                pieces.map(function(piece) {
                    return piece.byteLength;
                }),
                [65_536, 65_536, 65_536, 3392],
            );
            const joined = new Uint8Array(content.length);
            let offset = 0;
            for(const piece of pieces) {
                joined.set(piece, offset);
                offset += piece.byteLength;
            }
            Assert.equal(joined, content);
        },
    );

    Test.case('reads back the same bytes through new Response, as a fetch body is read', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Upload.bin');
        const content = utf8ToBytes('grüße, a body sent in pieces\n'.repeat(1000));
        Assert.succeeded(File.write(path, content));

        const opened = await FileStream.openReadableStream(path, { pieceSizeInBytes: 1000 });
        Assert.succeeded(opened);

        Assert.equal(new Uint8Array(await new Response(opened.stream).arrayBuffer()), content);
    });

    Test.case(
        'reads nothing before a reader asks, then one piece each time, and closes the file at its end',
        async function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');
            const watched = watchedReaders();

            await runWithFileSystem(watched.fileSystem, async function() {
                const opened = await FileStream.openReadableStream(path, { pieceSizeInBytes: 4 });
                Assert.succeeded(opened);
                const reader = opened.stream.getReader();
                Assert.equal(watched.counts, { reads: 0, closes: 0 });

                const first = await reader.read();
                Assert.equal(bytesToUtf8(Assert.exists(first.value)), '0123');
                Assert.equal(watched.counts, { reads: 1, closes: 0 });

                Assert.equal((await reader.read()).value, utf8ToBytes('4567'));
                Assert.equal((await reader.read()).value, utf8ToBytes('89'));
                Assert.has(await reader.read(), { done: true });
                Assert.equal(watched.counts, { reads: 4, closes: 1 });
            });
        },
    );

    Test.case('closes the file when the stream is cancelled midway, reading no more', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
        writeText(path, '0123456789');
        const watched = watchedReaders();

        await runWithFileSystem(watched.fileSystem, async function() {
            const opened = await FileStream.openReadableStream(path, { pieceSizeInBytes: 4 });
            Assert.succeeded(opened);
            const reader = opened.stream.getReader();
            Assert.equal(bytesToUtf8(Assert.exists((await reader.read()).value)), '0123');

            await reader.cancel();

            Assert.equal(watched.counts, { reads: 1, closes: 1 });
            Assert.has(await reader.read(), { done: true });
            Assert.equal(watched.counts, { reads: 1, closes: 1 });
        });
    });

    Test.case(
        'errors the stream with the failure of a read, carried by an OutcomeFailureError, and closes the file',
        async function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');
            const watched = watchedReaders(function(readNumber) {
                return readNumber === 2 ? fileSystemFailureOfCode('EIO', 'Read', path) : undefined;
            });

            await runWithFileSystem(watched.fileSystem, async function() {
                const opened = await FileStream.openReadableStream(path, { pieceSizeInBytes: 4 });
                Assert.succeeded(opened);
                const reader = opened.stream.getReader();
                Assert.equal(bytesToUtf8(Assert.exists((await reader.read()).value)), '0123');

                const error = await Assert.rejects(reader.read(), {
                    name: 'OutcomeFailureError',
                    message: `cannot read ${path}: the disk failed to read or write`,
                });

                Assert.instanceOf(error, OutcomeFailureError);
                Assert.equal(error.failure, fileSystemFailureOfCode('EIO', 'Read', path));
                Assert.equal(watched.counts, { reads: 2, closes: 1 });
            });
        },
    );

    Test.case('errors the stream with what a read throws, and closes the file', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
        writeText(path, '0123456789');
        const watched = watchedReaders(function() {
            throw new BugError('the reader was used wrongly');
        });

        await runWithFileSystem(watched.fileSystem, async function() {
            const opened = await FileStream.openReadableStream(path);
            Assert.succeeded(opened);

            await Assert.rejects(new Response(opened.stream).arrayBuffer(), {
                name: 'BugError',
                message: 'the reader was used wrongly',
            });
            Assert.equal(watched.counts, { reads: 1, closes: 1 });
        });
    });

    Test.case('ends at once with no piece for an empty file', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Empty.txt');
        writeText(path, '');

        const opened = await FileStream.openReadableStream(path);
        Assert.succeeded(opened);

        Assert.empty(await piecesOf(opened.stream));
    });

    Test.case('fails NotFound for a path with nothing at it', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Absent.bin');

        Assert.equal(await FileStream.openReadableStream(path), {
            outcome: 'Failure',
            failure: 'NotFound',
            message: `cannot read ${path}: no such file`,
            path,
            code: 'ENOENT',
        });
    });

    Test.case('fails IsDirectory at the open for a directory, and closes what it opened', async function(testContext) {
        const path = testContext.temporaryDirectory();
        const watched = watchedReaders();

        const opened = await runWithFileSystem(watched.fileSystem, function() {
            return FileStream.openReadableStream(path);
        });

        Assert.equal(opened, {
            outcome: 'Failure',
            failure: 'IsDirectory',
            message: `cannot read ${path}: is a directory`,
            path,
            code: 'EISDIR',
        });
        Assert.equal(watched.counts, { reads: 0, closes: 1 });
    });

    Test.case(
        'throws a RangeError for a piece size that is not a whole number above zero',
        async function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');

            await Assert.rejects(FileStream.openReadableStream(path, { pieceSizeInBytes: 0.5 }), {
                name: 'RangeError',
            });
        },
    );

    Test.case(
        'loads no module built into Node beyond what the environment allows, so a Worker lacking Node compatibility loads it',
        function() {
            const environmentNodeImports = File.readText(
                Path.join(nexusRoot, 'source', 'environment', 'tests', 'EnvironmentNodeImports.json'),
            );
            Assert.succeeded(environmentNodeImports);
            const allowed = reasonsByPath(environmentNodeImports.text, 'environment/tests/EnvironmentNodeImports.json');

            Assert.empty(
                builtinImportsReachedFrom(nexusRoot, 'source/file-system/FileStream.ts')
                    .filter(function(builtinImport) {
                        return !allowed.has(builtinImport.module);
                    })
                    .map(builtinImportText),
                'FileStream.ts hands a Worker its file as a body, so nothing it loads may load a module built into Node',
            );
        },
    );
});

Test.group('openAppender', function() {
    Test.case('adds to the end in order and cuts back to an earlier length', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Delta.sql');
        writeText(path, 'an older delta, longer than this one');
        const opened = FileStream.openAppender(path);
        Assert.succeeded(opened);

        Assert.succeeded(opened.appender.append('-- header\n'));
        const tableStart = opened.appender.lengthInBytes();
        Assert.succeeded(opened.appender.append(utf8ToBytes('half a table, grüße\n')));
        Assert.equal(opened.appender.cutBackTo(tableStart), { outcome: 'Success' });
        Assert.succeeded(opened.appender.append('the next table\n'));
        Assert.equal(opened.appender.close(), { outcome: 'Success' });

        Assert.equal(textAt(path), '-- header\nthe next table\n');
        Assert.equal(opened.appender.lengthInBytes(), 25);
    });

    Test.case('keeps what the file held with append, and goes on from its end', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Delta.sql');
        writeText(path, 'kept\n');
        const opened = FileStream.openAppender(path, { append: true });
        Assert.succeeded(opened);

        Assert.equal(opened.appender.lengthInBytes(), 5);
        Assert.succeeded(opened.appender.append('added\n'));
        Assert.succeeded(opened.appender.close());

        Assert.equal(textAt(path), 'kept\nadded\n');
    });

    Test.case('throws a RangeError for a cut past the length, and a BugError after close', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Delta.sql');
        const opened = FileStream.openAppender(path);
        Assert.succeeded(opened);
        Assert.succeeded(opened.appender.append('four'));

        Assert.throws(
            function() {
                return opened.appender.cutBackTo(5);
            },
            { name: 'RangeError' },
        );
        Assert.succeeded(opened.appender.close());
        Assert.succeeded(opened.appender.close());
        Assert.throws(
            function() {
                return opened.appender.append('late');
            },
            { name: 'BugError' },
        );
    });

    Test.case('fails at the open when the directory above the file is not there', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Absent', 'Delta.sql');

        Assert.failed(FileStream.openAppender(path), { message: `cannot write ${path}: no such file` });
    });
});

Test.group('openReader', function() {
    Test.case('reads ranges at chosen places through one open file, and its size', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Pack.bin');
        writeText(path, '0123456789');
        const opened = FileStream.openReader(path);
        Assert.succeeded(opened);
        testContext.afterTest(function() {
            opened.reader.close();
        });

        const middle = opened.reader.readRange({ fromByte: 3, length: 4 });
        const tail = opened.reader.readRange({ fromByte: 8, length: 10 });
        const past = opened.reader.readRange({ fromByte: 20, length: 2 });

        Assert.succeeded(middle);
        Assert.equal(bytesToUtf8(middle.bytes), '3456');
        Assert.succeeded(tail);
        Assert.equal(bytesToUtf8(tail.bytes), '89');
        Assert.succeeded(past);
        Assert.equal(past.bytes.byteLength, 0);
        Assert.equal(opened.reader.sizeInBytes(), { outcome: 'Success', sizeInBytes: 10 });
    });

    Test.case('reads the file it opened, even after the path names another', function(testContext) {
        const directory = testContext.temporaryDirectory();
        const path = Path.join(directory, 'Pack.bin');
        writeText(path, 'opened');
        const opened = FileStream.openReader(path);
        Assert.succeeded(opened);
        testContext.afterTest(function() {
            opened.reader.close();
        });

        Assert.succeeded(File.remove(path));
        writeText(path, 'a newer, longer file');

        const read = opened.reader.readRange({ fromByte: 0, length: 100 });
        Assert.succeeded(read);
        Assert.equal(bytesToUtf8(read.bytes), 'opened');
        Assert.equal(opened.reader.sizeInBytes(), { outcome: 'Success', sizeInBytes: 6 });
    });

    Test.case('throws a RangeError for a bad range, and a BugError after close', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Pack.bin');
        writeText(path, '0123456789');
        const opened = FileStream.openReader(path);
        Assert.succeeded(opened);

        Assert.throws(
            function() {
                return opened.reader.readRange({ fromByte: -1, length: 1 });
            },
            { name: 'RangeError' },
        );
        opened.reader.close();
        opened.reader.close();
        Assert.throws(
            function() {
                return opened.reader.readRange({ fromByte: 0, length: 1 });
            },
            { name: 'BugError' },
        );
        Assert.throws(
            function() {
                return opened.reader.sizeInBytes();
            },
            { name: 'BugError' },
        );
    });

    Test.case('fails NotFound for a path with nothing at it', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Absent.bin');

        Assert.failed(FileStream.openReader(path), { message: `cannot read ${path}: no such file` });
    });

    Test.case(
        'fails IsSymbolicLink for a link at the path with followSymbolicLinks false, and opens through one without',
        function(testContext) {
            const directory = testContext.temporaryDirectory();
            const target = Path.join(directory, 'Target.bin');
            const link = Path.join(directory, 'Link.bin');
            writeText(target, 'through the link');
            Assert.succeeded(File.createSymbolicLink(target, link));

            Assert.equal(FileStream.openReader(link, { followSymbolicLinks: false }), {
                outcome: 'Failure',
                failure: 'IsSymbolicLink',
                message: `cannot read ${link}: is a symbolic link`,
                path: link,
                code: 'ELOOP',
            });
            const followed = FileStream.openReader(link);
            Assert.succeeded(followed);
            testContext.afterTest(function() {
                followed.reader.close();
            });
            Assert.has(followed.reader.status(), { outcome: 'Success', type: 'File', sizeInBytes: 16 });
        },
    );

    Test.case(
        'reads a regular file with followSymbolicLinks false, and answers the status of what it opened',
        function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Carry.bin');
            Assert.succeeded(File.write(path, 'five!', { permissions: 0o640 }));

            const opened = FileStream.openReader(path, { followSymbolicLinks: false, withoutBlocking: true });
            Assert.succeeded(opened);
            testContext.afterTest(function() {
                opened.reader.close();
            });
            const status = opened.reader.status();
            const read = opened.reader.readRange({ fromByte: 0, length: 100 });

            Assert.has(status, { outcome: 'Success', type: 'File', sizeInBytes: 5, permissions: 0o640 });
            Assert.succeeded(status);
            Assert.equal(status.identity, succeededIdentity(path));
            Assert.succeeded(read);
            Assert.equal(bytesToUtf8(read.bytes), 'five!');
        },
    );

    Test.case(
        'opens a named pipe nothing writes to without blocking, and its status names a named pipe',
        function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'inbox.pipe');
            Assert.succeeded(FilePipe.create(path));

            // Without withoutBlocking the open waits for a writer that never comes, and the case never ends.
            const opened = FileStream.openReader(path, { followSymbolicLinks: false, withoutBlocking: true });
            Assert.succeeded(opened);
            testContext.afterTest(function() {
                opened.reader.close();
            });

            Assert.has(opened.reader.status(), { outcome: 'Success', type: 'NamedPipe' });
        },
    );

    Test.case('throws a BugError for a status asked after close', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Pack.bin');
        writeText(path, '0123456789');
        const opened = FileStream.openReader(path);
        Assert.succeeded(opened);

        opened.reader.close();

        Assert.throws(
            function() {
                return opened.reader.status();
            },
            {
                name: 'BugError',
                message: `FileStream.openReader: asked the status of ${path} after its reader was closed`,
            },
        );
    });
});
