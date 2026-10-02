// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import {
    copyFileToFreePath,
    copyFileToFreePathSync,
    writeFileAtFreePath,
    writeFileAtFreePathSync,
} from '@nexus/source/system/FreeFilePath';

/*
 * These run against a real temporary directory, because the property under test is the
 * filesystem's own refusal of a name that exists, which a mocked filesystem would only restate.
 */
describe('FreeFilePath', function() {
    let directory: string;

    function indexedPath(index: number): string {
        return NodePath.join(directory, `${index}.txt`);
    }

    beforeEach(function() {
        directory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'free-file-path-'));
    });

    afterEach(function() {
        NodeFileSystem.rmSync(directory, { recursive: true, force: true });
    });

    describe('writeFileAtFreePath', function() {
        test('should give every one of many concurrent saves its own file', async function() {
            // Probing for a free name and writing it after hands several of these the same name, and
            // the later writes replace the earlier ones. Claiming the name in the write cannot.
            const contents = Array.from({ length: 20 }, (_element, index) => `save ${index}`);

            const paths = await Promise.all(contents.map((content) => writeFileAtFreePath(indexedPath, 0, content)));

            expect(new Set(paths).size).toBe(contents.length);
            const written = paths.map((path) => NodeFileSystem.readFileSync(path, 'utf8')).sort();
            expect(written).toEqual([...contents].sort());
        });

        test('should skip a taken name and leave its file untouched', async function() {
            NodeFileSystem.writeFileSync(indexedPath(0), 'already here');

            const path = await writeFileAtFreePath(indexedPath, 0, 'new');

            expect(path).toBe(indexedPath(1));
            expect(NodeFileSystem.readFileSync(indexedPath(0), 'utf8')).toBe('already here');
        });

        test('should start the scan at the first index', async function() {
            const path = await writeFileAtFreePath(indexedPath, 3, 'new');

            expect(path).toBe(indexedPath(3));
        });

        test('should throw an error that is not a taken name', async function() {
            const missingDirectoryPath = (index: number) => NodePath.join(directory, 'missing', `${index}.txt`);

            await expect(writeFileAtFreePath(missingDirectoryPath, 0, 'new')).rejects.toMatchObject({ code: 'ENOENT' });
        });
    });

    describe('writeFileAtFreePathSync', function() {
        test('should skip a taken name and leave its file untouched', function() {
            NodeFileSystem.writeFileSync(indexedPath(1), 'already here');

            const path = writeFileAtFreePathSync(indexedPath, 1, 'new');

            expect(path).toBe(indexedPath(2));
            expect(NodeFileSystem.readFileSync(indexedPath(1), 'utf8')).toBe('already here');
        });
    });

    describe('copyFileToFreePath', function() {
        test('should skip a taken name and leave its file untouched', async function() {
            const sourcePath = NodePath.join(directory, 'source.bin');
            NodeFileSystem.writeFileSync(sourcePath, 'copied');
            NodeFileSystem.writeFileSync(indexedPath(0), 'already here');

            const path = await copyFileToFreePath(indexedPath, 0, sourcePath);

            expect(path).toBe(indexedPath(1));
            expect(NodeFileSystem.readFileSync(path, 'utf8')).toBe('copied');
            expect(NodeFileSystem.readFileSync(indexedPath(0), 'utf8')).toBe('already here');
        });
    });

    describe('copyFileToFreePathSync', function() {
        test('should skip a taken name and leave its file untouched', function() {
            const sourcePath = NodePath.join(directory, 'source.bin');
            NodeFileSystem.writeFileSync(sourcePath, 'copied');
            NodeFileSystem.writeFileSync(indexedPath(0), 'already here');

            const path = copyFileToFreePathSync(indexedPath, 0, sourcePath);

            expect(path).toBe(indexedPath(1));
            expect(NodeFileSystem.readFileSync(path, 'utf8')).toBe('copied');
            expect(NodeFileSystem.readFileSync(indexedPath(0), 'utf8')).toBe('already here');
        });
    });
});
