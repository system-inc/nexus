// Native descriptors and child-process inheritance, including close and failure paths.

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import { runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import { fileSystemMemoryAdapter } from '@nexus/source/file-system/FileSystemMemoryAdapter';
import { Path } from '@nexus/source/file-system/Path';
import { succeededIdentity, textAt, writeText } from '@nexus/source/file-system/tests/FileFixtures';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Test } from '@nexus/source/testing/Test';

// Runs a child Node that writes text to its standard output, the descriptor it is handed, and waits for it to end.
function runChildWriting(descriptor: number, text: string): void {
    const child = NodeChildProcess.spawnSync(
        Process.runtimePath(),
        ['--eval', `process.stdout.write(${encodeJson(text)})`],
        { stdio: ['ignore', descriptor, 'ignore'] },
    );
    Assert.equal(child.status, 0);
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

Test.group('openForChild', function() {
    Test.case("hands the child the file's descriptor and closes this process's copy after", function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Child.log');
        writeText(path, 'an earlier run\n');
        let handed: number | undefined;

        const started = FileDescriptor.openForChild(path, function(descriptor) {
            handed = descriptor;
            runChildWriting(descriptor, 'from the child\n');
            return 'spawned';
        });

        Assert.equal(started, { outcome: 'Success', started: 'spawned' });
        Assert.equal(textAt(path), 'from the child\n');
        Assert.false(isOpen(Assert.exists(handed)));
    });

    Test.case('adds the child output to the end of the file with append', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Child.log');
        writeText(path, 'an earlier run\n');

        Assert.succeeded(
            FileDescriptor.openForChild(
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
        const path = Path.join(testContext.temporaryDirectory(), 'Child.log');
        let handed: number | undefined;

        Assert.throws(
            function() {
                return FileDescriptor.openForChild(path, function(descriptor) {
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
            const taken = Path.join(directory, 'Taken.patch');
            writeText(taken, 'here first');
            const start = testContext.fake(function(descriptor: number): number {
                return descriptor;
            });

            Assert.equal(FileDescriptor.openForChild(taken, start, { onlyIfMissing: true }), {
                outcome: 'Failure',
                failure: 'AlreadyExists',
                message: `cannot write ${taken}: already exists`,
                path: taken,
                code: 'EEXIST',
            });
            Assert.failed(FileDescriptor.openForChild(Path.join(directory, 'Absent', 'Child.log'), start), {
                message: `cannot write ${Path.join(directory, 'Absent', 'Child.log')}: no such file`,
            });
            Assert.empty(start.calls);
            Assert.equal(textAt(taken), 'here first');
        },
    );
});

Test.group('descriptors', function() {
    Test.case("answers an open descriptor's status, its identity the file's own", function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Held.txt');
        Assert.succeeded(File.write(path, 'five!', { permissions: 0o640 }));
        const descriptor = NodeFileSystem.openSync(path, 'r');
        testContext.afterTest(function() {
            NodeFileSystem.closeSync(descriptor);
        });
        const pathStatus = File.status(path);
        Assert.succeeded(pathStatus);

        const status = FileDescriptor.status(descriptor);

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
        const source = Path.join(directory, 'Input.txt');
        const target = Path.join(directory, 'Output.txt');
        writeText(source, 'handed in, grüße');
        const input = NodeFileSystem.openSync(source, 'r');
        const output = NodeFileSystem.openSync(target, 'w');
        testContext.afterTest(function() {
            NodeFileSystem.closeSync(input);
            NodeFileSystem.closeSync(output);
        });

        const read = FileDescriptor.readBytes(input);
        Assert.succeeded(read);
        Assert.equal(bytesToUtf8(read.bytes), 'handed in, grüße');
        Assert.equal(FileDescriptor.write(output, 'grüße\n'), { outcome: 'Success', writtenBytes: 8 });

        Assert.equal(textAt(target), 'grüße\n');
    });

    Test.case('fails naming the descriptor for one this process does not hold open', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Closed.txt');
        writeText(path, 'text');
        const descriptor = NodeFileSystem.openSync(path, 'r');
        NodeFileSystem.closeSync(descriptor);

        Assert.equal(FileDescriptor.status(descriptor), {
            outcome: 'Failure',
            failure: 'Other',
            message: `cannot read the status of descriptor ${String(descriptor)}: failed (EBADF)`,
            path: `descriptor ${String(descriptor)}`,
            code: 'EBADF',
        });
        Assert.has(FileDescriptor.readBytes(descriptor), { outcome: 'Failure', code: 'EBADF' });
        Assert.has(FileDescriptor.write(descriptor, 'late'), { outcome: 'Failure', code: 'EBADF' });
        Assert.false(FileDescriptor.isTerminal(descriptor));
    });

    Test.case("answers that a file's descriptor is no terminal, nor any in memory", function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Plain.txt');
        writeText(path, 'text');
        const descriptor = NodeFileSystem.openSync(path, 'r');
        testContext.afterTest(function() {
            NodeFileSystem.closeSync(descriptor);
        });

        Assert.false(FileDescriptor.isTerminal(descriptor));
        Assert.false(
            runWithFileSystem(fileSystemMemoryAdapter(), function() {
                return FileDescriptor.isTerminal(0);
            }),
        );
    });
});

Test.group('FileDescriptor', function() {
    Test.case(
        'reads from the same open file after its path moves and changes permissions on that file',
        function(testContext) {
            const directory = testContext.temporaryDirectory();
            const path = Path.join(directory, 'original');
            const moved = Path.join(directory, 'moved');
            requireSuccessOutcome(File.write(path, 'abcd'));
            const { descriptor } = requireSuccessOutcome(FileDescriptor.open(path, { access: 'Read' }));
            try {
                requireSuccessOutcome(File.move(path, moved));
                requireSuccessOutcome(File.write(path, 'replacement'));
                const bytes = new Uint8Array(3);
                Assert.same(requireSuccessOutcome(FileDescriptor.readInto(descriptor, bytes)).bytesRead, 3);
                Assert.equal([...bytes], [97, 98, 99]);
                Assert.same(requireSuccessOutcome(FileDescriptor.readInto(descriptor, bytes)).bytesRead, 1);
                Assert.same(bytes[0], 100);
                requireSuccessOutcome(FileDescriptor.setPermissions(descriptor, 0o600));
                Assert.same(requireSuccessOutcome(File.status(moved)).permissions, 0o600);
            }
            finally {
                requireSuccessOutcome(FileDescriptor.close(descriptor));
            }
        },
    );

    Test.case('refuses exclusive creation over a file and refuses opening through a link', function(testContext) {
        const directory = testContext.temporaryDirectory();
        const path = Path.join(directory, 'file');
        const link = Path.join(directory, 'link');
        const { descriptor } = requireSuccessOutcome(
            FileDescriptor.open(path, { access: 'CreateExclusive', permissions: 0o600 }),
        );
        requireSuccessOutcome(FileDescriptor.close(descriptor));
        Assert.same(FileDescriptor.open(path, { access: 'CreateExclusive' }).outcome, 'Failure');
        requireSuccessOutcome(File.createSymbolicLink(path, link));
        Assert.same(FileDescriptor.open(link, { access: 'Read', followSymbolicLinks: false }).outcome, 'Failure');
        Assert.same(FileDescriptor.open(path, { access: 'Read', directoryOnly: true }).outcome, 'Failure');
    });
});
