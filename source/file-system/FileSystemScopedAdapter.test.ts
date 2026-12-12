/*
 * Checks the seal as a file system: fileSystemScopedAdapter over a memory file system, so every path is the case's own and
 * none is the machine's, with /inside the one directory its policy allows and /outside the rest of the world.
 */

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { FileStream } from '@nexus/source/file-system/FileStream';
import type { FileSystemAdapterInterface } from '@nexus/source/file-system/FileSystem';
import { runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import { fileSystemMemoryAdapter } from '@nexus/source/file-system/FileSystemMemoryAdapter';
import type { FileSystemPolicyModeType } from '@nexus/source/file-system/FileSystemPolicy';
import { fileSystemScopedAdapter, unscopedFileSystem } from '@nexus/source/file-system/FileSystemScopedAdapter';
import { Path } from '@nexus/source/file-system/Path';
import { Process } from '@nexus/source/system/Process';
import { Test } from '@nexus/source/testing/Test';

// A sealed memory file system, the one it wraps, the lines its policy was told, and its roots, which a case may change.
interface SealedInterface {
    readonly inner: FileSystemAdapterInterface;
    readonly sealed: FileSystemAdapterInterface;
    readonly lines: string[];
    readonly roots: string[];
}

// A memory file system holding a file inside and one outside, sealed to /inside in mode.
function sealed(mode: FileSystemPolicyModeType): SealedInterface {
    const inner = fileSystemMemoryAdapter({ '/inside/Mine.txt': 'mine', '/outside/Theirs.txt': 'theirs' });
    const lines: string[] = [];
    const roots = ['/inside'];
    return {
        inner,
        lines,
        roots,
        sealed: fileSystemScopedAdapter(inner, {
            caseName: 'the case',
            mode,
            get readRoots(): readonly string[] {
                return roots;
            },
            get writeRoots(): readonly string[] {
                return roots;
            },
            record: function(line) {
                lines.push(line);
            },
        }),
    };
}

// The call site a line names for a call made from this file: the file, relative to the working directory, and a line.
const thisFileCallSite = new RegExp(
    `, ${RegExp.escape(Path.relative(import.meta.filename, Process.workingDirectory()))}:\\d+\\)$`,
    'u',
);

Test.group('fileSystemScopedAdapter', function() {
    Test.group('in report mode', function() {
        Test.case('hands a call outside on to the file system it wraps, and tells the line', function() {
            const scope = sealed('Report');

            const read = runWithFileSystem(scope.sealed, function() {
                return File.readText('/outside/Theirs.txt');
            });

            Assert.equal(read, { outcome: 'Success', text: 'theirs' });
            Assert.count(scope.lines, 1);
            Assert.startsWith(
                Assert.exists(scope.lines[0]),
                'would refuse: read outside the project: /outside/Theirs.txt (File.readText, ',
            );
            Assert.matches(Assert.exists(scope.lines[0]), thisFileCallSite);
        });

        Test.case('tells nothing for calls inside its roots', function() {
            const scope = sealed('Report');

            runWithFileSystem(scope.sealed, function() {
                Assert.succeeded(File.write('/inside/One/Two.txt', 'text', { createDirectories: true }));
                Assert.succeeded(Directory.list('/inside', { recursive: true }));
                Assert.true(File.exists('/inside/One/Two.txt'));
            });

            Assert.empty(scope.lines);
            Assert.equal(scope.inner.file.readText('/inside/One/Two.txt'), { outcome: 'Success', text: 'text' });
        });
    });

    Test.group('in refusal mode', function() {
        Test.case('answers Sealed, and leaves the file system it wraps as it was', function() {
            const scope = sealed('Refuse');

            const written = runWithFileSystem(scope.sealed, function() {
                return File.write('/outside/Theirs.txt', 'mine');
            });

            Assert.equal(written, {
                outcome: 'Failure',
                failure: 'Sealed',
                message:
                    "cannot write /outside/Theirs.txt: outside the case's temporary directories, refused by the test's seal in 'the case'",
                path: '/outside/Theirs.txt',
                code: undefined,
            });
            Assert.equal(scope.inner.file.readText('/outside/Theirs.txt'), { outcome: 'Success', text: 'theirs' });
            Assert.count(scope.lines, 1);
            Assert.startsWith(
                Assert.exists(scope.lines[0]),
                "refused: write outside the case's temporary directories: /outside/Theirs.txt (File.write, ",
            );
        });

        Test.case('holds both ends of a move and a copy, the copy reading its source', async function() {
            const scope = sealed('Refuse');

            const answers = await runWithFileSystem(scope.sealed, async function() {
                return [
                    File.move('/inside/Mine.txt', '/outside/Moved.txt'),
                    File.move('/outside/Theirs.txt', '/inside/Moved.txt'),
                    File.copy('/outside/Theirs.txt', '/inside/Copy.txt'),
                    File.copy('/inside/Mine.txt', '/outside/Copy.txt'),
                    await File.copyAsynchronously('/outside/Theirs.txt', '/inside/Copy.txt'),
                    Directory.copy('/outside', '/inside/Copied'),
                    File.copy('/inside/Mine.txt', '/inside/Copy.txt'),
                ];
            });

            Assert.equal(
                answers.map(function(answer) {
                    return answer.outcome === 'Failure' ? `${answer.failure} ${answer.path}` : answer.outcome;
                }),
                [
                    'Sealed /outside/Moved.txt',
                    'Sealed /outside/Theirs.txt',
                    'Sealed /outside/Theirs.txt',
                    'Sealed /outside/Copy.txt',
                    'Sealed /outside/Theirs.txt',
                    'Sealed /outside',
                    'Success',
                ],
            );
            Assert.equal(scope.inner.directory.list('/outside'), {
                outcome: 'Success',
                entries: [{ name: 'Theirs.txt', type: 'File' }],
            });
            Assert.count(scope.lines, 6);
        });

        Test.case('holds a reader at its open, and lets what it opened read on', function() {
            const scope = sealed('Refuse');

            runWithFileSystem(scope.sealed, function() {
                const opened = requireSuccessOutcome(FileStream.openReader('/inside/Mine.txt'));
                // The roots are read at each check, so this one is no longer allowed from here.
                scope.roots.length = 0;

                Assert.equal(opened.reader.readRange({ fromByte: 0, length: 4 }), {
                    outcome: 'Success',
                    bytes: utf8ToBytes('mine'),
                });
                Assert.has(FileStream.openReader('/inside/Mine.txt'), { outcome: 'Failure', failure: 'Sealed' });
                opened.reader.close();
            });

            Assert.count(scope.lines, 1);
        });

        Test.case(
            'holds a readable stream at its open, refusing one outside and reading one inside to its end',
            async function() {
                const scope = sealed('Refuse');

                const answers = await runWithFileSystem(scope.sealed, async function() {
                    const refused = await FileStream.openReadableStream('/outside/Theirs.txt');
                    const opened = requireSuccessOutcome(await FileStream.openReadableStream('/inside/Mine.txt'));
                    // The roots are read at each check, so a stream already open reads on once they change.
                    scope.roots.length = 0;
                    return [refused, await new Response(opened.stream).text()];
                });

                Assert.has(answers, [{ outcome: 'Failure', failure: 'Sealed', path: '/outside/Theirs.txt' }, 'mine']);
                Assert.count(scope.lines, 1);
            },
        );

        Test.case('counts a root added while it runs, from then on', function() {
            const scope = sealed('Refuse');

            runWithFileSystem(scope.sealed, function() {
                Assert.false(File.exists('/outside/Theirs.txt'));
                scope.roots.push('/outside');
                Assert.true(File.exists('/outside/Theirs.txt'));
            });

            Assert.count(scope.lines, 1);
        });

        Test.case('judges a temporary directory where it will be made', function() {
            const scope = sealed('Refuse');
            requireSuccessOutcome(scope.inner.directory.create('/tmp'));

            const answers = runWithFileSystem(scope.sealed, function() {
                return [Directory.createTemporary('run-'), Directory.createTemporary('/inside/run-')];
            });

            Assert.has(Assert.exists(answers[0]), { outcome: 'Failure', failure: 'Sealed', path: '/tmp/run-' });
            Assert.succeeded(Assert.exists(answers[1]));
            Assert.count(scope.lines, 1);
        });
    });

    Test.case('gives back the file system it wraps, under every scope', function() {
        const scope = sealed('Report');
        const twice = fileSystemScopedAdapter(scope.sealed, {
            caseName: 'the case',
            mode: 'Report',
            readRoots: [],
            writeRoots: [],
            record: function() {
                // The case makes no call through this scope, so nothing is told.
            },
        });

        Assert.same(unscopedFileSystem(twice), scope.inner);
        Assert.same(unscopedFileSystem(scope.inner), scope.inner);
    });
});
