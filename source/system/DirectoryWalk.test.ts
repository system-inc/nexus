// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import {
    findNearestAncestorDirectory,
    findNearestAncestorFile,
    findNearestAncestorFileOfAny,
    findPreferredAncestorDirectory,
} from '@nexus/source/system/DirectoryWalk';
import { Test } from '@nexus/source/testing/Test';

// Makes one/two/three under rootDirectory and answers the deepest, where each walk starts.
function deepDirectoryIn(rootDirectory: string): string {
    const deepDirectory = NodePath.join(rootDirectory, 'one', 'two', 'three');
    Assert.succeeded(Directory.create(deepDirectory));
    return deepDirectory;
}

/*
 * These walk a real temporary tree rather than a mocked filesystem.
 *
 * The behavior worth pinning is about directory structure — which ancestor wins, and what happens
 * at the filesystem root — and a mock that answers `existsSync` from a map proves the map was read
 * correctly rather than that the walk climbs correctly. The tree is a handful of `mkdir` calls and
 * is removed afterward.
 */
Test.group('DirectoryWalk', function() {
    Test.group('findNearestAncestorDirectory', function() {
        Test.case('answers with the starting directory when it already satisfies the predicate', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            const found = findNearestAncestorDirectory(deepDirectory, (directory) => directory === deepDirectory);
            Assert.equal(found, deepDirectory);
        });

        Test.case('climbs until the predicate holds', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            const found = findNearestAncestorDirectory(deepDirectory, (directory) => directory === rootDirectory);
            Assert.equal(found, rootDirectory);
        });

        Test.case('answers null rather than looping forever at the filesystem root', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            /*
             * The one way this function can hang. `dirname('/')` is `/`, so a walk that only checks
             * whether it reached a known root, rather than whether it stopped moving, never
             * terminates on a predicate nothing satisfies.
             */
            const found = findNearestAncestorDirectory(deepDirectory, () => false);
            Assert.equal(found, null);
        });

        Test.case('visits directories nearest first', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            const visited: string[] = [];
            findNearestAncestorDirectory(deepDirectory, function(directory) {
                visited.push(directory);
                return directory === rootDirectory;
            });
            Assert.equal(visited[0], deepDirectory);
            Assert.equal(visited[visited.length - 1], rootDirectory);
        });
    });

    Test.group('findNearestAncestorFile', function() {
        Test.case('answers with the full path to the file, not the directory holding it', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            Assert.succeeded(File.write(NodePath.join(rootDirectory, 'marker.json'), '{}'));
            const found = findNearestAncestorFile(deepDirectory, 'marker.json');
            Assert.equal(found, NodePath.join(rootDirectory, 'marker.json'));
        });

        Test.case('prefers the nearest copy when several ancestors hold the name', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            const middleDirectory = NodePath.join(rootDirectory, 'one');
            Assert.succeeded(File.write(NodePath.join(rootDirectory, 'marker.json'), '{}'));
            Assert.succeeded(File.write(NodePath.join(middleDirectory, 'marker.json'), '{}'));

            const found = findNearestAncestorFile(deepDirectory, 'marker.json');
            Assert.equal(found, NodePath.join(middleDirectory, 'marker.json'));
        });

        Test.case('answers null when no ancestor holds the name', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            Assert.equal(findNearestAncestorFile(deepDirectory, 'nothing-here.json'), null);
        });
    });

    Test.group('findNearestAncestorFileOfAny', function() {
        Test.case('takes the first name in the list when one directory holds several', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            // The precedence that lets a caller list its own convention ahead of the fallbacks.
            Assert.succeeded(File.write(NodePath.join(rootDirectory, 'second.ts'), ''));
            Assert.succeeded(File.write(NodePath.join(rootDirectory, 'first.ts'), ''));

            const found = findNearestAncestorFileOfAny(deepDirectory, ['first.ts', 'second.ts']);
            Assert.equal(found, NodePath.join(rootDirectory, 'first.ts'));
        });

        Test.case('prefers a nearer directory over an earlier name', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            /*
             * Distance beats precedence: a lower-priority name in a closer directory is still the
             * configuration that governs the caller.
             */
            const middleDirectory = NodePath.join(rootDirectory, 'one');
            Assert.succeeded(File.write(NodePath.join(rootDirectory, 'first.ts'), ''));
            Assert.succeeded(File.write(NodePath.join(middleDirectory, 'second.ts'), ''));

            const found = findNearestAncestorFileOfAny(deepDirectory, ['first.ts', 'second.ts']);
            Assert.equal(found, NodePath.join(middleDirectory, 'second.ts'));
        });

        Test.case('answers null when no ancestor holds any of the names', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            Assert.equal(findNearestAncestorFileOfAny(deepDirectory, ['a.ts', 'b.ts']), null);
        });
    });

    Test.group('findPreferredAncestorDirectory', function() {
        Test.case('stops at the first accepted directory', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            const middleDirectory = NodePath.join(rootDirectory, 'one');
            const found = findPreferredAncestorDirectory(deepDirectory, function(directory) {
                return directory === middleDirectory ? 'Accept' : 'Skip';
            });
            Assert.equal(found, middleDirectory);
        });

        Test.case(
            'prefers an accepted directory over one merely remembered nearer to the start',
            function(testContext) {
                const rootDirectory = testContext.temporaryDirectory();
                const deepDirectory = deepDirectoryIn(rootDirectory);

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
                Assert.equal(found, rootDirectory);
            },
        );

        Test.case('falls back to the NEAREST remembered directory when nothing is accepted', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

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
            Assert.equal(found, middleDirectory);
        });

        Test.case('answers null when nothing is accepted and nothing was remembered', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            Assert.equal(
                findPreferredAncestorDirectory(deepDirectory, () => 'Skip'),
                null,
            );
        });
    });
});
