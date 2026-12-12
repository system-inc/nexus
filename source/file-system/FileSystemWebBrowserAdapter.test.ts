/*
 * Holds a web browser's file system to what it answers over a directory handle, against a fake handle that answers as
 * the browser's does, each lookup failing with the `DOMException` the browser throws: reading, writing, listing and
 * removing through the capabilities, a missing file answering NotFound, every synchronous call refused by name, and the
 * two roots, the site's private storage and a picked folder, with the picker's refusals.
 */

// Dependencies - Nexus
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { FileStream } from '@nexus/source/file-system/FileStream';
import type { FileSystemAdapterInterface } from '@nexus/source/file-system/FileSystem';
import { runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import type {
    FileSystemWebBrowserDirectoryHandleInterface,
    FileSystemWebBrowserFileHandleInterface,
} from '@nexus/source/file-system/FileSystemWebBrowserAdapter';
import {
    fileSystemWebBrowserAdapter,
    fileSystemWebBrowserRoots,
} from '@nexus/source/file-system/FileSystemWebBrowserAdapter';
import { Test } from '@nexus/source/testing/Test';

// When every fake file last changed, so a status reads a known time.
const fakeLastModified = 1_700_000_000_000;

// Bytes with more written over them at position, grown when they reach past the end, as a writable writes.
function bytesWrittenAt(bytes: Uint8Array, written: Uint8Array, position: number): Uint8Array<ArrayBuffer> {
    const grown = new Uint8Array(Math.max(bytes.length, position + written.length));
    grown.set(bytes);
    grown.set(written, position);
    return grown;
}

// A directory as the fake keeps it, which also says how many entries it holds.
type FakeDirectoryType = FileSystemWebBrowserDirectoryHandleInterface & { readonly entryCount: () => number };

// A file as the browser keeps it: its bytes, which a writable replaces as it closes, as the browser's does.
function fakeFile(): FileSystemWebBrowserFileHandleInterface {
    let bytes = new Uint8Array(0);
    return {
        kind: 'file',
        getFile: async function() {
            const held = bytes.slice();
            return {
                size: held.length,
                lastModified: fakeLastModified,
                slice: function(start, end) {
                    return {
                        arrayBuffer: async function() {
                            return held.slice(start, end).buffer;
                        },
                    };
                },
                arrayBuffer: async function() {
                    return held.slice().buffer;
                },
            };
        },
        createWritable: async function(options) {
            let copy = options.keepExistingData ? bytes.slice() : new Uint8Array(0);
            return {
                write: async function(chunk) {
                    copy = bytesWrittenAt(copy, chunk.data, chunk.position);
                },
                close: async function() {
                    bytes = copy;
                },
                abort: async function() {
                    copy = new Uint8Array(0);
                },
            };
        },
    };
}

// A directory as the browser keeps it, each lookup failing as the browser's does.
function fakeDirectory(): FakeDirectoryType {
    const children = new Map<string, FileSystemWebBrowserFileHandleInterface | FakeDirectoryType>();
    return {
        kind: 'directory',
        entryCount: function() {
            return children.size;
        },
        getFileHandle: async function(name, options) {
            const child = children.get(name);
            if(child?.kind === 'directory') {
                throw new DOMException(`${name} is a directory`, 'TypeMismatchError');
            }
            if(child !== undefined) {
                return child;
            }
            if(!options.create) {
                throw new DOMException(`${name} was not found`, 'NotFoundError');
            }
            const made = fakeFile();
            children.set(name, made);
            return made;
        },
        getDirectoryHandle: async function(name, options) {
            const child = children.get(name);
            if(child?.kind === 'file') {
                throw new DOMException(`${name} is a file`, 'TypeMismatchError');
            }
            if(child !== undefined) {
                return child;
            }
            if(!options.create) {
                throw new DOMException(`${name} was not found`, 'NotFoundError');
            }
            const made = fakeDirectory();
            children.set(name, made);
            return made;
        },
        removeEntry: async function(name, options) {
            const child = children.get(name);
            if(child === undefined) {
                throw new DOMException(`${name} was not found`, 'NotFoundError');
            }
            if(child.kind === 'directory' && child.entryCount() > 0 && !options.recursive) {
                throw new DOMException(`${name} is not empty`, 'InvalidModificationError');
            }
            children.delete(name);
        },
        entries: function() {
            const listed = [...children];
            return {
                [Symbol.asyncIterator]: async function*() {
                    yield* listed;
                },
            };
        },
    };
}

// A fresh fake root, with the file system over it.
function fakeFileSystem(): FileSystemAdapterInterface {
    return fileSystemWebBrowserAdapter(fakeDirectory());
}

Test.group('FileSystemWebBrowserAdapter', function() {
    Test.case('writes a file and reads it back as text and as bytes', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.succeeded(await File.writeAsynchronously('/notes.txt', 'café'));

            Assert.equal(await File.readTextAsynchronously('/notes.txt'), { outcome: 'Success', text: 'café' });
            const read = await File.readBytesAsynchronously('notes.txt');
            Assert.succeeded(read);
            Assert.equal([...read.bytes], [...utf8ToBytes('café')]);
        });
    });

    Test.case('replaces what a file held, and appends after it when asked', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.succeeded(await File.writeAsynchronously('/log.txt', 'first line that is long'));
            Assert.succeeded(await File.writeAsynchronously('/log.txt', 'one\n'));
            Assert.succeeded(await File.writeAsynchronously('/log.txt', 'two\n', { append: true }));

            Assert.equal(await File.readTextAsynchronously('/log.txt'), { outcome: 'Success', text: 'one\ntwo\n' });
        });
    });

    Test.case('fails AlreadyExists for onlyIfMissing when the file is there', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.succeeded(await File.writeAsynchronously('/a.txt', 'a'));

            Assert.failed(await File.writeAsynchronously('/a.txt', 'b', { onlyIfMissing: true }), {
                message: 'cannot write /a.txt: already exists',
            });
        });
    });

    Test.case('creates directories and lists a directory by name, each entry with its kind', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.equal(await Directory.createAsynchronously('/projects/web'), {
                outcome: 'Success',
                created: true,
                firstCreated: '/projects',
            });
            Assert.succeeded(await File.writeAsynchronously('/projects/b.txt', 'b'));
            Assert.succeeded(await File.writeAsynchronously('/projects/a.txt', 'a'));

            Assert.equal(await Directory.listAsynchronously('/projects'), {
                outcome: 'Success',
                entries: [
                    { name: 'a.txt', type: 'File' },
                    { name: 'b.txt', type: 'File' },
                    { name: 'web', type: 'Directory' },
                ],
            });
            Assert.equal(await Directory.createAsynchronously('/projects'), { outcome: 'Success', created: false });
        });
    });

    Test.case("answers a file's status, its size and when it last changed", async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.succeeded(await File.writeAsynchronously('/a.txt', 'four'));

            Assert.has(await File.statusAsynchronously('/a.txt'), {
                outcome: 'Success',
                type: 'File',
                sizeInBytes: 4,
                modifiedAtInMilliseconds: fakeLastModified,
            });
            Assert.has(await File.statusAsynchronously('/'), { outcome: 'Success', type: 'Directory' });
        });
    });

    Test.case('removes a file, and answers removed false when nothing is there', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.succeeded(await File.writeAsynchronously('/a.txt', 'a'));

            Assert.equal(await File.removeAsynchronously('/a.txt'), { outcome: 'Success', removed: true });
            Assert.equal(await File.removeAsynchronously('/a.txt'), { outcome: 'Success', removed: false });
            Assert.failed(await File.readTextAsynchronously('/a.txt'), { message: 'cannot read /a.txt: no such file' });
        });
    });

    Test.case('fails IsDirectory removing a directory as a file', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.succeeded(await Directory.createAsynchronously('/folder'));

            Assert.failed(await File.removeAsynchronously('/folder'), {
                message: 'cannot remove /folder: is a directory',
            });
        });
    });

    Test.case(
        'removes a directory with what it holds, and refuses one that holds entries for onlyIfEmpty',
        async function() {
            await runWithFileSystem(fakeFileSystem(), async function() {
                Assert.succeeded(await Directory.createAsynchronously('/folder'));
                Assert.succeeded(await File.writeAsynchronously('/folder/a.txt', 'a'));

                const refused = await Directory.removeAsynchronously('/folder', { onlyIfEmpty: true });
                Assert.has(refused, { outcome: 'Failure', failure: 'NotEmpty', code: 'InvalidModificationError' });
                Assert.equal(await Directory.removeAsynchronously('/folder'), { outcome: 'Success', removed: true });
                Assert.equal(await Directory.listAsynchronously('/'), { outcome: 'Success', entries: [] });
            });
        },
    );

    Test.case("answers NotFound for a missing file, with the browser's error name as its code", async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.equal(await File.readTextAsynchronously('/missing.txt'), {
                outcome: 'Failure',
                failure: 'NotFound',
                message: 'cannot read /missing.txt: no such file',
                path: '/missing.txt',
                code: 'NotFoundError',
            });
            Assert.has(await File.writeAsynchronously('/no/such/folder.txt', 'a'), {
                outcome: 'Failure',
                failure: 'NotFound',
            });
        });
    });

    Test.case('answers NotFound reading through a file, and NotDirectory listing through one', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.succeeded(await File.writeAsynchronously('/a.txt', 'a'));

            Assert.has(await File.readTextAsynchronously('/a.txt/b.txt'), { outcome: 'Failure', failure: 'NotFound' });
            Assert.has(await Directory.listAsynchronously('/a.txt/b'), { outcome: 'Failure', failure: 'NotDirectory' });
            Assert.has(await Directory.listAsynchronously('/a.txt'), { outcome: 'Failure', failure: 'NotDirectory' });
        });
    });

    Test.case('moves and copies a file', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.succeeded(await File.writeAsynchronously('/a.txt', 'a'));

            Assert.succeeded(await File.copyAsynchronously('/a.txt', '/b.txt'));
            Assert.succeeded(await File.moveAsynchronously('/a.txt', '/c.txt'));

            Assert.equal(await Directory.listAsynchronously('/'), {
                outcome: 'Success',
                entries: [
                    { name: 'b.txt', type: 'File' },
                    { name: 'c.txt', type: 'File' },
                ],
            });
            Assert.equal(await File.readTextAsynchronously('/c.txt'), { outcome: 'Success', text: 'a' });
        });
    });

    Test.case('moves a directory with everything in it', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.succeeded(await Directory.createAsynchronously('/from/inner'));
            Assert.succeeded(await File.writeAsynchronously('/from/inner/a.txt', 'a'));

            Assert.succeeded(await File.moveAsynchronously('/from', '/to'));

            Assert.equal(await File.readTextAsynchronously('/to/inner/a.txt'), { outcome: 'Success', text: 'a' });
            Assert.has(await File.statusAsynchronously('/from'), { outcome: 'Failure', failure: 'NotFound' });
        });
    });

    Test.case('reads a file in pieces, and writes one through a writer', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            const opened = await FileStream.openWriterAsynchronously('/pieces.txt');
            Assert.succeeded(opened);
            Assert.succeeded(await opened.writer.write(utf8ToBytes('abc')));
            Assert.succeeded(await opened.writer.write(utf8ToBytes('defg')));
            Assert.equal(await opened.writer.sizeInBytes(), { outcome: 'Success', sizeInBytes: 7 });
            Assert.succeeded(await opened.writer.close());

            const lines: string[] = [];
            Assert.succeeded(
                await FileStream.readLines(
                    '/pieces.txt',
                    function(line) {
                        lines.push(line);
                    },
                    { pieceSizeInBytes: 3 },
                ),
            );
            Assert.equal(lines, ['abcdefg']);
        });
    });

    Test.case('opens a file as a readable stream of its pieces, and fails NotFound for nothing', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.succeeded(await File.writeAsynchronously('/upload.txt', 'abcdefg'));

            const opened = await FileStream.openReadableStream('/upload.txt', { pieceSizeInBytes: 3 });
            Assert.succeeded(opened);
            const reader = opened.stream.getReader();
            const pieces: string[] = [];
            for(let read = await reader.read(); !read.done; read = await reader.read()) {
                pieces.push(bytesToUtf8(read.value));
            }

            Assert.equal(pieces, ['abc', 'def', 'g']);
            Assert.has(await FileStream.openReadableStream('/absent.txt'), {
                outcome: 'Failure',
                failure: 'NotFound',
                path: '/absent.txt',
            });
        });
    });

    Test.case('makes a temporary directory under /tmp', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            const made = await Directory.createTemporaryAsynchronously('run-');
            Assert.succeeded(made);

            Assert.matches(made.path, /^\/tmp\/run-.{6}$/u);
            Assert.has(await File.statusAsynchronously(made.path), { outcome: 'Success', type: 'Directory' });
        });
    });

    Test.table(
        'refuses a synchronous call by name, saying which asynchronous one answers',
        [
            {
                name: 'File.readText',
                call: function() {
                    return File.readText('/a.txt');
                },
                answers: 'File.readTextAsynchronously',
            },
            {
                name: 'File.exists',
                call: function() {
                    return File.exists('/a.txt');
                },
                answers: 'File.statusAsynchronously',
            },
            {
                name: 'File.write',
                call: function() {
                    return File.write('/a.txt', 'a');
                },
                answers: 'File.writeAsynchronously',
            },
            {
                name: 'Directory.list',
                call: function() {
                    return Directory.list('/');
                },
                answers: 'Directory.listAsynchronously',
            },
            {
                name: 'FileStream.openWriter',
                call: function() {
                    return FileStream.openWriter('/a.txt');
                },
                answers: 'FileStream.openWriterAsynchronously',
            },
        ],
        function(testContext, row) {
            runWithFileSystem(fakeFileSystem(), function() {
                Assert.throws(
                    function() {
                        return row.call();
                    },
                    {
                        name: 'BugError',
                        message:
                            `${row.name} is synchronous, and a web browser's file system answers only asynchronously on a ` +
                            "page and in a SharedWorker, since synchronous access is a dedicated worker's alone; " +
                            `${row.answers} answers it there`,
                    },
                );
            });
        },
    );

    Test.case('answers an Other failure naming the call for what the browser has no way to do', async function() {
        await runWithFileSystem(fakeFileSystem(), async function() {
            Assert.succeeded(await File.writeAsynchronously('/a.txt', 'a'));

            Assert.failed(await File.createHardLinkAsynchronously('/a.txt', '/b.txt'), {
                message:
                    "cannot link /b.txt: not supported by a web browser's file system (File.createHardLinkAsynchronously)",
            });
        });
    });
});

Test.group('FileSystemWebBrowserRoots', function() {
    Test.case("answers the site's private storage as a file system where the browser has it", async function() {
        const roots = fileSystemWebBrowserRoots({
            storage: {
                getDirectory: async function() {
                    return fakeDirectory();
                },
            },
            showDirectoryPicker: undefined,
        });

        Assert.true(roots.hasPrivateStorage());
        await runWithFileSystem(roots.privateStorage(), async function() {
            Assert.succeeded(await File.writeAsynchronously('/kept.txt', 'kept'));
            Assert.equal(await File.readTextAsynchronously('/kept.txt'), { outcome: 'Success', text: 'kept' });
        });
    });

    Test.case("refuses the site's private storage where the browser has none", function() {
        const roots = fileSystemWebBrowserRoots({ storage: undefined, showDirectoryPicker: undefined });

        Assert.false(roots.hasPrivateStorage());
        Assert.throws(
            function() {
                roots.privateStorage();
            },
            { message: /^the site's private storage isn't in this web browser/u },
        );
    });

    Test.case('answers a picked folder as a file system held to it', async function() {
        const roots = fileSystemWebBrowserRoots({
            storage: undefined,
            showDirectoryPicker: async function() {
                return fakeDirectory();
            },
        });

        Assert.true(roots.hasFolderPicker());
        const picked = Assert.exists(await roots.pickFolder());
        await runWithFileSystem(picked, async function() {
            Assert.succeeded(await File.writeAsynchronously('/inside.txt', 'inside'));
            Assert.equal(await Directory.listAsynchronously('/'), {
                outcome: 'Success',
                entries: [{ name: 'inside.txt', type: 'File' }],
            });
        });
    });

    Test.case('answers undefined when the person closes the picker without choosing', async function() {
        const roots = fileSystemWebBrowserRoots({
            storage: undefined,
            showDirectoryPicker: async function() {
                throw new DOMException('The user aborted a request.', 'AbortError');
            },
        });

        Assert.same(await roots.pickFolder(), undefined);
    });

    Test.case("refuses to pick a folder in a browser without a picker, saying it isn't there", async function() {
        const roots = fileSystemWebBrowserRoots({ storage: undefined, showDirectoryPicker: undefined });

        Assert.false(roots.hasFolderPicker());
        await Assert.rejects(roots.pickFolder(), {
            message: "a picked folder isn't in this web browser: only Chromium's browsers let a page ask for one",
        });
    });

    Test.case('refuses to pick a folder outside a click, saying a folder is picked during one', async function() {
        const roots = fileSystemWebBrowserRoots({
            storage: undefined,
            showDirectoryPicker: async function() {
                throw new DOMException('Must be handling a user gesture to show a file picker.', 'SecurityError');
            },
        });

        await Assert.rejects(roots.pickFolder(), {
            name: 'BugError',
            message: /^a folder can only be picked during a click or a key press/u,
        });
    });
});
