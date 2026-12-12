// Dependencies - Nexus
import { FileHash, fileHashOver } from '@nexus/source/encoding/hashing/FileHash';
import { Hash } from '@nexus/source/encoding/hashing/Hash';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import type { FileSystemFailureInterface } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import { Test } from '@nexus/source/testing/Test';

Test.case('a file is hashed a piece at a time, as its bytes would be whole', async function(testContext) {
    const directory = testContext.temporaryDirectory();
    // Past several of the 64 KiB pieces a read takes, with a last piece that isn't whole.
    const content = new Uint8Array(200_003);
    testContext.random.fillBytes(content);
    const path = Path.join(directory, 'content.bin');
    Assert.succeeded(File.write(path, content));

    const whole = await FileHash.hash(path);
    Assert.succeeded(whole);
    Assert.equal(whole.hash, Hash.digest(content));

    const shaped = await FileHash.hash(path, { algorithm: 'Md5', encoding: 'Base64', lengthInCharacters: 10 });
    Assert.succeeded(shaped);
    Assert.equal(shaped.hash, Hash.digest(content, { algorithm: 'Md5', encoding: 'Base64', lengthInCharacters: 10 }));

    const emptyPath = Path.join(directory, 'empty');
    Assert.succeeded(File.write(emptyPath, ''));
    const empty = await FileHash.hash(emptyPath);
    Assert.succeeded(empty);
    Assert.equal(empty.hash, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

Test.case("a file that can't be read answers the file system's failure", async function(testContext) {
    const directory = testContext.temporaryDirectory();
    const missing = await FileHash.hash(Path.join(directory, 'absent'));
    Assert.failed(missing, { message: /no such file/ });
    Assert.equal(missing.failure, 'NotFound');

    const isDirectory = await FileHash.hash(directory);
    Assert.failed(isDirectory);
    Assert.equal(isDirectory.failure, 'IsDirectory');
});

Test.case('a file hash refuses a length it cannot give before it reads anything', async function(testContext) {
    // The path is missing, so a refusal that waited for the read would answer NotFound instead of throwing.
    const missingPath = Path.join(testContext.temporaryDirectory(), 'absent');
    await Assert.rejects(FileHash.hash(missingPath, { lengthInCharacters: 65 }), { name: 'RangeError' });
});

Test.case('returns the reader failure when the next piece cannot be read', async function() {
    const failure: FileSystemFailureInterface = {
        outcome: 'Failure',
        failure: 'Other',
        message: 'the second read failed',
        code: 'EIO',
        path: 'input.bin',
    };
    const reads: string[] = [];
    const files = fileHashOver({
        readInPieces: async function(path, eachPiece) {
            reads.push(path);
            await eachPiece(Uint8Array.of(0, 255));
            return failure;
        },
    });
    await Assert.rejects(files.hash('invalid.bin', { lengthInCharacters: 65 }), { name: 'RangeError' });
    Assert.same(await files.hash('input.bin'), failure);
    Assert.equal(reads, ['input.bin']);
});
