/*
 * Checks every File function and option against a real temporary directory, each failure kind produced by this
 * machine's own system, since the property under test is what the system answers and how the module names it.
 */

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodeFileSystem from 'node:fs';
import * as NodeModule from 'node:module';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import type { FileIdentityInterface } from '@nexus/source/file-system/File';
import { File } from '@nexus/source/file-system/File';
import type { TestContext } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';

// Writes text at path, asserting the write succeeded, for a case's setup.
function writeText(path: string, text: string): void {
    Assert.succeeded(File.write(path, text));
}

// The text at path, asserting the read succeeded.
function textAt(path: string): string {
    const read = File.readText(path);
    Assert.succeeded(read);
    return read.text;
}

// The names in directory, asserting the list succeeded.
function namesIn(directory: string): string[] {
    const listing = Directory.list(directory);
    Assert.succeeded(listing);
    return listing.entries.map(function(entry) {
        return entry.name;
    });
}

Test.group('File', function() {
    Test.group('readText', function() {
        Test.case('reads a file as UTF-8 text', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Sample.txt');
            writeText(path, 'grüße\n');

            Assert.equal(File.readText(path), { outcome: 'Success', text: 'grüße\n' });
        });

        Test.case('fails Missing in Adamic words for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent.txt');

            Assert.equal(File.readText(path), {
                outcome: 'Failure',
                failure: 'Missing',
                message: `cannot read ${path}: no such file`,
                path,
                code: 'ENOENT',
            });
        });

        Test.case('fails Missing for a path that runs through a file', function(testContext) {
            const file = NodePath.join(testContext.temporaryDirectory(), 'Plain.txt');
            writeText(file, 'text');
            const path = NodePath.join(file, 'Inside.txt');

            Assert.has(File.readText(path), { outcome: 'Failure', failure: 'Missing', code: 'ENOTDIR' });
        });

        Test.case('fails IsDirectory for a directory', function(testContext) {
            const directory = testContext.temporaryDirectory();

            Assert.equal(File.readText(directory), {
                outcome: 'Failure',
                failure: 'IsDirectory',
                message: `cannot read ${directory}: is a directory`,
                path: directory,
                code: 'EISDIR',
            });
        });

        Test.case('fails NotPermitted for a file the process may not read', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Closed.txt');
            writeText(path, 'secret');
            Assert.succeeded(File.setPermissions(path, 0o000));

            Assert.equal(File.readText(path), {
                outcome: 'Failure',
                failure: 'NotPermitted',
                message: `cannot read ${path}: permission denied`,
                path,
                code: 'EACCES',
            });
        });

        Test.case('fails Other naming the code for a symbolic link that points at itself', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Loop');
            // The module leaves links out, so the case makes its own through node:fs.
            Assert.succeeded(File.createSymbolicLink(path, path));

            Assert.equal(File.readText(path), {
                outcome: 'Failure',
                failure: 'Other',
                message: `cannot read ${path}: failed (ELOOP)`,
                path,
                code: 'ELOOP',
            });
        });

        Test.case(
            'throws on the TypeError node:fs gives a path holding a NUL, a wrong argument and so a bug',
            function(testContext) {
                const path = NodePath.join(testContext.temporaryDirectory(), 'a\0b');

                Assert.throws(
                    function() {
                        return File.readText(path);
                    },
                    { name: 'TypeError', message: /null bytes/u },
                );
            },
        );
    });

    Test.group('readBytes', function() {
        Test.case('reads a file as its bytes', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Sample.bin');
            Assert.succeeded(File.write(path, new Uint8Array([0, 1, 254, 255])));

            const read = File.readBytes(path);

            Assert.succeeded(read);
            Assert.equal([...read.bytes], [0, 1, 254, 255]);
        });

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent.bin');

            Assert.failed(File.readBytes(path), { message: `cannot read ${path}: no such file` });
        });
    });

    Test.group('write', function() {
        Test.case('writes text and replaces what the file held', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Sample.txt');

            Assert.succeeded(File.write(path, 'first, and longer'));
            Assert.equal(File.write(path, 'second'), { outcome: 'Success' });

            Assert.equal(textAt(path), 'second');
        });

        Test.case('fails Missing when the directory above the file is not there', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent', 'Sample.txt');

            Assert.equal(File.write(path, 'text'), {
                outcome: 'Failure',
                failure: 'Missing',
                message: `cannot write ${path}: no such file`,
                path,
                code: 'ENOENT',
            });
        });

        Test.case('creates the missing directories above the file with createDirectories', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'One', 'Two', 'Sample.txt');

            Assert.succeeded(File.write(path, 'text', { createDirectories: true }));

            Assert.equal(textAt(path), 'text');
        });

        Test.case(
            'fails NotDirectory with createDirectories when a file stands where a directory would',
            function(testContext) {
                const file = NodePath.join(testContext.temporaryDirectory(), 'Plain.txt');
                writeText(file, 'text');
                const path = NodePath.join(file, 'Sample.txt');

                Assert.equal(File.write(path, 'text', { createDirectories: true }), {
                    outcome: 'Failure',
                    failure: 'NotDirectory',
                    message: `cannot write ${path}: not a directory`,
                    path,
                    code: 'EEXIST',
                });
            },
        );

        Test.case('gives a file it creates the permissions asked for', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Secret.txt');

            Assert.succeeded(File.write(path, 'text', { permissions: 0o600 }));

            Assert.has(File.status(path), { outcome: 'Success', permissions: 0o600 });
        });

        Test.case('writes with onlyIfMissing when nothing is at the path', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Lock');

            Assert.succeeded(File.write(path, 'mine', { onlyIfMissing: true }));

            Assert.equal(textAt(path), 'mine');
        });

        Test.case('fails AlreadyExists with onlyIfMissing and leaves the file as it was', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Lock');
            writeText(path, 'theirs');

            Assert.equal(File.write(path, 'mine', { onlyIfMissing: true }), {
                outcome: 'Failure',
                failure: 'AlreadyExists',
                message: `cannot write ${path}: already exists`,
                path,
                code: 'EEXIST',
            });
            Assert.equal(textAt(path), 'theirs');
        });

        Test.case('replaces the file atomically and leaves nothing beside it', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const path = NodePath.join(directory, 'Sample.json');
            writeText(path, 'old');

            Assert.succeeded(File.write(path, 'new', { atomic: true, permissions: 0o600 }));

            Assert.equal(textAt(path), 'new');
            Assert.has(File.status(path), { outcome: 'Success', permissions: 0o600 });
            Assert.equal(namesIn(directory), ['Sample.json']);
        });

        Test.case('removes its writing file when an atomic write fails', function(testContext) {
            const directory = testContext.temporaryDirectory();
            // A file can't be renamed over a directory, so the rename fails after the writing file is written.
            const path = NodePath.join(directory, 'Taken');
            Assert.succeeded(Directory.create(path));

            Assert.has(File.write(path, 'text', { atomic: true }), { outcome: 'Failure', path });

            Assert.equal(namesIn(directory), ['Taken']);
        });

        Test.case(
            'fails AlreadyExists atomically with onlyIfMissing and leaves the file as it was',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const path = NodePath.join(directory, 'Lock');
                writeText(path, 'theirs');

                Assert.has(File.write(path, 'mine', { atomic: true, onlyIfMissing: true }), {
                    outcome: 'Failure',
                    failure: 'AlreadyExists',
                });

                Assert.equal(textAt(path), 'theirs');
                Assert.equal(namesIn(directory), ['Lock']);
            },
        );

        Test.case('writes atomically with onlyIfMissing when nothing is at the path', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const path = NodePath.join(directory, 'Lock');

            Assert.succeeded(File.write(path, 'mine', { atomic: true, onlyIfMissing: true }));

            Assert.equal(textAt(path), 'mine');
            Assert.equal(namesIn(directory), ['Lock']);
        });
    });

    Test.group('append', function() {
        Test.case('adds to the end of a file and creates one that is not there', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Log.txt');

            Assert.succeeded(File.append(path, 'one\n'));
            Assert.succeeded(File.append(path, new TextEncoder().encode('two\n')));

            Assert.equal(textAt(path), 'one\ntwo\n');
        });

        Test.case('fails IsDirectory for a directory', function(testContext) {
            const directory = testContext.temporaryDirectory();

            Assert.failed(File.append(directory, 'text'), { message: `cannot append to ${directory}: is a directory` });
        });
    });

    Test.group('exists and missing', function() {
        Test.case('answer whether something is at the path', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const path = NodePath.join(directory, 'Sample.txt');

            Assert.false(File.exists(path));
            Assert.true(File.missing(path));
            writeText(path, 'text');
            Assert.true(File.exists(path));
            Assert.false(File.missing(path));
            Assert.true(File.exists(directory));
        });
    });

    Test.group('status', function() {
        Test.case('describes a file', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Sample.txt');
            Assert.succeeded(File.write(path, 'five!', { permissions: 0o640 }));
            const before = Date.now();

            const status = File.status(path);

            Assert.succeeded(status);
            Assert.equal(status.type, 'File');
            Assert.equal(status.sizeInBytes, 5);
            Assert.equal(status.permissions, 0o640);
            // The file was written a moment ago, and a file system's clock may round to the second.
            Assert.between(status.modifiedAtInMilliseconds, before - 2000, before + 2000);
        });

        Test.case('describes a directory', function(testContext) {
            Assert.has(File.status(testContext.temporaryDirectory()), { outcome: 'Success', type: 'Directory' });
        });

        Test.case('follows a symbolic link unless followSymbolicLinks is false', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const target = NodePath.join(directory, 'Target.txt');
            const link = NodePath.join(directory, 'Link');
            writeText(target, 'text');
            Assert.succeeded(File.createSymbolicLink(target, link));

            Assert.has(File.status(link), { outcome: 'Success', type: 'File' });
            Assert.has(File.status(link, { followSymbolicLinks: false }), { outcome: 'Success', type: 'SymbolicLink' });
        });

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.status(path), { message: `cannot read the status of ${path}: no such file` });
        });
    });

    Test.group('realPath', function() {
        Test.case('follows symbolic links to the real path', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const target = NodePath.join(directory, 'Target.txt');
            const link = NodePath.join(directory, 'Link');
            writeText(target, 'text');
            Assert.succeeded(File.createSymbolicLink(target, link));

            const real = File.realPath(link);

            Assert.succeeded(real);
            Assert.equal(real.realPath, NodeFileSystem.realpathSync(target));
        });

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.realPath(path), { message: `cannot resolve ${path}: no such file` });
        });
    });

    Test.group('remove', function() {
        Test.case('removes a file', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Sample.txt');
            writeText(path, 'text');

            Assert.equal(File.remove(path), { outcome: 'Success', removed: true });

            Assert.true(File.missing(path));
        });

        Test.case('succeeds with removed false when nothing is at the path', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const file = NodePath.join(directory, 'Plain.txt');
            writeText(file, 'text');

            Assert.equal(File.remove(NodePath.join(directory, 'Absent')), { outcome: 'Success', removed: false });
            Assert.equal(File.remove(NodePath.join(file, 'Inside')), { outcome: 'Success', removed: false });
        });

        Test.case('fails IsDirectory for a directory, whatever code the system gave', function(testContext) {
            const directory = testContext.temporaryDirectory();

            const removed = File.remove(directory);

            Assert.has(removed, {
                outcome: 'Failure',
                failure: 'IsDirectory',
                message: `cannot remove ${directory}: is a directory`,
            });
            Assert.failed(removed);
            // macOS answers unlink of a directory with `EPERM`, Linux with `EISDIR`.
            Assert.oneOf(removed.code, ['EPERM', 'EISDIR']);
            Assert.true(File.exists(directory));
        });

        Test.case('removes a symbolic link and leaves what it points at', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const target = NodePath.join(directory, 'Target.txt');
            const link = NodePath.join(directory, 'Link');
            writeText(target, 'text');
            Assert.succeeded(File.createSymbolicLink(target, link));

            Assert.equal(File.remove(link), { outcome: 'Success', removed: true });

            Assert.equal(namesIn(directory), ['Target.txt']);
        });
    });

    Test.group('move', function() {
        Test.case('moves a file and replaces one at the target', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = NodePath.join(directory, 'From.txt');
            const to = NodePath.join(directory, 'To.txt');
            writeText(from, 'moving');
            writeText(to, 'replaced');

            Assert.equal(File.move(from, to), { outcome: 'Success' });

            Assert.equal(namesIn(directory), ['To.txt']);
            Assert.equal(textAt(to), 'moving');
        });

        Test.case('fails Missing naming both paths when nothing is at the source', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = NodePath.join(directory, 'Absent');
            const to = NodePath.join(directory, 'To');

            Assert.equal(File.move(from, to), {
                outcome: 'Failure',
                failure: 'Missing',
                message: `cannot move ${from} to ${to}: no such file`,
                path: from,
                code: 'ENOENT',
            });
        });

        Test.case('fails NotEmpty moving a directory onto one that holds entries', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = NodePath.join(directory, 'From');
            const to = NodePath.join(directory, 'To');
            Assert.succeeded(Directory.create(from));
            Assert.succeeded(File.write(NodePath.join(to, 'Kept.txt'), 'text', { createDirectories: true }));

            Assert.has(File.move(from, to), {
                outcome: 'Failure',
                failure: 'NotEmpty',
                message: `cannot move ${from} to ${to}: not empty`,
                code: 'ENOTEMPTY',
            });
        });
    });

    Test.group('copy', function() {
        Test.case('copies a file and replaces one at the target', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = NodePath.join(directory, 'From.txt');
            const to = NodePath.join(directory, 'To.txt');
            writeText(from, 'copied');
            writeText(to, 'replaced');

            Assert.equal(File.copy(from, to), { outcome: 'Success' });

            Assert.equal(textAt(from), 'copied');
            Assert.equal(textAt(to), 'copied');
        });

        Test.case('fails AlreadyExists with onlyIfMissing and leaves the target as it was', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = NodePath.join(directory, 'From.txt');
            const to = NodePath.join(directory, 'To.txt');
            writeText(from, 'copied');
            writeText(to, 'kept');

            Assert.equal(File.copy(from, to, { onlyIfMissing: true }), {
                outcome: 'Failure',
                failure: 'AlreadyExists',
                message: `cannot copy ${from} to ${to}: already exists`,
                path: from,
                code: 'EEXIST',
            });
            Assert.equal(textAt(to), 'kept');
        });

        Test.case('copies with onlyIfMissing when nothing is at the target', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = NodePath.join(directory, 'From.txt');
            const to = NodePath.join(directory, 'To.txt');
            writeText(from, 'copied');

            Assert.succeeded(File.copy(from, to, { onlyIfMissing: true }));

            Assert.equal(textAt(to), 'copied');
        });

        Test.case('fails Missing when nothing is at the source', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = NodePath.join(directory, 'Absent');

            Assert.has(File.copy(from, NodePath.join(directory, 'To')), { outcome: 'Failure', failure: 'Missing' });
        });
    });

    Test.group('setPermissions', function() {
        Test.case('sets the permission bits', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Sample.txt');
            writeText(path, 'text');

            Assert.equal(File.setPermissions(path, 0o751), { outcome: 'Success' });

            Assert.has(File.status(path), { outcome: 'Success', permissions: 0o751 });
        });

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.setPermissions(path, 0o600), {
                message: `cannot set the permissions of ${path}: no such file`,
            });
        });
    });
});

// Waits until check answers true, looking every few milliseconds, or fails once the bound has passed.
async function eventually(check: () => boolean, what: string): Promise<void> {
    const deadline = Date.now() + 5_000;
    while(!check()) {
        if(Date.now() > deadline) {
            throw new Error(`waited 5 seconds and ${what} never happened`);
        }
        await delay(10);
    }
}

Test.group('File, ranges, links and watches', function() {
    Test.group('readByteRange', function() {
        Test.case('reads only the bytes of the range', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');

            const range = File.readByteRange(path, { fromByte: 3, length: 4 });
            Assert.succeeded(range);
            Assert.equal(new TextDecoder().decode(range.bytes), '3456');
        });

        Test.case('reads fewer bytes when the file ends first, and none past its end', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');

            const tail = File.readByteRange(path, { fromByte: 8, length: 10 });
            Assert.succeeded(tail);
            Assert.equal(new TextDecoder().decode(tail.bytes), '89');
            const past = File.readByteRange(path, { fromByte: 20, length: 4 });
            Assert.succeeded(past);
            Assert.equal(past.bytes.byteLength, 0);
        });

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent.txt');

            Assert.failed(File.readByteRange(path, { fromByte: 0, length: 1 }), {
                message: `cannot read ${path}: no such file`,
            });
        });

        Test.case('throws a RangeError for a range that is not whole numbers no less than zero', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');

            Assert.throws(
                function() {
                    return File.readByteRange(path, { fromByte: -1, length: 1 });
                },
                { name: 'RangeError' },
            );
            Assert.throws(
                function() {
                    return File.readByteRange(path, { fromByte: 0, length: 1.5 });
                },
                { name: 'RangeError' },
            );
        });
    });

    Test.group('isExecutable', function() {
        Test.case(
            'answers true for a file this user may run, and false for one it may not or nothing',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const runnable = NodePath.join(directory, 'run.sh');
                const plain = NodePath.join(directory, 'plain.sh');
                Assert.succeeded(File.write(runnable, '#!/bin/sh\n', { permissions: 0o755 }));
                Assert.succeeded(File.write(plain, '#!/bin/sh\n', { permissions: 0o644 }));

                Assert.true(File.isExecutable(runnable));
                Assert.false(File.isExecutable(plain));
                Assert.false(File.isExecutable(NodePath.join(directory, 'absent.sh')));
            },
        );
    });

    Test.group('createSymbolicLink and readSymbolicLink', function() {
        Test.case('creates a link to a target written as given, and reads it back', function(testContext) {
            const directory = testContext.temporaryDirectory();
            writeText(NodePath.join(directory, 'Target.txt'), 'through the link');
            const link = NodePath.join(directory, 'Link.txt');

            Assert.succeeded(File.createSymbolicLink('Target.txt', link));
            Assert.equal(File.readSymbolicLink(link), { outcome: 'Success', target: 'Target.txt' });
            Assert.equal(textAt(link), 'through the link');
        });

        Test.case('fails AlreadyExists for a link where something already is', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const taken = NodePath.join(directory, 'Taken.txt');
            writeText(taken, 'here first');

            const result = File.createSymbolicLink('Target.txt', taken);
            Assert.failed(result, { message: `cannot link ${taken} to Target.txt: already exists` });
            Assert.equal(result.failure, 'AlreadyExists');
        });

        Test.case(
            'fails Other for a path that is not a link, and Missing for one with nothing at it',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const plain = NodePath.join(directory, 'Plain.txt');
                writeText(plain, 'not a link');

                const notLink = File.readSymbolicLink(plain);
                Assert.failed(notLink);
                Assert.equal(notLink.failure, 'Other');
                Assert.equal(notLink.code, 'EINVAL');
                const absent = File.readSymbolicLink(NodePath.join(directory, 'Absent.txt'));
                Assert.failed(absent);
                Assert.equal(absent.failure, 'Missing');
            },
        );
    });

    Test.group('watch', function() {
        Test.case('tells each change to a file until the watcher is stopped', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Watched.txt');
            writeText(path, 'first');
            let changes = 0;

            const watch = File.watch(path, {
                changed: function() {
                    changes++;
                },
            });
            Assert.succeeded(watch);
            testContext.afterTest(function() {
                watch.watcher.stop();
            });
            // macOS can miss a write made the moment a file's watch starts, so it writes until one is heard.
            await eventually(function() {
                Assert.succeeded(File.append(path, ' more'));
                return changes > 0;
            }, 'a change to the file');
            watch.watcher.stop();
            const changesWhenStopped = changes;
            Assert.succeeded(File.append(path, ' third'));
            await delay(100);
            Assert.equal(changes, changesWhenStopped);
        });

        Test.case('names the entry that changed in a watched directory', async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const names: (string | undefined)[] = [];

            const watch = File.watch(directory, {
                changed: function(name) {
                    names.push(name);
                },
            });
            Assert.succeeded(watch);
            testContext.afterTest(function() {
                watch.watcher.stop();
            });
            await eventually(function() {
                writeText(NodePath.join(directory, 'Arrived.txt'), 'new');
                return names.includes('Arrived.txt');
            }, 'the new entry named');
        });

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent.txt');

            const watch = File.watch(path, {
                changed: function() {
                    // Nothing is there to change.
                },
            });
            Assert.failed(watch, { message: `cannot watch ${path}: no such file` });
            Assert.equal(watch.failure, 'Missing');
        });
    });
});

// The CommonJS exports behind node:fs. Its ESM namespace is sealed, so a function is stood in here and pushed into the
// live bindings File.ts reads by syncBuiltinESMExports, as LoomUnitBox.test.ts does for node:child_process. A write
// stream reaches this object itself, so a stand-in for its writes needs no push.
function isFileSystemModule(value: unknown): value is typeof NodeFileSystem {
    return typeof value === 'object' && value !== null && 'fsyncSync' in value && 'write' in value;
}
const fileSystemExports: unknown = NodeModule.createRequire(import.meta.url)('node:fs');

/*
 * What one flush to disk was given: a file or a directory, by its inode, which a rename keeps, and for a directory the
 * names it held then, since a flush only keeps the names already there.
 */
type FlushType =
    | { readonly type: 'File'; readonly inode: number }
    | { readonly type: 'Directory'; readonly inode: number; readonly names: readonly string[] };

// A system error as Node throws one, carrying its code.
function systemError(code: string): Error {
    return Object.assign(new Error(`${code}: stood in by the test`), { code });
}

// The inode at path, which names the file whatever name it has.
function inodeAt(path: string): number {
    return NodeFileSystem.statSync(path).ino;
}

/*
 * Records every flush to disk File makes until the test ends, oldest first, then flushes as the system would, unless
 * refuseWith names a code for that kind of flush, which it throws instead. A directory's descriptor names no path, so
 * a flush of the case's directory lists its names from the path given, and any other directory's lists none.
 */
function recordFlushes(
    testContext: TestContext,
    directory: string,
    refuseWith?: (type: FlushType['type']) => string | undefined,
): readonly FlushType[] {
    Assert.true(isFileSystemModule(fileSystemExports), 'node:fs has no fsyncSync to stand in');
    const fsyncSync = fileSystemExports.fsyncSync;
    const flushes: FlushType[] = [];
    fileSystemExports.fsyncSync = function(descriptor: number): void {
        const status = NodeFileSystem.fstatSync(descriptor);
        const type = status.isDirectory() ? 'Directory' : 'File';
        if(type === 'File') {
            flushes.push({ type, inode: status.ino });
        }
        else {
            flushes.push({
                type,
                inode: status.ino,
                names: status.ino === inodeAt(directory) ? namesIn(directory) : [],
            });
        }
        const code = refuseWith?.(type);
        if(code !== undefined) {
            throw systemError(code);
        }
        fsyncSync(descriptor);
    };
    NodeModule.syncBuiltinESMExports();
    testContext.afterTest(function() {
        fileSystemExports.fsyncSync = fsyncSync;
        NodeModule.syncBuiltinESMExports();
    });
    return flushes;
}

// The identity of the file at path, asserting it was read.
function succeededIdentity(path: string): FileIdentityInterface {
    const read = File.identity(path);
    Assert.succeeded(read);
    return read.identity;
}

// Whether a descriptor is still open in this process.
function isOpen(descriptor: number): boolean {
    try {
        NodeFileSystem.fstatSync(descriptor);
        return true;
    }
    catch(error) {
        Assert.has(error, { code: 'EBADF' });
        return false;
    }
}

// Runs a child Node that writes text to its standard output, the descriptor it is handed, and waits for it to end.
function runChildWriting(descriptor: number, text: string): void {
    const child = NodeChildProcess.spawnSync(
        process.execPath,
        ['--eval', `process.stdout.write(${JSON.stringify(text)})`],
        { stdio: ['ignore', descriptor, 'ignore'] },
    );
    Assert.equal(child.status, 0);
}

Test.group('File, durable writes, writers, children and times', function() {
    Test.group('write durable', function() {
        Test.case('flushes the file, then the directory that holds its name', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const path = NodePath.join(directory, 'Kept.json');
            writeText(path, 'old, and longer');
            const flushes = recordFlushes(testContext, directory);

            Assert.equal(File.write(path, 'new', { durable: true, permissions: 0o600 }), { outcome: 'Success' });

            Assert.equal(textAt(path), 'new');
            Assert.equal(flushes, [
                { type: 'File', inode: inodeAt(path) },
                { type: 'Directory', inode: inodeAt(directory), names: ['Kept.json'] },
            ]);
        });

        Test.case(
            'with atomic, flushes the writing file before it takes the name, then the directory',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const path = NodePath.join(directory, 'Kept.json');
                writeText(path, 'old');
                const flushes = recordFlushes(testContext, directory);

                Assert.succeeded(File.write(path, 'new', { atomic: true, durable: true, permissions: 0o600 }));

                Assert.equal(textAt(path), 'new');
                Assert.has(File.status(path), { outcome: 'Success', permissions: 0o600 });
                Assert.equal(namesIn(directory), ['Kept.json']);
                // The writing file's inode is the one the name holds now, so the flush was of the content renamed in, and
                // the directory was flushed once the name held it and the writing name was gone.
                Assert.equal(flushes, [
                    { type: 'File', inode: inodeAt(path) },
                    { type: 'Directory', inode: inodeAt(directory), names: ['Kept.json'] },
                ]);
            },
        );

        Test.case(
            'with atomic and onlyIfMissing, links the flushed file in, and leaves a taken name as it was',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const path = NodePath.join(directory, 'Journal.json');
                const flushes = recordFlushes(testContext, directory);

                Assert.succeeded(File.write(path, 'mine', { atomic: true, onlyIfMissing: true, durable: true }));
                Assert.has(File.write(path, 'again', { atomic: true, onlyIfMissing: true, durable: true }), {
                    outcome: 'Failure',
                    failure: 'AlreadyExists',
                });

                Assert.equal(textAt(path), 'mine');
                Assert.equal(namesIn(directory), ['Journal.json']);
                Assert.equal(flushes.slice(0, 2), [
                    { type: 'File', inode: inodeAt(path) },
                    { type: 'Directory', inode: inodeAt(directory), names: ['Journal.json'] },
                ]);
            },
        );

        Test.case('flushes nothing without durable', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const flushes = recordFlushes(testContext, directory);

            Assert.succeeded(File.write(NodePath.join(directory, 'Plain.txt'), 'text'));
            Assert.succeeded(File.write(NodePath.join(directory, 'Atomic.txt'), 'text', { atomic: true }));

            Assert.empty(flushes);
        });

        Test.case('succeeds when the file system says it cannot flush a directory', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const path = NodePath.join(directory, 'Kept.json');
            recordFlushes(testContext, directory, function(type) {
                return type === 'Directory' ? 'EINVAL' : undefined;
            });

            Assert.succeeded(File.write(path, 'new', { atomic: true, durable: true }));
            Assert.succeeded(File.write(path, 'newer', { durable: true }));

            Assert.equal(textAt(path), 'newer');
        });

        Test.case(
            'fails when the file cannot be flushed, and leaves nothing a reader could take for whole',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const atomicPath = NodePath.join(directory, 'Atomic.json');
                const newPath = NodePath.join(directory, 'New.json');
                writeText(atomicPath, 'old');
                recordFlushes(testContext, directory, function(type) {
                    return type === 'File' ? 'EIO' : undefined;
                });

                Assert.equal(File.write(atomicPath, 'new', { atomic: true, durable: true }), {
                    outcome: 'Failure',
                    failure: 'Other',
                    message: `cannot write ${atomicPath}: failed (EIO)`,
                    path: atomicPath,
                    code: 'EIO',
                });
                Assert.has(File.write(newPath, 'new', { onlyIfMissing: true, durable: true }), {
                    outcome: 'Failure',
                    code: 'EIO',
                });

                Assert.equal(textAt(atomicPath), 'old');
                Assert.equal(namesIn(directory), ['Atomic.json']);
            },
        );
    });

    Test.group('flushToDisk', function() {
        Test.case('flushes a file and a directory', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const path = NodePath.join(directory, 'Database.db');
            writeText(path, 'pages');
            const flushes = recordFlushes(testContext, directory);

            Assert.equal(File.flushToDisk(path), { outcome: 'Success' });
            Assert.equal(File.flushToDisk(directory), { outcome: 'Success' });

            Assert.equal(flushes, [
                { type: 'File', inode: inodeAt(path) },
                { type: 'Directory', inode: inodeAt(directory), names: ['Database.db'] },
            ]);
        });

        Test.case(
            'succeeds for a directory the file system cannot flush, and fails for such a file',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const path = NodePath.join(directory, 'Database.db');
                writeText(path, 'pages');
                recordFlushes(testContext, directory, function() {
                    return 'EINVAL';
                });

                Assert.succeeded(File.flushToDisk(directory));
                Assert.failed(File.flushToDisk(path), { message: `cannot flush ${path}: failed (EINVAL)` });
            },
        );

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent');

            Assert.equal(File.flushToDisk(path), {
                outcome: 'Failure',
                failure: 'Missing',
                message: `cannot flush ${path}: no such file`,
                path,
                code: 'ENOENT',
            });
        });
    });

    Test.group('openWriter', function() {
        Test.case('writes pieces in order, replacing what the file held', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Export.jsonl');
            writeText(path, 'an earlier export, longer than this one');

            const opened = File.openWriter(path);
            Assert.succeeded(opened);
            opened.writer.write('{"one":1}\n');
            opened.writer.write(new TextEncoder().encode('{"grüße":2}\n'));

            Assert.equal(await opened.writer.close(), { outcome: 'Success' });
            Assert.equal(textAt(path), '{"one":1}\n{"grüße":2}\n');
        });

        Test.case('adds to the end of the file with append', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Transcript.md');
            writeText(path, 'first session\n');

            const opened = File.openWriter(path, { append: true });
            Assert.succeeded(opened);
            opened.writer.write('second session\n');

            Assert.succeeded(await opened.writer.close());
            Assert.equal(textAt(path), 'first session\nsecond session\n');
        });

        Test.case('fails at the open when the directory above the file is not there', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent', 'Log.txt');

            Assert.equal(File.openWriter(path, { append: true }), {
                outcome: 'Failure',
                failure: 'Missing',
                message: `cannot append to ${path}: no such file`,
                path,
                code: 'ENOENT',
            });
        });

        Test.case(
            'answers a failed write from close, and the process hears it rather than ending',
            async function(testContext) {
                const path = NodePath.join(testContext.temporaryDirectory(), 'Log.txt');
                Assert.true(isFileSystemModule(fileSystemExports), 'node:fs has no write to stand in');
                const write = fileSystemExports.write;
                const writev = fileSystemExports.writev;
                // A write stream writes one piece through write and several buffered pieces through writev; each fails.
                const failWrite = function(...values: unknown[]): void {
                    const callback = values.at(-1);
                    Assert.true(typeof callback === 'function', 'a stream writes with a callback last');
                    process.nextTick(callback, systemError('EIO'));
                };
                fileSystemExports.write = Object.assign(failWrite, { __promisify__: write.__promisify__ });
                fileSystemExports.writev = Object.assign(failWrite, { __promisify__: writev.__promisify__ });
                testContext.afterTest(function() {
                    fileSystemExports.write = write;
                    fileSystemExports.writev = writev;
                });

                const opened = File.openWriter(path);
                Assert.succeeded(opened);
                opened.writer.write('lost\n');
                opened.writer.write('let go\n');

                Assert.equal(await opened.writer.close(), {
                    outcome: 'Failure',
                    failure: 'Other',
                    message: `cannot write ${path}: failed (EIO)`,
                    path,
                    code: 'EIO',
                });
            },
        );

        Test.case('answers the same from a second close, and throws on a write after one', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Log.txt');
            const opened = File.openWriter(path);
            Assert.succeeded(opened);

            Assert.succeeded(await opened.writer.close());
            Assert.succeeded(await opened.writer.close());
            Assert.throws(
                function() {
                    opened.writer.write('late');
                },
                { name: 'BugError', message: `File.openWriter: wrote to ${path} after its writer was closed` },
            );
        });
    });

    Test.group('openForChild', function() {
        Test.case("hands the child the file's descriptor and closes this process's copy after", function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Child.log');
            writeText(path, 'an earlier run\n');
            let handed: number | undefined;

            const started = File.openForChild(path, function(descriptor) {
                handed = descriptor;
                runChildWriting(descriptor, 'from the child\n');
                return 'spawned';
            });

            Assert.equal(started, { outcome: 'Success', started: 'spawned' });
            Assert.equal(textAt(path), 'from the child\n');
            Assert.false(isOpen(Assert.exists(handed)));
        });

        Test.case('adds the child output to the end of the file with append', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Child.log');
            writeText(path, 'an earlier run\n');

            Assert.succeeded(
                File.openForChild(
                    path,
                    function(descriptor) {
                        runChildWriting(descriptor, 'this run\n');
                    },
                    { append: true },
                ),
            );

            Assert.equal(textAt(path), 'an earlier run\nthis run\n');
        });

        Test.case('closes its copy when start throws, and throws on', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Child.log');
            let handed: number | undefined;

            Assert.throws(
                function() {
                    return File.openForChild(path, function(descriptor) {
                        handed = descriptor;
                        throw new Error('spawn failed');
                    });
                },
                { message: 'spawn failed' },
            );

            Assert.false(isOpen(Assert.exists(handed)));
        });

        Test.case(
            'fails without calling start when the open fails, as onlyIfMissing on a taken name',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const taken = NodePath.join(directory, 'Taken.patch');
                writeText(taken, 'here first');
                const start = testContext.fake(function(descriptor: number): number {
                    return descriptor;
                });

                Assert.equal(File.openForChild(taken, start, { onlyIfMissing: true }), {
                    outcome: 'Failure',
                    failure: 'AlreadyExists',
                    message: `cannot write ${taken}: already exists`,
                    path: taken,
                    code: 'EEXIST',
                });
                Assert.failed(File.openForChild(NodePath.join(directory, 'Absent', 'Child.log'), start), {
                    message: `cannot write ${NodePath.join(directory, 'Absent', 'Child.log')}: no such file`,
                });
                Assert.empty(start.calls);
                Assert.equal(textAt(taken), 'here first');
            },
        );
    });

    Test.group('setTimes', function() {
        Test.case('sets when the file was last read and last changed', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Sample.txt');
            writeText(path, 'text');

            Assert.equal(
                File.setTimes(path, {
                    accessedAtInMilliseconds: 1_700_000_000_500,
                    modifiedAtInMilliseconds: 1_600_000_000_000,
                }),
                { outcome: 'Success' },
            );

            Assert.has(File.status(path), {
                outcome: 'Success',
                accessedAtInMilliseconds: 1_700_000_000_500,
                modifiedAtInMilliseconds: 1_600_000_000_000,
            });
        });

        Test.case("takes another file's status as it is, to carry its times over", function(testContext) {
            const directory = testContext.temporaryDirectory();
            const source = NodePath.join(directory, 'Source.jsonl');
            const copy = NodePath.join(directory, 'Source.jsonl.zst');
            writeText(source, 'text');
            writeText(copy, 'compressed');
            Assert.succeeded(
                File.setTimes(source, {
                    accessedAtInMilliseconds: 1_500_000_000_000,
                    modifiedAtInMilliseconds: 1_400_000_000_000,
                }),
            );
            const sourceStatus = File.status(source);
            Assert.succeeded(sourceStatus);

            Assert.succeeded(File.setTimes(copy, sourceStatus));

            Assert.has(File.status(copy), {
                outcome: 'Success',
                accessedAtInMilliseconds: 1_500_000_000_000,
                modifiedAtInMilliseconds: 1_400_000_000_000,
            });
        });

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.setTimes(path, { accessedAtInMilliseconds: 0, modifiedAtInMilliseconds: 0 }), {
                message: `cannot set the times of ${path}: no such file`,
            });
        });
    });

    Test.group('createHardLink', function() {
        Test.case(
            'gives the file a second name, and a write through one is seen through the other',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const existing = NodePath.join(directory, 'Lock');
                const path = NodePath.join(directory, 'Lock.backup');
                writeText(existing, 'held');

                Assert.equal(File.createHardLink(existing, path), { outcome: 'Success' });
                Assert.succeeded(File.append(path, ' by me'));

                Assert.equal(textAt(existing), 'held by me');
                Assert.equal(inodeAt(path), inodeAt(existing));
            },
        );

        Test.case('fails AlreadyExists and replaces nothing when the name is taken', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const existing = NodePath.join(directory, 'Aside');
            const path = NodePath.join(directory, 'Lock');
            writeText(existing, 'aside');
            writeText(path, 'taken since');

            Assert.equal(File.createHardLink(existing, path), {
                outcome: 'Failure',
                failure: 'AlreadyExists',
                message: `cannot link ${path} to ${existing}: already exists`,
                path,
                code: 'EEXIST',
            });
            Assert.equal(textAt(path), 'taken since');
        });

        Test.case('fails Missing when nothing is at the existing name', function(testContext) {
            const directory = testContext.temporaryDirectory();

            Assert.has(File.createHardLink(NodePath.join(directory, 'Absent'), NodePath.join(directory, 'Link')), {
                outcome: 'Failure',
                failure: 'Missing',
            });
            Assert.equal(namesIn(directory), []);
        });
    });

    Test.group('realPath spelledAsOnDisk', function() {
        Test.case('answers each name as the disk holds it', function(testContext) {
            const directory = NodeFileSystem.realpathSync.native(testContext.temporaryDirectory());
            const path = NodePath.join(directory, 'MixedCase.txt');
            writeText(path, 'text');
            const respelled = NodePath.join(directory, 'mixedcase.TXT');

            // On a volume that ignores case the respelled path names the file, and only the disk's spelling is real.
            if(File.exists(respelled)) {
                Assert.equal(File.realPath(respelled, { spelledAsOnDisk: true }), {
                    outcome: 'Success',
                    realPath: path,
                });
                Assert.equal(File.realPath(respelled), { outcome: 'Success', realPath: respelled });
            }
            else {
                Assert.equal(File.realPath(path, { spelledAsOnDisk: true }), { outcome: 'Success', realPath: path });
            }
        });

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.realPath(path, { spelledAsOnDisk: true }), {
                message: `cannot resolve ${path}: no such file`,
            });
        });
    });

    Test.group('freeBytes', function() {
        Test.case('answers the bytes free to a writer on the volume holding the path', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const volume = NodeFileSystem.statfsSync(directory);
            const expected = volume.bavail * volume.bsize;

            const free = File.freeBytes(directory);

            Assert.succeeded(free);
            // Other writers on the machine change the volume between the two reads, so the answer is held to a gigabyte.
            Assert.between(free.freeBytes, expected - 1e9, expected + 1e9);
        });

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.freeBytes(path), {
                message: `cannot read the free space of the volume holding ${path}: no such file`,
            });
        });
    });
});

Test.group('File, identities, pieces, appenders and named pipes', function() {
    Test.group('identity', function() {
        Test.case(
            'answers one identity for two names of one file, and another for another file',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const original = NodePath.join(directory, 'Original.txt');
                const linked = NodePath.join(directory, 'Linked.txt');
                const other = NodePath.join(directory, 'Other.txt');
                writeText(original, 'one file');
                writeText(other, 'one file');
                Assert.succeeded(File.createHardLink(original, linked));

                const originalIdentity = File.identity(original);
                const linkedIdentity = File.identity(linked);
                const otherIdentity = File.identity(other);

                Assert.succeeded(originalIdentity);
                Assert.succeeded(linkedIdentity);
                Assert.succeeded(otherIdentity);
                Assert.equal(linkedIdentity.identity, originalIdentity.identity);
                Assert.notEqual(otherIdentity.identity, originalIdentity.identity);
                Assert.equal(originalIdentity.identity.inode, BigInt(NodeFileSystem.statSync(original).ino));
            },
        );

        Test.case('follows a symbolic link unless followSymbolicLinks is false', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const target = NodePath.join(directory, 'Target.txt');
            const link = NodePath.join(directory, 'Link');
            writeText(target, 'text');
            Assert.succeeded(File.createSymbolicLink(target, link));

            const followed = File.identity(link);
            const itself = File.identity(link, { followSymbolicLinks: false });

            Assert.succeeded(followed);
            Assert.succeeded(itself);
            Assert.equal(followed.identity, succeededIdentity(target));
            Assert.notEqual(itself.identity, followed.identity);
        });

        // macOS answers /dev/fd's entries with devfs's own device, so only the inode names the file there.
        Test.case('names the inode of the file an open descriptor holds, through /dev/fd', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Held.txt');
            writeText(path, 'held');
            const descriptor = NodeFileSystem.openSync(path, 'r');
            testContext.afterTest(function() {
                NodeFileSystem.closeSync(descriptor);
            });

            Assert.equal(succeededIdentity(`/dev/fd/${String(descriptor)}`).inode, succeededIdentity(path).inode);
        });

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.identity(path), { message: `cannot read the status of ${path}: no such file` });
        });
    });

    Test.group('readInPieces', function() {
        Test.case(
            'hands every piece in order, each its own and no larger than the size asked for',
            async function(testContext) {
                const path = NodePath.join(testContext.temporaryDirectory(), 'Digits.txt');
                writeText(path, '0123456789');
                const pieces: Uint8Array[] = [];

                const read = await File.readInPieces(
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
                        return new TextDecoder().decode(bytes);
                    }),
                    ['0123', '4567', '89'],
                );
            },
        );

        Test.case('waits on a piece answered with a promise before reading the next', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');
            const events: string[] = [];

            Assert.succeeded(
                await File.readInPieces(
                    path,
                    async function(bytes) {
                        const text = new TextDecoder().decode(bytes);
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
            const path = NodePath.join(testContext.temporaryDirectory(), 'Empty.txt');
            writeText(path, '');
            const pieces: Uint8Array[] = [];

            Assert.succeeded(
                await File.readInPieces(path, function(bytes) {
                    pieces.push(bytes);
                }),
            );

            Assert.empty(pieces);
        });

        Test.case('fails Missing for a path with nothing at it, handing over nothing', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent.txt');
            const eachPiece = testContext.fake(function(): undefined {
                // Nothing is read, so nothing is handed over, and the fake answers as a piece's handler that waits on nothing.
                return undefined;
            });

            Assert.equal(await File.readInPieces(path, eachPiece), {
                outcome: 'Failure',
                failure: 'Missing',
                message: `cannot read ${path}: no such file`,
                path,
                code: 'ENOENT',
            });
            Assert.empty(eachPiece.calls);
        });

        Test.case('lets what eachPiece throws go on up as its own', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');

            await Assert.rejects(
                File.readInPieces(path, function() {
                    throw new Error('the consumer failed');
                }),
                { message: 'the consumer failed' },
            );
        });

        Test.case(
            'throws a RangeError for a piece size that is not a whole number above zero',
            async function(testContext) {
                const path = NodePath.join(testContext.temporaryDirectory(), 'Digits.txt');
                writeText(path, '0123456789');

                await Assert.rejects(
                    File.readInPieces(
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
                const path = NodePath.join(testContext.temporaryDirectory(), 'Lines.txt');
                writeText(path, 'first\r\nsecond\n\nfourth');
                const lines: string[] = [];

                Assert.succeeded(
                    await File.readLines(path, function(line) {
                        lines.push(line);
                    }),
                );

                Assert.equal(lines, ['first', 'second', '', 'fourth']);
            },
        );

        Test.case('hands no empty last line after a final line feed', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Lines.txt');
            writeText(path, 'only\n');
            const lines: string[] = [];

            Assert.succeeded(
                await File.readLines(path, function(line) {
                    lines.push(line);
                }),
            );

            Assert.equal(lines, ['only']);
        });

        Test.case('keeps a character whole when its bytes fall in two pieces', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Lines.txt');
            writeText(path, 'grüße\nwelt\n');
            const lines: string[] = [];

            Assert.succeeded(
                await File.readLines(
                    path,
                    function(line) {
                        lines.push(line);
                    },
                    { pieceSizeInBytes: 1 },
                ),
            );

            Assert.equal(lines, ['grüße', 'welt']);
        });

        Test.case('fails Missing for a path with nothing at it', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent.txt');

            Assert.failed(
                await File.readLines(path, function() {
                    // Never called.
                }),
                { message: `cannot read ${path}: no such file` },
            );
        });
    });

    Test.group('copyInBackground', function() {
        Test.case('copies a file while the process goes on', async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = NodePath.join(directory, 'From.bin');
            const to = NodePath.join(directory, 'To.bin');
            writeText(from, 'copied');

            const copying = File.copyInBackground(from, to);

            Assert.equal(await copying, { outcome: 'Success' });
            Assert.equal(textAt(to), 'copied');
        });

        Test.case('fails AlreadyExists with onlyIfMissing and Missing for no source', async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = NodePath.join(directory, 'From.bin');
            const to = NodePath.join(directory, 'To.bin');
            writeText(from, 'copied');
            writeText(to, 'kept');

            Assert.has(await File.copyInBackground(from, to, { onlyIfMissing: true }), {
                outcome: 'Failure',
                failure: 'AlreadyExists',
                message: `cannot copy ${from} to ${to}: already exists`,
            });
            Assert.has(await File.copyInBackground(NodePath.join(directory, 'Absent'), to), {
                outcome: 'Failure',
                failure: 'Missing',
            });
            Assert.equal(textAt(to), 'kept');
        });
    });

    Test.group('openAppender', function() {
        Test.case('adds to the end in order and cuts back to an earlier length', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Delta.sql');
            writeText(path, 'an older delta, longer than this one');
            const opened = File.openAppender(path);
            Assert.succeeded(opened);

            Assert.succeeded(opened.appender.append('-- header\n'));
            const tableStart = opened.appender.lengthInBytes();
            Assert.succeeded(opened.appender.append(new TextEncoder().encode('half a table, grüße\n')));
            Assert.equal(opened.appender.cutBackTo(tableStart), { outcome: 'Success' });
            Assert.succeeded(opened.appender.append('the next table\n'));
            Assert.equal(opened.appender.close(), { outcome: 'Success' });

            Assert.equal(textAt(path), '-- header\nthe next table\n');
            Assert.equal(opened.appender.lengthInBytes(), 25);
        });

        Test.case('keeps what the file held with append, and goes on from its end', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Delta.sql');
            writeText(path, 'kept\n');
            const opened = File.openAppender(path, { append: true });
            Assert.succeeded(opened);

            Assert.equal(opened.appender.lengthInBytes(), 5);
            Assert.succeeded(opened.appender.append('added\n'));
            Assert.succeeded(opened.appender.close());

            Assert.equal(textAt(path), 'kept\nadded\n');
        });

        Test.case('throws a RangeError for a cut past the length, and a BugError after close', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Delta.sql');
            const opened = File.openAppender(path);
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
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent', 'Delta.sql');

            Assert.failed(File.openAppender(path), { message: `cannot write ${path}: no such file` });
        });
    });

    Test.group('named pipes', function() {
        Test.case('creates a named pipe with the permissions asked for, which status names', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'inbox.pipe');

            Assert.equal(File.createNamedPipe(path, { permissions: 0o600 }), { outcome: 'Success' });

            Assert.has(File.status(path), { outcome: 'Success', type: 'NamedPipe', permissions: 0o600 });
        });

        Test.case(
            'fails AlreadyExists where something is, and Missing where the directory above is not',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const taken = NodePath.join(directory, 'taken.pipe');
                writeText(taken, 'a file');
                const homeless = NodePath.join(directory, 'Absent', 'inbox.pipe');

                Assert.equal(File.createNamedPipe(taken), {
                    outcome: 'Failure',
                    failure: 'AlreadyExists',
                    message: `cannot create ${taken}: already exists`,
                    path: taken,
                    code: 'EEXIST',
                });
                Assert.has(File.createNamedPipe(homeless), { outcome: 'Failure', failure: 'Missing' });
            },
        );

        Test.case(
            'carries what a writer puts in to a reader, and reads nothing when nothing came',
            function(testContext) {
                const path = NodePath.join(testContext.temporaryDirectory(), 'inbox.pipe');
                Assert.succeeded(File.createNamedPipe(path));
                const reading = File.openPipeForReading(path);
                Assert.succeeded(reading);
                testContext.afterTest(function() {
                    reading.pipe.close();
                });
                const writing = File.openPipeForWriting(path);
                Assert.succeeded(writing);
                testContext.afterTest(function() {
                    writing.pipe.close();
                });

                Assert.equal(writing.pipe.write('{"sequence":1}\n'), { outcome: 'Success', writtenBytes: 15 });
                const delivered = reading.pipe.read();
                const nothing = reading.pipe.read();

                Assert.succeeded(delivered);
                Assert.equal(new TextDecoder().decode(delivered.bytes), '{"sequence":1}\n');
                Assert.succeeded(nothing);
                Assert.equal(nothing.bytes.byteLength, 0);
            },
        );

        Test.case('fails NoReader to write where nothing reads, unless evenWithoutReader', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'inbox.pipe');
            Assert.succeeded(File.createNamedPipe(path));

            Assert.equal(File.openPipeForWriting(path), {
                outcome: 'Failure',
                failure: 'NoReader',
                message: `cannot write ${path}: no reader`,
                path,
                code: 'ENXIO',
            });
            const held = File.openPipeForWriting(path, { evenWithoutReader: true });
            Assert.succeeded(held);
            testContext.afterTest(function() {
                held.pipe.close();
            });
            Assert.has(held.pipe.write('typed ahead'), { outcome: 'Success', writtenBytes: 11 });
            const reading = File.openPipeForReading(path);
            Assert.succeeded(reading);
            testContext.afterTest(function() {
                reading.pipe.close();
            });
            const typed = reading.pipe.read();
            Assert.succeeded(typed);
            Assert.equal(new TextDecoder().decode(typed.bytes), 'typed ahead');
        });

        Test.case('fails NotNamedPipe for a file, and Missing for nothing, at the path', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const plain = NodePath.join(directory, 'plain.txt');
            writeText(plain, 'mail would vanish into this');

            Assert.equal(File.openPipeForWriting(plain), {
                outcome: 'Failure',
                failure: 'NotNamedPipe',
                message: `cannot write ${plain}: not a named pipe`,
                path: plain,
                code: undefined,
            });
            Assert.has(File.openPipeForReading(plain), { outcome: 'Failure', failure: 'NotNamedPipe' });
            Assert.has(File.openPipeForWriting(NodePath.join(directory, 'absent.pipe')), {
                outcome: 'Failure',
                failure: 'Missing',
            });
            Assert.equal(textAt(plain), 'mail would vanish into this');
        });

        Test.case('fails a write to a full pipe rather than waiting', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'stuck.pipe');
            Assert.succeeded(File.createNamedPipe(path));
            const reading = File.openPipeForReading(path);
            Assert.succeeded(reading);
            testContext.afterTest(function() {
                reading.pipe.close();
            });
            const writing = File.openPipeForWriting(path);
            Assert.succeeded(writing);
            testContext.afterTest(function() {
                writing.pipe.close();
            });
            const filler = new Uint8Array(4096).fill(46);

            let refused: ReturnType<typeof writing.pipe.write> | undefined;
            for(let written = 0; written < 4 * 1024 * 1024 && refused === undefined; written += filler.length) {
                const answer = writing.pipe.write(filler);
                if(answer.outcome === 'Failure') {
                    refused = answer;
                }
            }

            Assert.has(Assert.exists(refused, 'a pipe holds less than 4 MiB'), {
                outcome: 'Failure',
                failure: 'Other',
                code: 'EAGAIN',
            });
        });

        Test.case('throws a BugError for a write or a read after close', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'inbox.pipe');
            Assert.succeeded(File.createNamedPipe(path));
            const reading = File.openPipeForReading(path);
            Assert.succeeded(reading);
            const writing = File.openPipeForWriting(path);
            Assert.succeeded(writing);

            writing.pipe.close();
            reading.pipe.close();
            writing.pipe.close();

            Assert.throws(
                function() {
                    return writing.pipe.write('late');
                },
                { name: 'BugError' },
            );
            Assert.throws(
                function() {
                    return reading.pipe.read();
                },
                { name: 'BugError' },
            );
        });
    });
});

Test.group('File, readers, background writes and descriptors', function() {
    Test.group('write exactPermissions', function() {
        Test.case("sets the permissions asked for past the process's umask", function(testContext) {
            const directory = testContext.temporaryDirectory();
            const exact = NodePath.join(directory, 'Exact.txt');
            const masked = NodePath.join(directory, 'Masked.txt');
            const umask = process.umask(0o077);
            testContext.afterTest(function() {
                process.umask(umask);
            });

            Assert.succeeded(
                File.write(exact, 'text', { onlyIfMissing: true, permissions: 0o644, exactPermissions: true }),
            );
            Assert.succeeded(File.write(masked, 'text', { onlyIfMissing: true, permissions: 0o644 }));

            Assert.has(File.status(exact), { outcome: 'Success', permissions: 0o644 });
            Assert.has(File.status(masked), { outcome: 'Success', permissions: 0o600 });
            Assert.equal(textAt(exact), 'text');
        });

        Test.case('sets them exactly on a file it replaces in place, too', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Replaced.txt');
            writeText(path, 'old');
            Assert.succeeded(File.setPermissions(path, 0o600));

            Assert.succeeded(File.write(path, 'new', { permissions: 0o444, exactPermissions: true }));

            Assert.has(File.status(path), { outcome: 'Success', permissions: 0o444 });
            Assert.equal(textAt(path), 'new');
        });
    });

    Test.group('openReader', function() {
        Test.case('reads ranges at chosen places through one open file, and its size', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Pack.bin');
            writeText(path, '0123456789');
            const opened = File.openReader(path);
            Assert.succeeded(opened);
            testContext.afterTest(function() {
                opened.reader.close();
            });

            const middle = opened.reader.readRange({ fromByte: 3, length: 4 });
            const tail = opened.reader.readRange({ fromByte: 8, length: 10 });
            const past = opened.reader.readRange({ fromByte: 20, length: 2 });

            Assert.succeeded(middle);
            Assert.equal(new TextDecoder().decode(middle.bytes), '3456');
            Assert.succeeded(tail);
            Assert.equal(new TextDecoder().decode(tail.bytes), '89');
            Assert.succeeded(past);
            Assert.equal(past.bytes.byteLength, 0);
            Assert.equal(opened.reader.sizeInBytes(), { outcome: 'Success', sizeInBytes: 10 });
        });

        Test.case('reads the file it opened, even after the path names another', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const path = NodePath.join(directory, 'Pack.bin');
            writeText(path, 'opened');
            const opened = File.openReader(path);
            Assert.succeeded(opened);
            testContext.afterTest(function() {
                opened.reader.close();
            });

            Assert.succeeded(File.remove(path));
            writeText(path, 'a newer, longer file');

            const read = opened.reader.readRange({ fromByte: 0, length: 100 });
            Assert.succeeded(read);
            Assert.equal(new TextDecoder().decode(read.bytes), 'opened');
            Assert.equal(opened.reader.sizeInBytes(), { outcome: 'Success', sizeInBytes: 6 });
        });

        Test.case('throws a RangeError for a bad range, and a BugError after close', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Pack.bin');
            writeText(path, '0123456789');
            const opened = File.openReader(path);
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

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent.bin');

            Assert.failed(File.openReader(path), { message: `cannot read ${path}: no such file` });
        });
    });

    Test.group('writeInBackground', function() {
        Test.case('writes while the process goes on, replacing what the file held', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Download.mp4');
            writeText(path, 'an older and longer file');

            Assert.equal(await File.writeInBackground(path, new TextEncoder().encode('frames')), {
                outcome: 'Success',
            });

            Assert.equal(textAt(path), 'frames');
        });

        Test.case('adds with append, and fails AlreadyExists with onlyIfMissing', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Log.txt');
            writeText(path, 'one\n');

            Assert.succeeded(await File.writeInBackground(path, 'two\n', { append: true }));
            Assert.equal(await File.writeInBackground(path, 'three\n', { onlyIfMissing: true }), {
                outcome: 'Failure',
                failure: 'AlreadyExists',
                message: `cannot write ${path}: already exists`,
                path,
                code: 'EEXIST',
            });

            Assert.equal(textAt(path), 'one\ntwo\n');
        });

        Test.case('gives a file it creates the permissions asked for', async function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Secret.txt');

            Assert.succeeded(await File.writeInBackground(path, 'text', { permissions: 0o600 }));

            Assert.has(File.status(path), { outcome: 'Success', permissions: 0o600 });
        });
    });

    Test.group('descriptors', function() {
        Test.case("answers an open descriptor's status, its identity the file's own", function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Held.txt');
            Assert.succeeded(File.write(path, 'five!', { permissions: 0o640 }));
            const descriptor = NodeFileSystem.openSync(path, 'r');
            testContext.afterTest(function() {
                NodeFileSystem.closeSync(descriptor);
            });
            const pathStatus = File.status(path);
            Assert.succeeded(pathStatus);

            const status = File.statusOfDescriptor(descriptor);

            Assert.succeeded(status);
            Assert.equal(status.type, 'File');
            Assert.equal(status.sizeInBytes, 5);
            Assert.equal(status.permissions, 0o640);
            Assert.equal(status.identity, succeededIdentity(path));
            // The descriptor's times come from nanoseconds, the path's from Node's milliseconds, which agree to a microsecond.
            Assert.between(
                status.modifiedAtInMilliseconds,
                pathStatus.modifiedAtInMilliseconds - 0.001,
                pathStatus.modifiedAtInMilliseconds + 0.001,
            );
        });

        Test.case('reads all a descriptor gives, and writes to one, counting the bytes', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const source = NodePath.join(directory, 'Input.txt');
            const target = NodePath.join(directory, 'Output.txt');
            writeText(source, 'handed in, grüße');
            const input = NodeFileSystem.openSync(source, 'r');
            const output = NodeFileSystem.openSync(target, 'w');
            testContext.afterTest(function() {
                NodeFileSystem.closeSync(input);
                NodeFileSystem.closeSync(output);
            });

            const read = File.readFromDescriptor(input);
            Assert.succeeded(read);
            Assert.equal(new TextDecoder().decode(read.bytes), 'handed in, grüße');
            Assert.equal(File.writeToDescriptor(output, 'grüße\n'), { outcome: 'Success', writtenBytes: 8 });

            Assert.equal(textAt(target), 'grüße\n');
        });

        Test.case('fails naming the descriptor for one this process does not hold open', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Closed.txt');
            writeText(path, 'text');
            const descriptor = NodeFileSystem.openSync(path, 'r');
            NodeFileSystem.closeSync(descriptor);

            Assert.equal(File.statusOfDescriptor(descriptor), {
                outcome: 'Failure',
                failure: 'Other',
                message: `cannot read the status of descriptor ${String(descriptor)}: failed (EBADF)`,
                path: `descriptor ${String(descriptor)}`,
                code: 'EBADF',
            });
            Assert.has(File.readFromDescriptor(descriptor), { outcome: 'Failure', code: 'EBADF' });
            Assert.has(File.writeToDescriptor(descriptor, 'late'), { outcome: 'Failure', code: 'EBADF' });
        });
    });
});
