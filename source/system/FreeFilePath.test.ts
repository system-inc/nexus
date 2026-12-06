// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import {
    copyFileToFreePath,
    copyFileToFreePathSync,
    writeFileAtFreePath,
    writeFileAtFreePathSync,
} from '@nexus/source/system/FreeFilePath';
import { Test } from '@nexus/source/testing/Test';

/*
 * These run against a real temporary directory, because the property under test is the
 * filesystem's own refusal of a name that exists, which a mocked filesystem would only restate.
 */
// Names each candidate file in directory by its index, as the functions under test probe for a free one.
function indexedPathIn(directory: string): (index: number) => string {
    return function(index) {
        return NodePath.join(directory, `${index}.txt`);
    };
}

Test.group('FreeFilePath', function() {
    Test.group('writeFileAtFreePath', function() {
        Test.case('gives every one of many concurrent saves its own file', async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const indexedPath = indexedPathIn(directory);

            // Probing for a free name and writing it after hands several of these the same name, and
            // the later writes replace the earlier ones. Claiming the name in the write cannot.
            const contents = Array.from({ length: 20 }, (element, index) => `save ${index}`);

            const paths = await Promise.all(contents.map((content) => writeFileAtFreePath(indexedPath, 0, content)));

            Assert.count(new Set(paths), contents.length);
            const written = paths.map((path) => NodeFileSystem.readFileSync(path, 'utf8')).sort();
            Assert.equal(written, [...contents].sort());
        });

        Test.case('skips a taken name and leaves its file untouched', async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const indexedPath = indexedPathIn(directory);

            NodeFileSystem.writeFileSync(indexedPath(0), 'already here');

            const path = await writeFileAtFreePath(indexedPath, 0, 'new');

            Assert.equal(path, indexedPath(1));
            Assert.equal(NodeFileSystem.readFileSync(indexedPath(0), 'utf8'), 'already here');
        });

        Test.case('starts the scan at the first index', async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const indexedPath = indexedPathIn(directory);

            const path = await writeFileAtFreePath(indexedPath, 3, 'new');

            Assert.equal(path, indexedPath(3));
        });

        Test.case('throws an error that is not a taken name', async function(testContext) {
            const directory = testContext.temporaryDirectory();

            const missingDirectoryPath = (index: number) => NodePath.join(directory, 'missing', `${index}.txt`);

            const rejection = await Assert.rejects(writeFileAtFreePath(missingDirectoryPath, 0, 'new'));
            Assert.true(isErrorNumberException(rejection));
            Assert.equal(rejection.code, 'ENOENT');
        });
    });

    Test.group('writeFileAtFreePathSync', function() {
        Test.case('skips a taken name and leaves its file untouched', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const indexedPath = indexedPathIn(directory);

            NodeFileSystem.writeFileSync(indexedPath(1), 'already here');

            const path = writeFileAtFreePathSync(indexedPath, 1, 'new');

            Assert.equal(path, indexedPath(2));
            Assert.equal(NodeFileSystem.readFileSync(indexedPath(1), 'utf8'), 'already here');
        });
    });

    Test.group('copyFileToFreePath', function() {
        Test.case('skips a taken name and leaves its file untouched', async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const indexedPath = indexedPathIn(directory);

            const sourcePath = NodePath.join(directory, 'source.bin');
            NodeFileSystem.writeFileSync(sourcePath, 'copied');
            NodeFileSystem.writeFileSync(indexedPath(0), 'already here');

            const path = await copyFileToFreePath(indexedPath, 0, sourcePath);

            Assert.equal(path, indexedPath(1));
            Assert.equal(NodeFileSystem.readFileSync(path, 'utf8'), 'copied');
            Assert.equal(NodeFileSystem.readFileSync(indexedPath(0), 'utf8'), 'already here');
        });
    });

    Test.group('copyFileToFreePathSync', function() {
        Test.case('skips a taken name and leaves its file untouched', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const indexedPath = indexedPathIn(directory);

            const sourcePath = NodePath.join(directory, 'source.bin');
            NodeFileSystem.writeFileSync(sourcePath, 'copied');
            NodeFileSystem.writeFileSync(indexedPath(0), 'already here');

            const path = copyFileToFreePathSync(indexedPath, 0, sourcePath);

            Assert.equal(path, indexedPath(1));
            Assert.equal(NodeFileSystem.readFileSync(path, 'utf8'), 'copied');
            Assert.equal(NodeFileSystem.readFileSync(indexedPath(0), 'utf8'), 'already here');
        });
    });
});
