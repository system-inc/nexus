// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { FileStream } from '@nexus/source/file-system/FileStream';
import { Path } from '@nexus/source/file-system/Path';
import { Test } from '@nexus/source/testing/Test';

Test.case(
    'two concurrent publishers keep one complete file and never overwrite the winner',
    async function(testContext) {
        const directory = Path.join(testContext.temporaryDirectory(), 'inbox');
        Assert.succeeded(await Directory.createAsynchronously(directory, { permissions: 0o700 }));
        const names = ['first', 'second'];
        const target = Path.join(directory, 'delivery');
        const results = await Promise.all(
            names.map(async function(name) {
                const temporary = Path.join(directory, name);
                Assert.succeeded(
                    await File.writeAsynchronously(temporary, name, {
                        onlyIfMissing: true,
                        exactPermissions: true,
                        permissions: 0o600,
                        durable: true,
                    }),
                );
                const linked = await File.createHardLinkAsynchronously(temporary, target);
                Assert.succeeded(await File.removeAsynchronously(temporary));
                return { name, linked };
            }),
        );
        const winners = results.filter((result) => result.linked.outcome === 'Success');
        Assert.count(winners, 1);
        Assert.true(
            results.some((result) => result.linked.outcome === 'Failure' && result.linked.failure === 'AlreadyExists'),
        );
        Assert.succeeded(await File.flushToDiskAsynchronously(directory));
        const read = await File.readTextAsynchronously(target);
        Assert.succeeded(read);
        Assert.equal(read.text, winners[0]?.name);
        Assert.has(File.status(target), { outcome: 'Success', permissions: 0o600, hardLinkCount: 1 });
        const final = Path.join(directory, 'final');
        Assert.succeeded(await File.moveAsynchronously(target, final));
        Assert.has(await File.readBytesAsynchronously(target), { outcome: 'Failure', failure: 'NotFound' });
        Assert.has(await File.removeAsynchronously(target), { outcome: 'Success', removed: false });
        const listed = await Directory.listAsynchronously(directory);
        Assert.succeeded(listed);
        Assert.equal(listed.entries, [{ name: 'final', type: 'File' }]);
    },
);

Test.case('a streamed write stays on the file it opened through its flush and close', async function(testContext) {
    const root = testContext.temporaryDirectory();
    const path = Path.join(root, 'upload');
    const retained = Path.join(root, 'retained');
    const opened = await FileStream.openWriterAsynchronously(path, { onlyIfMissing: true });
    Assert.succeeded(opened);
    try {
        Assert.has(await FileStream.openWriterAsynchronously(path, { onlyIfMissing: true }), {
            outcome: 'Failure',
            failure: 'AlreadyExists',
        });
        Assert.succeeded(await File.moveAsynchronously(path, retained));
        Assert.succeeded(await File.writeAsynchronously(path, 'replacement'));
        Assert.has(await opened.writer.write(utf8ToBytes('abc')), { outcome: 'Success', bytesWritten: 3 });
        Assert.has(await opened.writer.write(utf8ToBytes('def')), { outcome: 'Success', bytesWritten: 3 });
        Assert.has(await opened.writer.sizeInBytes(), { outcome: 'Success', sizeInBytes: 6 });
        Assert.succeeded(await opened.writer.flushToDisk());
    }
    finally {
        Assert.succeeded(await opened.writer.close());
    }
    Assert.succeeded(await opened.writer.close());
    await Assert.rejects(opened.writer.write(new Uint8Array(1)), { message: /after closing/ });
    Assert.has(await File.readTextAsynchronously(retained), { outcome: 'Success', text: 'abcdef' });
    Assert.has(await File.readTextAsynchronously(path), { outcome: 'Success', text: 'replacement' });
});

Test.case('an asynchronous reader keeps the original file when the path is replaced', async function(testContext) {
    const directory = testContext.temporaryDirectory();
    const path = Path.join(directory, 'moving');
    Assert.succeeded(await File.writeAsynchronously(path, 'initial'));
    const opened = await FileStream.openReaderAsynchronously(path);
    Assert.succeeded(opened);
    try {
        Assert.succeeded(await File.moveAsynchronously(path, Path.join(directory, 'moved')));
        Assert.succeeded(await File.writeAsynchronously(path, 'replacement'));
        Assert.has(await opened.reader.readText(), { outcome: 'Success', text: 'initial' });
        const held = await opened.reader.status();
        Assert.succeeded(held);
        const replacement = await File.statusAsynchronously(path);
        Assert.succeeded(replacement);
        Assert.notSame(held.identity.inode, replacement.identity.inode);
    }
    finally {
        Assert.succeeded(await opened.reader.close());
    }
});

Test.case(
    'creating a single directory leaves a missing parent absent and preserves occupied paths',
    function(testContext) {
        const root = testContext.temporaryDirectory();
        const missing = Path.join(root, 'absent', 'leaf');
        Assert.has(Directory.create(missing, { createParents: false, onlyIfMissing: true }), {
            outcome: 'Failure',
            failure: 'NotFound',
        });
        Assert.false(File.exists(Path.join(root, 'absent')));
        const occupied = Path.join(root, 'occupied');
        Assert.succeeded(Directory.create(occupied, { createParents: false, onlyIfMissing: true }));
        Assert.has(Directory.create(occupied, { createParents: false, onlyIfMissing: true }), {
            outcome: 'Failure',
            failure: 'AlreadyExists',
        });
        Assert.has(Directory.create(occupied, { createParents: false }), { outcome: 'Success', created: false });
    },
);
