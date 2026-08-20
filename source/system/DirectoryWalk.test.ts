// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import {
    findNearestAncestorDirectory,
    findNearestAncestorFile,
    findNearestAncestorFileOfAny,
    findPreferredAncestorDirectory,
} from '@nexus/source/system/DirectoryWalk';

/*
 * These walk a real temporary tree rather than a mocked filesystem.
 *
 * The behavior worth pinning is about directory structure — which ancestor wins, and what happens
 * at the filesystem root — and a mock that answers `existsSync` from a map proves the map was read
 * correctly rather than that the walk climbs correctly. The tree is a handful of `mkdir` calls and
 * is removed afterward.
 */
describe('DirectoryWalk', function() {
    let rootDirectory: string;
    let deepDirectory: string;

    beforeEach(function() {
        rootDirectory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'directory-walk-'));
        deepDirectory = NodePath.join(rootDirectory, 'one', 'two', 'three');
        NodeFileSystem.mkdirSync(deepDirectory, { recursive: true });
    });

    afterEach(function() {
        NodeFileSystem.rmSync(rootDirectory, { recursive: true, force: true });
    });

    describe('findNearestAncestorDirectory', function() {
        test('should answer with the starting directory when it already satisfies the predicate', function() {
            const found = findNearestAncestorDirectory(deepDirectory, (directory) => directory === deepDirectory);
            expect(found).toBe(deepDirectory);
        });

        test('should climb until the predicate holds', function() {
            const found = findNearestAncestorDirectory(deepDirectory, (directory) => directory === rootDirectory);
            expect(found).toBe(rootDirectory);
        });

        test('should answer null rather than looping forever at the filesystem root', function() {
            /*
             * The one way this function can hang. `dirname('/')` is `/`, so a walk that only checks
             * whether it reached a known root, rather than whether it stopped moving, never
             * terminates on a predicate nothing satisfies.
             */
            const found = findNearestAncestorDirectory(deepDirectory, () => false);
            expect(found).toBeNull();
        });

        test('should visit directories nearest first', function() {
            const visited: string[] = [];
            findNearestAncestorDirectory(deepDirectory, function(directory) {
                visited.push(directory);
                return directory === rootDirectory;
            });
            expect(visited[0]).toBe(deepDirectory);
            expect(visited[visited.length - 1]).toBe(rootDirectory);
        });
    });

    describe('findNearestAncestorFile', function() {
        test('should answer with the full path to the file, not the directory holding it', function() {
            NodeFileSystem.writeFileSync(NodePath.join(rootDirectory, 'marker.json'), '{}');
            const found = findNearestAncestorFile(deepDirectory, 'marker.json');
            expect(found).toBe(NodePath.join(rootDirectory, 'marker.json'));
        });

        test('should prefer the nearest copy when several ancestors hold the name', function() {
            const middleDirectory = NodePath.join(rootDirectory, 'one');
            NodeFileSystem.writeFileSync(NodePath.join(rootDirectory, 'marker.json'), '{}');
            NodeFileSystem.writeFileSync(NodePath.join(middleDirectory, 'marker.json'), '{}');

            const found = findNearestAncestorFile(deepDirectory, 'marker.json');
            expect(found).toBe(NodePath.join(middleDirectory, 'marker.json'));
        });

        test('should answer null when no ancestor holds the name', function() {
            expect(findNearestAncestorFile(deepDirectory, 'nothing-here.json')).toBeNull();
        });
    });

    describe('findNearestAncestorFileOfAny', function() {
        test('should take the first name in the list when one directory holds several', function() {
            // The precedence that lets a caller list its own convention ahead of the fallbacks.
            NodeFileSystem.writeFileSync(NodePath.join(rootDirectory, 'second.ts'), '');
            NodeFileSystem.writeFileSync(NodePath.join(rootDirectory, 'first.ts'), '');

            const found = findNearestAncestorFileOfAny(deepDirectory, ['first.ts', 'second.ts']);
            expect(found).toBe(NodePath.join(rootDirectory, 'first.ts'));
        });

        test('should prefer a nearer directory over an earlier name', function() {
            /*
             * Distance beats precedence: a lower-priority name in a closer directory is still the
             * configuration that governs the caller.
             */
            const middleDirectory = NodePath.join(rootDirectory, 'one');
            NodeFileSystem.writeFileSync(NodePath.join(rootDirectory, 'first.ts'), '');
            NodeFileSystem.writeFileSync(NodePath.join(middleDirectory, 'second.ts'), '');

            const found = findNearestAncestorFileOfAny(deepDirectory, ['first.ts', 'second.ts']);
            expect(found).toBe(NodePath.join(middleDirectory, 'second.ts'));
        });

        test('should answer null when no ancestor holds any of the names', function() {
            expect(findNearestAncestorFileOfAny(deepDirectory, ['a.ts', 'b.ts'])).toBeNull();
        });
    });

    describe('findPreferredAncestorDirectory', function() {
        test('should stop at the first accepted directory', function() {
            const middleDirectory = NodePath.join(rootDirectory, 'one');
            const found = findPreferredAncestorDirectory(deepDirectory, function(directory) {
                return directory === middleDirectory ? 'Accept' : 'Skip';
            });
            expect(found).toBe(middleDirectory);
        });

        test('should prefer an accepted directory over one merely remembered nearer to the start', function() {
            /*
             * The whole reason this exists rather than a plain first-match walk. The workspace root
             * is the first package.json declaring a `base` block, and a package.json without one
             * closer to the start must not win.
             */
            const middleDirectory = NodePath.join(rootDirectory, 'one');
            const found = findPreferredAncestorDirectory(deepDirectory, function(directory) {
                if(directory === rootDirectory) return 'Accept';
                if(directory === middleDirectory) return 'Remember';
                return 'Skip';
            });
            expect(found).toBe(rootDirectory);
        });

        test('should fall back to the NEAREST remembered directory when nothing is accepted', function() {
            /*
             * Nearest rather than furthest, and the distinction is invisible until a monorepo has
             * package.json files at several levels: falling back to the furthest would answer with
             * the repository root when the package the caller is actually inside is closer.
             */
            const middleDirectory = NodePath.join(rootDirectory, 'one');
            const found = findPreferredAncestorDirectory(deepDirectory, function(directory) {
                if(directory === middleDirectory || directory === rootDirectory) return 'Remember';
                return 'Skip';
            });
            expect(found).toBe(middleDirectory);
        });

        test('should answer null when nothing is accepted and nothing was remembered', function() {
            expect(findPreferredAncestorDirectory(deepDirectory, () => 'Skip')).toBeNull();
        });
    });
});
