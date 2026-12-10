// Path operations on real files, including failed and durable writes.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodeNet from 'node:net';

// Dependencies - Nexus
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import { FileStream } from '@nexus/source/file-system/FileStream';
import { Path } from '@nexus/source/file-system/Path';
import { succeededIdentity, systemError, textAt, writeText } from '@nexus/source/file-system/tests/FileFixtures';
import { standInBuiltinExport } from '@nexus/source/testing/ModuleHooks';
import { Test, type TestContext } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';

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
            const path = Path.join(testContext.temporaryDirectory(), 'Sample.txt');
            writeText(path, 'grüße\n');

            Assert.equal(File.readText(path), { outcome: 'Success', text: 'grüße\n' });
        });

        Test.case('fails NotFound in Adamic words for a path with nothing at it', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent.txt');

            Assert.equal(File.readText(path), {
                outcome: 'Failure',
                failure: 'NotFound',
                message: `cannot read ${path}: no such file`,
                path,
                code: 'ENOENT',
            });
        });

        Test.case('fails NotFound for a path that runs through a file', function(testContext) {
            const file = Path.join(testContext.temporaryDirectory(), 'Plain.txt');
            writeText(file, 'text');
            const path = Path.join(file, 'Inside.txt');

            Assert.has(File.readText(path), { outcome: 'Failure', failure: 'NotFound', code: 'ENOTDIR' });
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

        Test.case('fails AccessDenied for a file the process may not read', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Closed.txt');
            writeText(path, 'secret');
            Assert.succeeded(File.setPermissions(path, 0o000));

            Assert.equal(File.readText(path), {
                outcome: 'Failure',
                failure: 'AccessDenied',
                message: `cannot read ${path}: permission denied`,
                path,
                code: 'EACCES',
            });
        });

        Test.case('fails LinkLoop for a symbolic link that points at itself', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Loop');
            Assert.succeeded(File.createSymbolicLink(path, path));

            Assert.equal(File.readText(path), {
                outcome: 'Failure',
                failure: 'LinkLoop',
                message: `cannot read ${path}: its symbolic links go around in a loop`,
                path,
                code: 'ELOOP',
            });
        });

        Test.case(
            'throws on the TypeError node:fs gives a path holding a NUL, a wrong argument and so a bug',
            function(testContext) {
                const path = Path.join(testContext.temporaryDirectory(), 'a\0b');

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
            const path = Path.join(testContext.temporaryDirectory(), 'Sample.bin');
            Assert.succeeded(File.write(path, new Uint8Array([0, 1, 254, 255])));

            const read = File.readBytes(path);

            Assert.succeeded(read);
            Assert.equal([...read.bytes], [0, 1, 254, 255]);
        });

        Test.case('fails NotFound for a path with nothing at it', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent.bin');

            Assert.failed(File.readBytes(path), { message: `cannot read ${path}: no such file` });
        });
    });

    Test.group('write', function() {
        Test.case('writes text and replaces what the file held', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Sample.txt');

            Assert.succeeded(File.write(path, 'first, and longer'));
            Assert.equal(File.write(path, 'second'), { outcome: 'Success' });

            Assert.equal(textAt(path), 'second');
        });

        Test.case('fails NotFound when the directory above the file is not there', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent', 'Sample.txt');

            Assert.equal(File.write(path, 'text'), {
                outcome: 'Failure',
                failure: 'NotFound',
                message: `cannot write ${path}: no such file`,
                path,
                code: 'ENOENT',
            });
        });

        Test.case('creates the missing directories above the file with createDirectories', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'One', 'Two', 'Sample.txt');

            Assert.succeeded(File.write(path, 'text', { createDirectories: true }));

            Assert.equal(textAt(path), 'text');
        });

        Test.case(
            'fails NotDirectory with createDirectories when a file stands where a directory would',
            function(testContext) {
                const file = Path.join(testContext.temporaryDirectory(), 'Plain.txt');
                writeText(file, 'text');
                const path = Path.join(file, 'Sample.txt');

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
            const path = Path.join(testContext.temporaryDirectory(), 'Secret.txt');

            Assert.succeeded(File.write(path, 'text', { permissions: 0o600 }));

            Assert.has(File.status(path), { outcome: 'Success', permissions: 0o600 });
        });

        Test.case('writes with onlyIfMissing when nothing is at the path', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Lock');

            Assert.succeeded(File.write(path, 'mine', { onlyIfMissing: true }));

            Assert.equal(textAt(path), 'mine');
        });

        Test.case('fails AlreadyExists with onlyIfMissing and leaves the file as it was', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Lock');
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
            const path = Path.join(directory, 'Sample.json');
            writeText(path, 'old');

            Assert.succeeded(File.write(path, 'new', { atomic: true, permissions: 0o600 }));

            Assert.equal(textAt(path), 'new');
            Assert.has(File.status(path), { outcome: 'Success', permissions: 0o600 });
            Assert.equal(namesIn(directory), ['Sample.json']);
        });

        Test.case('removes its writing file when an atomic write fails', function(testContext) {
            const directory = testContext.temporaryDirectory();
            // A file can't be renamed over a directory, so the rename fails after the writing file is written.
            const path = Path.join(directory, 'Taken');
            Assert.succeeded(Directory.create(path));

            Assert.has(File.write(path, 'text', { atomic: true }), { outcome: 'Failure', path });

            Assert.equal(namesIn(directory), ['Taken']);
        });

        Test.case(
            'fails AlreadyExists atomically with onlyIfMissing and leaves the file as it was',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const path = Path.join(directory, 'Lock');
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
            const path = Path.join(directory, 'Lock');

            Assert.succeeded(File.write(path, 'mine', { atomic: true, onlyIfMissing: true }));

            Assert.equal(textAt(path), 'mine');
            Assert.equal(namesIn(directory), ['Lock']);
        });
    });

    Test.group('append', function() {
        Test.case('adds to the end of a file and creates one that is not there', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Log.txt');

            Assert.succeeded(File.append(path, 'one\n'));
            Assert.succeeded(File.append(path, utf8ToBytes('two\n')));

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
            const path = Path.join(directory, 'Sample.txt');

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
            const path = Path.join(testContext.temporaryDirectory(), 'Sample.txt');
            Assert.succeeded(File.write(path, 'five!', { permissions: 0o640 }));
            const before = Clock.nowInMilliseconds();

            const status = File.status(path);

            Assert.succeeded(status);
            Assert.equal(status.type, 'File');
            Assert.equal(status.sizeInBytes, 5);
            Assert.equal(status.permissions, 0o640);
            // The file was written a moment ago, and a file system's clock may round to the second.
            Assert.between(status.modifiedAtInMilliseconds, before - 2000, before + 2000);
        });

        Test.case(
            'an open reader keeps the ownership, link count and contents of the file it opened',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const path = Path.join(directory, 'current');
                const link = Path.join(directory, 'retained');
                const replacement = Path.join(directory, 'replacement');
                Assert.succeeded(File.write(path, 'old'));
                Assert.succeeded(File.createHardLink(path, link));
                const original = File.status(path);
                Assert.succeeded(original);
                Assert.equal(original.hardLinkCount, 2);
                const nativeStatus = NodeFileSystem.statSync(path);
                Assert.equal(original.ownerUserId, nativeStatus.uid);
                Assert.equal(original.ownerGroupId, nativeStatus.gid);
                const opened = FileStream.openReader(path, { followSymbolicLinks: false, withoutBlocking: true });
                Assert.succeeded(opened);
                try {
                    Assert.succeeded(File.write(replacement, 'new'));
                    Assert.succeeded(File.move(replacement, path));
                    Assert.succeeded(File.createHardLink(link, Path.join(directory, 'another-link')));
                    const held = opened.reader.status();
                    Assert.succeeded(held);
                    Assert.equal(held.ownerUserId, original.ownerUserId);
                    Assert.equal(held.ownerGroupId, original.ownerGroupId);
                    Assert.equal(held.hardLinkCount, 2);
                    const retained = File.identity(link);
                    Assert.succeeded(retained);
                    Assert.equal(held.identity, retained.identity);
                    Assert.has(File.status(path), { outcome: 'Success', hardLinkCount: 1 });
                    const read = opened.reader.readRange({ fromByte: 0, length: 3 });
                    Assert.succeeded(read);
                    Assert.equal([...read.bytes], [111, 108, 100]);
                }
                finally {
                    opened.reader.close();
                }
            },
        );

        Test.case('describes a directory', function(testContext) {
            Assert.has(File.status(testContext.temporaryDirectory()), { outcome: 'Success', type: 'Directory' });
        });

        Test.case('follows a symbolic link unless followSymbolicLinks is false', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const target = Path.join(directory, 'Target.txt');
            const link = Path.join(directory, 'Link');
            writeText(target, 'text');
            Assert.succeeded(File.createSymbolicLink(target, link));

            Assert.has(File.status(link), { outcome: 'Success', type: 'File' });
            Assert.has(File.status(link, { followSymbolicLinks: false }), { outcome: 'Success', type: 'SymbolicLink' });
        });

        Test.case('fails NotFound for a path with nothing at it', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.status(path), { message: `cannot read the status of ${path}: no such file` });
        });
    });

    Test.group('realPath', function() {
        Test.case('follows symbolic links to the real path', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const target = Path.join(directory, 'Target.txt');
            const link = Path.join(directory, 'Link');
            writeText(target, 'text');
            Assert.succeeded(File.createSymbolicLink(target, link));

            const real = File.realPath(link);

            Assert.succeeded(real);
            Assert.equal(real.realPath, NodeFileSystem.realpathSync(target));
        });

        Test.case('fails NotFound for a path with nothing at it', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.realPath(path), { message: `cannot resolve ${path}: no such file` });
        });
    });

    Test.group('remove', function() {
        Test.case('removes a file', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Sample.txt');
            writeText(path, 'text');

            Assert.equal(File.remove(path), { outcome: 'Success', removed: true });

            Assert.true(File.missing(path));
        });

        Test.case('succeeds with removed false when nothing is at the path', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const file = Path.join(directory, 'Plain.txt');
            writeText(file, 'text');

            Assert.equal(File.remove(Path.join(directory, 'Absent')), { outcome: 'Success', removed: false });
            Assert.equal(File.remove(Path.join(file, 'Inside')), { outcome: 'Success', removed: false });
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
            const target = Path.join(directory, 'Target.txt');
            const link = Path.join(directory, 'Link');
            writeText(target, 'text');
            Assert.succeeded(File.createSymbolicLink(target, link));

            Assert.equal(File.remove(link), { outcome: 'Success', removed: true });

            Assert.equal(namesIn(directory), ['Target.txt']);
        });
    });

    Test.group('move', function() {
        Test.case('moves a file and replaces one at the target', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = Path.join(directory, 'From.txt');
            const to = Path.join(directory, 'To.txt');
            writeText(from, 'moving');
            writeText(to, 'replaced');

            Assert.equal(File.move(from, to), { outcome: 'Success' });

            Assert.equal(namesIn(directory), ['To.txt']);
            Assert.equal(textAt(to), 'moving');
        });

        Test.case('fails NotFound naming both paths when nothing is at the source', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = Path.join(directory, 'Absent');
            const to = Path.join(directory, 'To');

            Assert.equal(File.move(from, to), {
                outcome: 'Failure',
                failure: 'NotFound',
                message: `cannot move ${from} to ${to}: no such file`,
                path: from,
                code: 'ENOENT',
            });
        });

        Test.case('fails NotEmpty moving a directory onto one that holds entries', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = Path.join(directory, 'From');
            const to = Path.join(directory, 'To');
            Assert.succeeded(Directory.create(from));
            Assert.succeeded(File.write(Path.join(to, 'Kept.txt'), 'text', { createDirectories: true }));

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
            const from = Path.join(directory, 'From.txt');
            const to = Path.join(directory, 'To.txt');
            writeText(from, 'copied');
            writeText(to, 'replaced');

            Assert.equal(File.copy(from, to), { outcome: 'Success' });

            Assert.equal(textAt(from), 'copied');
            Assert.equal(textAt(to), 'copied');
        });

        Test.case('fails AlreadyExists with onlyIfMissing and leaves the target as it was', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = Path.join(directory, 'From.txt');
            const to = Path.join(directory, 'To.txt');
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
            const from = Path.join(directory, 'From.txt');
            const to = Path.join(directory, 'To.txt');
            writeText(from, 'copied');

            Assert.succeeded(File.copy(from, to, { onlyIfMissing: true }));

            Assert.equal(textAt(to), 'copied');
        });

        Test.case('fails NotFound when nothing is at the source', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = Path.join(directory, 'Absent');

            Assert.has(File.copy(from, Path.join(directory, 'To')), { outcome: 'Failure', failure: 'NotFound' });
        });
    });

    Test.group('setPermissions', function() {
        Test.case('sets the permission bits', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Sample.txt');
            writeText(path, 'text');

            Assert.equal(File.setPermissions(path, 0o751), { outcome: 'Success' });

            Assert.has(File.status(path), { outcome: 'Success', permissions: 0o751 });
        });

        Test.case('fails NotFound for a path with nothing at it', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.setPermissions(path, 0o600), {
                message: `cannot set the permissions of ${path}: no such file`,
            });
        });
    });
});

Test.group('File, ranges and links', function() {
    Test.group('readByteRange', function() {
        Test.case('reads only the bytes of the range', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');

            const range = File.readByteRange(path, { fromByte: 3, length: 4 });
            Assert.succeeded(range);
            Assert.equal(bytesToUtf8(range.bytes), '3456');
        });

        Test.case('reads fewer bytes when the file ends first, and none past its end', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
            writeText(path, '0123456789');

            const tail = File.readByteRange(path, { fromByte: 8, length: 10 });
            Assert.succeeded(tail);
            Assert.equal(bytesToUtf8(tail.bytes), '89');
            const past = File.readByteRange(path, { fromByte: 20, length: 4 });
            Assert.succeeded(past);
            Assert.equal(past.bytes.byteLength, 0);
        });

        Test.case('fails NotFound for a path with nothing at it', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent.txt');

            Assert.failed(File.readByteRange(path, { fromByte: 0, length: 1 }), {
                message: `cannot read ${path}: no such file`,
            });
        });

        Test.case('throws a RangeError for a range that is not whole numbers no less than zero', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Digits.txt');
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
                const runnable = Path.join(directory, 'run.sh');
                const plain = Path.join(directory, 'plain.sh');
                Assert.succeeded(File.write(runnable, '#!/bin/sh\n', { permissions: 0o755 }));
                Assert.succeeded(File.write(plain, '#!/bin/sh\n', { permissions: 0o644 }));

                Assert.true(File.isExecutable(runnable));
                Assert.false(File.isExecutable(plain));
                Assert.false(File.isExecutable(Path.join(directory, 'absent.sh')));
            },
        );
    });

    Test.group('createSymbolicLink and readSymbolicLink', function() {
        Test.case('creates a link to a target written as given, and reads it back', function(testContext) {
            const directory = testContext.temporaryDirectory();
            writeText(Path.join(directory, 'Target.txt'), 'through the link');
            const link = Path.join(directory, 'Link.txt');

            Assert.succeeded(File.createSymbolicLink('Target.txt', link));
            Assert.equal(File.readSymbolicLink(link), { outcome: 'Success', target: 'Target.txt' });
            Assert.equal(textAt(link), 'through the link');
        });

        Test.case('fails AlreadyExists for a link where something already is', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const taken = Path.join(directory, 'Taken.txt');
            writeText(taken, 'here first');

            const result = File.createSymbolicLink('Target.txt', taken);
            Assert.failed(result, { message: `cannot link ${taken} to Target.txt: already exists` });
            Assert.equal(result.failure, 'AlreadyExists');
        });

        Test.case(
            'fails Other for a path that is not a link, and NotFound for one with nothing at it',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const plain = Path.join(directory, 'Plain.txt');
                writeText(plain, 'not a link');

                const notLink = File.readSymbolicLink(plain);
                Assert.failed(notLink);
                Assert.equal(notLink.failure, 'Other');
                Assert.equal(notLink.code, 'EINVAL');
                const absent = File.readSymbolicLink(Path.join(directory, 'Absent.txt'));
                Assert.failed(absent);
                Assert.equal(absent.failure, 'NotFound');
            },
        );
    });
});

/*
 * What one flush to disk was given: a file or a directory, by its inode, which a rename keeps, and for a directory the
 * names it held then, since a flush only keeps the names already there.
 */
type FlushType =
    | { readonly type: 'File'; readonly inode: number }
    | { readonly type: 'Directory'; readonly inode: number; readonly names: readonly string[] };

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
    const flushes: FlushType[] = [];
    const fsyncSync = standInBuiltinExport(
        testContext,
        NodeFileSystem,
        'fsyncSync',
        function(descriptor: number): void {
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
        },
    );
    return flushes;
}

Test.group('File, durable writes, links and times', function() {
    Test.group('write durable', function() {
        Test.case('flushes the file, then the directory that holds its name', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const path = Path.join(directory, 'Kept.json');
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
                const path = Path.join(directory, 'Kept.json');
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
                const path = Path.join(directory, 'Journal.json');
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

            Assert.succeeded(File.write(Path.join(directory, 'Plain.txt'), 'text'));
            Assert.succeeded(File.write(Path.join(directory, 'Atomic.txt'), 'text', { atomic: true }));

            Assert.empty(flushes);
        });

        Test.case('succeeds when the file system says it cannot flush a directory', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const path = Path.join(directory, 'Kept.json');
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
                const atomicPath = Path.join(directory, 'Atomic.json');
                const newPath = Path.join(directory, 'New.json');
                writeText(atomicPath, 'old');
                recordFlushes(testContext, directory, function(type) {
                    return type === 'File' ? 'EIO' : undefined;
                });

                Assert.equal(File.write(atomicPath, 'new', { atomic: true, durable: true }), {
                    outcome: 'Failure',
                    failure: 'DeviceFailed',
                    message: `cannot write ${atomicPath}: the disk failed to read or write`,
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
            const path = Path.join(directory, 'Database.db');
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
                const path = Path.join(directory, 'Database.db');
                writeText(path, 'pages');
                recordFlushes(testContext, directory, function() {
                    return 'EINVAL';
                });

                Assert.succeeded(File.flushToDisk(directory));
                Assert.failed(File.flushToDisk(path), { message: `cannot flush ${path}: failed (EINVAL)` });
            },
        );

        Test.case('fails NotFound for a path with nothing at it', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent');

            Assert.equal(File.flushToDisk(path), {
                outcome: 'Failure',
                failure: 'NotFound',
                message: `cannot flush ${path}: no such file`,
                path,
                code: 'ENOENT',
            });
        });
    });

    Test.group('setTimes', function() {
        Test.case('sets when the file was last read and last changed', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Sample.txt');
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
            const source = Path.join(directory, 'Source.jsonl');
            const copy = Path.join(directory, 'Source.jsonl.zst');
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

        Test.case('fails NotFound for a path with nothing at it', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent');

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
                const existing = Path.join(directory, 'Lock');
                const path = Path.join(directory, 'Lock.backup');
                writeText(existing, 'held');

                Assert.equal(File.createHardLink(existing, path), { outcome: 'Success' });
                Assert.succeeded(File.append(path, ' by me'));

                Assert.equal(textAt(existing), 'held by me');
                Assert.equal(inodeAt(path), inodeAt(existing));
            },
        );

        Test.case('fails AlreadyExists and replaces nothing when the name is taken', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const existing = Path.join(directory, 'Aside');
            const path = Path.join(directory, 'Lock');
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

        Test.case('fails NotFound when nothing is at the existing name', function(testContext) {
            const directory = testContext.temporaryDirectory();

            Assert.has(File.createHardLink(Path.join(directory, 'Absent'), Path.join(directory, 'Link')), {
                outcome: 'Failure',
                failure: 'NotFound',
            });
            Assert.equal(namesIn(directory), []);
        });
    });

    Test.group('realPath spelledAsOnDisk', function() {
        Test.case('answers each name as the disk holds it', function(testContext) {
            const directory = NodeFileSystem.realpathSync.native(testContext.temporaryDirectory());
            const path = Path.join(directory, 'MixedCase.txt');
            writeText(path, 'text');
            const respelled = Path.join(directory, 'mixedcase.TXT');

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

        Test.case('fails NotFound for a path with nothing at it', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent');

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

        Test.case('fails NotFound for a path with nothing at it', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.freeBytes(path), {
                message: `cannot read the free space of the volume holding ${path}: no such file`,
            });
        });
    });
});

Test.group('File, identity and asynchronous copies', function() {
    Test.group('identity', function() {
        Test.case(
            'answers one identity for two names of one file, and another for another file',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const original = Path.join(directory, 'Original.txt');
                const linked = Path.join(directory, 'Linked.txt');
                const other = Path.join(directory, 'Other.txt');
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
            const target = Path.join(directory, 'Target.txt');
            const link = Path.join(directory, 'Link');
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
            const path = Path.join(testContext.temporaryDirectory(), 'Held.txt');
            writeText(path, 'held');
            const descriptor = NodeFileSystem.openSync(path, 'r');
            testContext.afterTest(function() {
                NodeFileSystem.closeSync(descriptor);
            });

            Assert.equal(succeededIdentity(`/dev/fd/${String(descriptor)}`).inode, succeededIdentity(path).inode);
        });

        Test.case('fails NotFound for a path with nothing at it', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(File.identity(path), { message: `cannot read the status of ${path}: no such file` });
        });
    });

    Test.group('copyAsynchronously', function() {
        Test.case('copies a file while the process goes on', async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = Path.join(directory, 'From.bin');
            const to = Path.join(directory, 'To.bin');
            writeText(from, 'copied');

            const copying = File.copyAsynchronously(from, to);

            Assert.equal(await copying, { outcome: 'Success' });
            Assert.equal(textAt(to), 'copied');
        });

        Test.case('fails AlreadyExists with onlyIfMissing and NotFound for no source', async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const from = Path.join(directory, 'From.bin');
            const to = Path.join(directory, 'To.bin');
            writeText(from, 'copied');
            writeText(to, 'kept');

            Assert.has(await File.copyAsynchronously(from, to, { onlyIfMissing: true }), {
                outcome: 'Failure',
                failure: 'AlreadyExists',
                message: `cannot copy ${from} to ${to}: already exists`,
            });
            Assert.has(await File.copyAsynchronously(Path.join(directory, 'Absent'), to), {
                outcome: 'Failure',
                failure: 'NotFound',
            });
            Assert.equal(textAt(to), 'kept');
        });
    });
});

Test.group('File, writes and file kinds', function() {
    Test.group('write exactPermissions', function() {
        Test.case("sets the permissions asked for past the process's umask", function(testContext) {
            const directory = testContext.temporaryDirectory();
            const exact = Path.join(directory, 'Exact.txt');
            const masked = Path.join(directory, 'Masked.txt');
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
            const path = Path.join(testContext.temporaryDirectory(), 'Replaced.txt');
            writeText(path, 'old');
            Assert.succeeded(File.setPermissions(path, 0o600));

            Assert.succeeded(File.write(path, 'new', { permissions: 0o444, exactPermissions: true }));

            Assert.has(File.status(path), { outcome: 'Success', permissions: 0o444 });
            Assert.equal(textAt(path), 'new');
        });
    });

    Test.group('kinds', function() {
        Test.case('names a socket in a status and in a listing', async function(testContext) {
            const directory = testContext.temporaryDirectory();
            // A short name, since a socket's whole path must fit in about a hundred bytes.
            const path = Path.join(directory, 'a.sock');
            const server = NodeNet.createServer();
            await new Promise<void>(function(resolve) {
                server.listen(path, resolve);
            });
            testContext.afterTest(function() {
                return new Promise<void>(function(resolve) {
                    server.close(function() {
                        resolve();
                    });
                });
            });

            Assert.has(File.status(path), { outcome: 'Success', type: 'Socket' });
            Assert.equal(Directory.list(directory), {
                outcome: 'Success',
                entries: [{ name: 'a.sock', type: 'Socket' }],
            });
        });

        // A block device can't be made without privilege, so only a character device is held here.
        Test.case("names a character device through an open descriptor's status", function(testContext) {
            const descriptor = NodeFileSystem.openSync('/dev/null', 'r');
            testContext.afterTest(function() {
                NodeFileSystem.closeSync(descriptor);
            });

            Assert.has(FileDescriptor.status(descriptor), { outcome: 'Success', type: 'CharacterDevice' });
        });
    });

    Test.group('writeAsynchronously', function() {
        Test.case('writes while the process goes on, replacing what the file held', async function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Download.mp4');
            writeText(path, 'an older and longer file');

            Assert.equal(await File.writeAsynchronously(path, utf8ToBytes('frames')), {
                outcome: 'Success',
            });

            Assert.equal(textAt(path), 'frames');
        });

        Test.case('adds with append, and fails AlreadyExists with onlyIfMissing', async function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Log.txt');
            writeText(path, 'one\n');

            Assert.succeeded(await File.writeAsynchronously(path, 'two\n', { append: true }));
            Assert.equal(await File.writeAsynchronously(path, 'three\n', { onlyIfMissing: true }), {
                outcome: 'Failure',
                failure: 'AlreadyExists',
                message: `cannot write ${path}: already exists`,
                path,
                code: 'EEXIST',
            });

            Assert.equal(textAt(path), 'one\ntwo\n');
        });

        Test.case('gives a file it creates the permissions asked for', async function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Secret.txt');

            Assert.succeeded(await File.writeAsynchronously(path, 'text', { permissions: 0o600 }));

            Assert.has(File.status(path), { outcome: 'Success', permissions: 0o600 });
        });
    });
});
