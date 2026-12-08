/*
 * Checks every Directory function and option against a real temporary directory, each failure kind produced by this
 * machine's own system, since the property under test is what the system answers and how the module names it.
 */

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Test } from '@nexus/source/testing/Test';

// Writes text at path, and the directories above it, asserting the write succeeded, for a case's setup.
function writeText(path: string, text: string): void {
    Assert.succeeded(File.write(path, text, { createDirectories: true }));
}

Test.group('Directory', function() {
    Test.group('list', function() {
        Test.case('names each entry with its type, sorted by name in code unit order', function(testContext) {
            const directory = testContext.temporaryDirectory();
            writeText(NodePath.join(directory, 'b.txt'), 'text');
            writeText(NodePath.join(directory, 'a.txt'), 'text');
            Assert.succeeded(Directory.create(NodePath.join(directory, 'Capital')));

            Assert.equal(Directory.list(directory), {
                outcome: 'Success',
                entries: [
                    { name: 'Capital', type: 'Directory' },
                    { name: 'a.txt', type: 'File' },
                    { name: 'b.txt', type: 'File' },
                ],
            });
        });

        Test.case('names every entry below relative to the directory when recursive', function(testContext) {
            const directory = testContext.temporaryDirectory();
            writeText(NodePath.join(directory, 'One', 'Two', 'Deep.txt'), 'text');
            writeText(NodePath.join(directory, 'Top.txt'), 'text');

            const listing = Directory.list(directory, { recursive: true });

            Assert.equal(listing, {
                outcome: 'Success',
                entries: [
                    { name: 'One', type: 'Directory' },
                    { name: 'One/Two', type: 'Directory' },
                    { name: 'One/Two/Deep.txt', type: 'File' },
                    { name: 'Top.txt', type: 'File' },
                ],
            });
        });

        Test.case('lists only the directory itself unless recursive', function(testContext) {
            const directory = testContext.temporaryDirectory();
            writeText(NodePath.join(directory, 'One', 'Deep.txt'), 'text');

            Assert.equal(Directory.list(directory), {
                outcome: 'Success',
                entries: [{ name: 'One', type: 'Directory' }],
            });
        });

        Test.case('fails Missing for a path with nothing at it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent');

            Assert.equal(Directory.list(path), {
                outcome: 'Failure',
                failure: 'Missing',
                message: `cannot list ${path}: no such file`,
                path,
                code: 'ENOENT',
            });
        });

        Test.case('fails NotDirectory for a file', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Plain.txt');
            writeText(path, 'text');

            Assert.equal(Directory.list(path), {
                outcome: 'Failure',
                failure: 'NotDirectory',
                message: `cannot list ${path}: not a directory`,
                path,
                code: 'ENOTDIR',
            });
        });
    });

    Test.group('create', function() {
        Test.case('creates the directory and every missing one above it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'One', 'Two');

            Assert.equal(Directory.create(path), { outcome: 'Success', created: true });

            Assert.has(File.status(path), { outcome: 'Success', type: 'Directory' });
        });

        Test.case('succeeds with created false when the directory is already there', function(testContext) {
            const directory = testContext.temporaryDirectory();

            Assert.equal(Directory.create(directory), { outcome: 'Success', created: false });
        });

        Test.case('gives the directories it creates the permissions asked for', function(testContext) {
            const parent = NodePath.join(testContext.temporaryDirectory(), 'Parent');
            const path = NodePath.join(parent, 'Private');

            Assert.succeeded(Directory.create(path, { permissions: 0o700 }));

            Assert.has(File.status(parent), { outcome: 'Success', permissions: 0o700 });
            Assert.has(File.status(path), { outcome: 'Success', permissions: 0o700 });
        });

        Test.case('fails NotDirectory when a file is at the path', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Plain.txt');
            writeText(path, 'text');

            Assert.equal(Directory.create(path), {
                outcome: 'Failure',
                failure: 'NotDirectory',
                message: `cannot create ${path}: not a directory`,
                path,
                code: 'EEXIST',
            });
        });

        Test.case('fails NotDirectory when the path runs through a file', function(testContext) {
            const file = NodePath.join(testContext.temporaryDirectory(), 'Plain.txt');
            writeText(file, 'text');
            const path = NodePath.join(file, 'One', 'Two');

            Assert.has(Directory.create(path), { outcome: 'Failure', failure: 'NotDirectory', code: 'ENOTDIR' });
        });

        Test.case('creates with onlyIfMissing when nothing is at the path', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Parent', 'Lock');

            Assert.equal(Directory.create(path, { onlyIfMissing: true }), { outcome: 'Success', created: true });

            Assert.has(File.status(path), { outcome: 'Success', type: 'Directory' });
        });

        Test.case('fails AlreadyExists with onlyIfMissing when the directory is there', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Lock');
            Assert.succeeded(Directory.create(path));

            Assert.equal(Directory.create(path, { onlyIfMissing: true }), {
                outcome: 'Failure',
                failure: 'AlreadyExists',
                message: `cannot create ${path}: already exists`,
                path,
                code: 'EEXIST',
            });
        });

        Test.case('fails NotDirectory with onlyIfMissing when a file is at the path', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Lock');
            writeText(path, 'text');

            Assert.has(Directory.create(path, { onlyIfMissing: true }), {
                outcome: 'Failure',
                failure: 'NotDirectory',
                code: 'EEXIST',
            });
        });
    });

    Test.group('remove', function() {
        Test.case('removes a directory and everything in it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Full');
            writeText(NodePath.join(path, 'One', 'Deep.txt'), 'text');

            Assert.equal(Directory.remove(path), { outcome: 'Success', removed: true });

            Assert.true(File.missing(path));
        });

        Test.case('succeeds with removed false when nothing is at the path', function(testContext) {
            const directory = testContext.temporaryDirectory();
            const file = NodePath.join(directory, 'Plain.txt');
            writeText(file, 'text');

            Assert.equal(Directory.remove(NodePath.join(directory, 'Absent')), { outcome: 'Success', removed: false });
            Assert.equal(Directory.remove(NodePath.join(file, 'Inside')), { outcome: 'Success', removed: false });
            Assert.equal(Directory.remove(NodePath.join(directory, 'Absent'), { onlyIfEmpty: true }), {
                outcome: 'Success',
                removed: false,
            });
        });

        Test.case('fails NotDirectory for a file and leaves it', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Plain.txt');
            writeText(path, 'text');

            Assert.equal(Directory.remove(path), {
                outcome: 'Failure',
                failure: 'NotDirectory',
                message: `cannot remove ${path}: not a directory`,
                path,
                code: 'ENOTDIR',
            });
            Assert.true(File.exists(path));
        });

        Test.case('removes an empty directory with onlyIfEmpty', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Lock');
            Assert.succeeded(Directory.create(path));

            Assert.equal(Directory.remove(path, { onlyIfEmpty: true }), { outcome: 'Success', removed: true });

            Assert.true(File.missing(path));
        });

        Test.case('fails NotEmpty with onlyIfEmpty and leaves what the directory holds', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Full');
            const kept = NodePath.join(path, 'Kept.txt');
            writeText(kept, 'text');

            Assert.equal(Directory.remove(path, { onlyIfEmpty: true }), {
                outcome: 'Failure',
                failure: 'NotEmpty',
                message: `cannot remove ${path}: not empty`,
                path,
                code: 'ENOTEMPTY',
            });
            Assert.true(File.exists(kept));
        });
    });

    Test.group('list skipping directories by name', function() {
        Test.case(
            'leaves out each directory of a skipped name and everything in it, at any depth',
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                writeText(NodePath.join(directory, 'package.json'), '{}');
                writeText(NodePath.join(directory, 'node_modules', 'left', 'package.json'), '{}');
                writeText(NodePath.join(directory, 'tools', 'package.json'), '{}');
                writeText(NodePath.join(directory, 'tools', 'node_modules', 'deep', 'package.json'), '{}');

                Assert.equal(Directory.list(directory, { recursive: true, skipDirectoriesNamed: ['node_modules'] }), {
                    outcome: 'Success',
                    entries: [
                        { name: 'package.json', type: 'File' },
                        { name: 'tools', type: 'Directory' },
                        { name: NodePath.join('tools', 'package.json'), type: 'File' },
                    ],
                });
            },
        );

        Test.case('keeps a file that has a skipped directory name', function(testContext) {
            const directory = testContext.temporaryDirectory();
            writeText(NodePath.join(directory, 'node_modules'), 'a file, not a directory');

            Assert.has(Directory.list(directory, { recursive: true, skipDirectoriesNamed: ['node_modules'] }), {
                outcome: 'Success',
                entries: [{ name: 'node_modules', type: 'File' }],
            });
        });

        Test.case('names a named pipe by its kind', function(testContext) {
            const directory = testContext.temporaryDirectory();
            Assert.succeeded(File.createNamedPipe(NodePath.join(directory, 'inbox.pipe')));

            Assert.equal(Directory.list(directory, { recursive: true, skipDirectoriesNamed: [] }), {
                outcome: 'Success',
                entries: [{ name: 'inbox.pipe', type: 'NamedPipe' }],
            });
            Assert.has(Directory.list(directory), {
                outcome: 'Success',
                entries: [{ name: 'inbox.pipe', type: 'NamedPipe' }],
            });
        });

        Test.case('fails Missing for a directory that is not there', function(testContext) {
            const path = NodePath.join(testContext.temporaryDirectory(), 'Absent');

            Assert.failed(Directory.list(path, { recursive: true, skipDirectoriesNamed: ['node_modules'] }), {
                message: `cannot list ${path}: no such file`,
            });
        });
    });

    Test.group('copy', function() {
        Test.case('copies a directory and everything in it, into one made or one already there', function(testContext) {
            const root = testContext.temporaryDirectory();
            const from = NodePath.join(root, 'Fixture');
            const to = NodePath.join(root, 'Repository');
            writeText(NodePath.join(from, 'source', 'one.ts'), 'export const one = 1;\n');
            writeText(NodePath.join(from, 'README.md'), 'fixture\n');
            writeText(NodePath.join(to, 'README.md'), 'replaced\n');
            writeText(NodePath.join(to, 'Kept.txt'), 'kept\n');

            Assert.equal(Directory.copy(from, to), { outcome: 'Success' });

            Assert.has(Directory.list(to, { recursive: true }), {
                outcome: 'Success',
                entries: [
                    { name: 'Kept.txt', type: 'File' },
                    { name: 'README.md', type: 'File' },
                    { name: 'source', type: 'Directory' },
                    { name: NodePath.join('source', 'one.ts'), type: 'File' },
                ],
            });
            Assert.equal(File.readText(NodePath.join(to, 'README.md')), { outcome: 'Success', text: 'fixture\n' });
            Assert.equal(File.readText(NodePath.join(from, 'README.md')), { outcome: 'Success', text: 'fixture\n' });
        });

        Test.case('fails Missing for no source, and NotDirectory for a file as the source', function(testContext) {
            const root = testContext.temporaryDirectory();
            const file = NodePath.join(root, 'Plain.txt');
            writeText(file, 'text');
            const absent = NodePath.join(root, 'Absent');
            const to = NodePath.join(root, 'To');

            Assert.has(Directory.copy(absent, to), { outcome: 'Failure', failure: 'Missing' });
            Assert.equal(Directory.copy(file, to), {
                outcome: 'Failure',
                failure: 'NotDirectory',
                message: `cannot copy ${file} to ${to}: not a directory`,
                path: file,
                code: 'ENOTDIR',
            });
            Assert.true(File.missing(to));
        });
    });

    Test.group('createTemporary', function() {
        Test.case('creates a new empty directory named by the prefix', function(testContext) {
            const prefix = NodePath.join(testContext.temporaryDirectory(), 'work-');

            const first = Directory.createTemporary(prefix);
            const second = Directory.createTemporary(prefix);

            Assert.succeeded(first);
            Assert.succeeded(second);
            Assert.startsWith(first.path, prefix);
            Assert.notEqual(first.path, second.path);
            Assert.equal(Directory.list(first.path), { outcome: 'Success', entries: [] });
        });

        Test.case('fails Missing when the directory the prefix names is not there', function(testContext) {
            const prefix = NodePath.join(testContext.temporaryDirectory(), 'Absent', 'work-');

            Assert.equal(Directory.createTemporary(prefix), {
                outcome: 'Failure',
                failure: 'Missing',
                message: `cannot create a temporary directory at ${prefix}: no such file`,
                path: prefix,
                code: 'ENOENT',
            });
        });

        Test.case(
            "creates it under the system's temporary directory, by its real path, for a bare prefix",
            function(testContext) {
                const directory = testContext.temporaryDirectory();
                const target = NodePath.join(directory, 'Target');
                const link = NodePath.join(directory, 'Link');
                Assert.succeeded(Directory.create(target));
                Assert.succeeded(File.createSymbolicLink(target, link));
                testContext.setEnvironmentVariable('TMPDIR', link);

                const made = Directory.createTemporary('work-');

                Assert.succeeded(made);
                Assert.startsWith(made.path, `${requireSuccessOutcome(File.realPath(target)).realPath}/work-`);
                Assert.equal(Directory.list(made.path), { outcome: 'Success', entries: [] });
            },
        );

        Test.case("fails as the system's temporary directory does for a bare prefix", function(testContext) {
            const absent = NodePath.join(testContext.temporaryDirectory(), 'Absent');
            testContext.setEnvironmentVariable('TMPDIR', absent);

            Assert.equal(Directory.createTemporary('work-'), {
                outcome: 'Failure',
                failure: 'Missing',
                message: `cannot create a temporary directory at work-: cannot resolve the temporary directory ${absent}: no such file`,
                path: 'work-',
                code: 'ENOENT',
            });
        });
    });
});

// Makes one/two/three under rootDirectory and answers the deepest, where each walk starts.
function deepDirectoryIn(rootDirectory: string): string {
    const deepDirectory = NodePath.join(rootDirectory, 'one', 'two', 'three');
    Assert.succeeded(Directory.create(deepDirectory));
    return deepDirectory;
}

/*
 * The ancestor walks climb a real temporary tree rather than a stand-in file system: what is worth pinning is which
 * ancestor wins and what happens at the root, and a stand-in answering from a map proves the map was read rather than
 * that the walk climbs.
 */
Test.group('Directory ancestors', function() {
    Test.group('findNearestAncestor', function() {
        Test.case('answers with the starting directory when it already holds', function(testContext) {
            const deepDirectory = deepDirectoryIn(testContext.temporaryDirectory());

            Assert.equal(
                Directory.findNearestAncestor(deepDirectory, (directory) => directory === deepDirectory),
                deepDirectory,
            );
        });

        Test.case('climbs until the question holds', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            Assert.equal(
                Directory.findNearestAncestor(deepDirectory, (directory) => directory === rootDirectory),
                rootDirectory,
            );
        });

        Test.case('answers undefined rather than looping forever at the file system root', function(testContext) {
            const deepDirectory = deepDirectoryIn(testContext.temporaryDirectory());

            // The root's parent is the root, so a walk that never compares the two never ends on a question nothing
            // answers true.
            Assert.equal(
                Directory.findNearestAncestor(deepDirectory, () => false),
                undefined,
            );
        });

        Test.case('asks the nearest directory first and the furthest last', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            const asked: string[] = [];
            Directory.findNearestAncestor(deepDirectory, function(directory) {
                asked.push(directory);
                return directory === rootDirectory;
            });
            Assert.equal(asked, [
                deepDirectory,
                NodePath.join(rootDirectory, 'one', 'two'),
                NodePath.join(rootDirectory, 'one'),
                rootDirectory,
            ]);
        });

        Test.case('makes a relative start absolute against the working directory', function() {
            Assert.equal(
                Directory.findNearestAncestor('.', () => true),
                process.cwd(),
            );
        });
    });

    Test.group('findNearestAncestorFile', function() {
        Test.case('answers with the path of the file, not the directory holding it', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            writeText(NodePath.join(rootDirectory, 'marker.json'), '{}');
            Assert.equal(
                Directory.findNearestAncestorFile(deepDirectory, 'marker.json'),
                NodePath.join(rootDirectory, 'marker.json'),
            );
        });

        Test.case('prefers the nearest copy when several ancestors hold the name', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            const middleDirectory = NodePath.join(rootDirectory, 'one');
            writeText(NodePath.join(rootDirectory, 'marker.json'), '{}');
            writeText(NodePath.join(middleDirectory, 'marker.json'), '{}');
            Assert.equal(
                Directory.findNearestAncestorFile(deepDirectory, 'marker.json'),
                NodePath.join(middleDirectory, 'marker.json'),
            );
        });

        Test.case('answers undefined when no ancestor holds the name', function(testContext) {
            const deepDirectory = deepDirectoryIn(testContext.temporaryDirectory());

            Assert.equal(Directory.findNearestAncestorFile(deepDirectory, 'nothing-here.json'), undefined);
        });
    });

    Test.group('findNearestAncestorFileOfAny', function() {
        Test.case('takes the first name in the list when one directory holds several', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            // The precedence that lets a caller list its own convention ahead of the fallbacks.
            writeText(NodePath.join(rootDirectory, 'second.ts'), '');
            writeText(NodePath.join(rootDirectory, 'first.ts'), '');
            Assert.equal(
                Directory.findNearestAncestorFileOfAny(deepDirectory, ['first.ts', 'second.ts']),
                NodePath.join(rootDirectory, 'first.ts'),
            );
        });

        Test.case('prefers a nearer directory over an earlier name', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            // A later name in a nearer directory is still the configuration that governs the caller.
            const middleDirectory = NodePath.join(rootDirectory, 'one');
            writeText(NodePath.join(rootDirectory, 'first.ts'), '');
            writeText(NodePath.join(middleDirectory, 'second.ts'), '');
            Assert.equal(
                Directory.findNearestAncestorFileOfAny(deepDirectory, ['first.ts', 'second.ts']),
                NodePath.join(middleDirectory, 'second.ts'),
            );
        });

        Test.case('answers undefined when no ancestor holds any of the names', function(testContext) {
            const deepDirectory = deepDirectoryIn(testContext.temporaryDirectory());

            Assert.equal(Directory.findNearestAncestorFileOfAny(deepDirectory, ['a.ts', 'b.ts']), undefined);
        });
    });

    Test.group('findPreferredAncestor', function() {
        Test.case('stops at the first accepted directory', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            const middleDirectory = NodePath.join(rootDirectory, 'one');
            Assert.equal(
                Directory.findPreferredAncestor(deepDirectory, function(directory) {
                    return directory === middleDirectory ? 'Accept' : 'Skip';
                }),
                middleDirectory,
            );
        });

        Test.case('prefers an accepted directory over one remembered nearer the start', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            // A workspace's root is the first package.json declaring a base block, and one without it nearer the
            // start must not win.
            const middleDirectory = NodePath.join(rootDirectory, 'one');
            Assert.equal(
                Directory.findPreferredAncestor(deepDirectory, function(directory) {
                    if(directory === rootDirectory) {
                        return 'Accept';
                    }
                    return directory === middleDirectory ? 'Remember' : 'Skip';
                }),
                rootDirectory,
            );
        });

        Test.case('falls back to the nearest remembered directory when nothing is accepted', function(testContext) {
            const rootDirectory = testContext.temporaryDirectory();
            const deepDirectory = deepDirectoryIn(rootDirectory);

            // Nearest rather than furthest: in a repository with a package.json at several levels, the furthest is the
            // repository's root when the package the caller is in is nearer.
            const middleDirectory = NodePath.join(rootDirectory, 'one');
            Assert.equal(
                Directory.findPreferredAncestor(deepDirectory, function(directory) {
                    return directory === middleDirectory || directory === rootDirectory ? 'Remember' : 'Skip';
                }),
                middleDirectory,
            );
        });

        Test.case('answers undefined when nothing is accepted and nothing remembered', function(testContext) {
            const deepDirectory = deepDirectoryIn(testContext.temporaryDirectory());

            Assert.equal(
                Directory.findPreferredAncestor(deepDirectory, () => 'Skip'),
                undefined,
            );
        });
    });
});
