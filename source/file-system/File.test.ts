/*
 * Checks every File function and option against a real temporary directory, each failure kind produced by this
 * machine's own system, since the property under test is what the system answers and how the module names it.
 */

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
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

        Test.case('fails Other for a path holding a NUL', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'a\0b');

            Assert.has(File.readText(path), {
                outcome: 'Failure',
                failure: 'Other',
                code: 'ERR_INVALID_ARG_VALUE',
            });
        });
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
                    File.readByteRange(path, { fromByte: -1, length: 1 });
                },
                { name: 'RangeError' },
            );
            Assert.throws(
                function() {
                    File.readByteRange(path, { fromByte: 0, length: 1.5 });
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
