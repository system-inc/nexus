/*
 * Checks the test's seal on the file system against real temporary directories: one the policy allows, and one outside
 * it standing in for the rest of the machine, so no case reads anything of the machine's own. The home directory is
 * set to a third, so the lines that write it as ~ say the same on every machine.
 */

// Dependencies - Node
import * as NodeAsyncHooks from 'node:async_hooks';

// Dependencies - Nexus
import { EnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import { FilePipe } from '@nexus/source/file-system/FilePipe';
import { FileStream } from '@nexus/source/file-system/FileStream';
import { currentFileSystem } from '@nexus/source/file-system/FileSystem';
import type { FileSystemPolicyModeType } from '@nexus/source/file-system/FileSystemPolicy';
import { runOutsideFileSystemPolicy, runWithFileSystemPolicy } from '@nexus/source/file-system/FileSystemPolicy';
import { Path } from '@nexus/source/file-system/Path';
import { FileSystemNativeAdapter } from '@nexus/source/file-system/native/FileSystemNativeAdapter';
import { Process } from '@nexus/source/system/Process';
import type { TestContext } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';

// The places a case works in: a directory the policy allows, one outside it, and what the policy told the case.
interface SealedPlacesInterface {
    readonly inside: string;
    readonly outside: string;
    readonly lines: readonly string[];
    // Adds a line the policy told to lines.
    readonly record: (line: string) => void;
}

// Makes the case's places, with the home directory moved to a directory of its own.
function sealedPlaces(testContext: TestContext): SealedPlacesInterface {
    testContext.setEnvironmentVariable('HOME', testContext.temporaryDirectory());
    const lines: string[] = [];
    return {
        inside: testContext.temporaryDirectory(),
        outside: testContext.temporaryDirectory(),
        lines,
        record: function(line) {
            lines.push(line);
        },
    };
}

// Runs work under a policy that reads and writes only inside, telling its lines to places.record.
function runSealed<Result>(places: SealedPlacesInterface, mode: FileSystemPolicyModeType, work: () => Result): Result {
    return runWithFileSystemPolicy(
        {
            caseName: 'the case',
            mode,
            readRoots: [places.inside],
            writeRoots: [places.inside],
            record: places.record,
        },
        work,
    );
}

// The call site a line names for a call made from this file: the file, relative to the working directory, and a line.
const thisFileCallSite = new RegExp(
    `, ${RegExp.escape(Path.relative(import.meta.filename, Process.workingDirectory()))}:\\d+\\)$`,
    'u',
);

// Runs work in the context the file loaded in, outside every case, so outside the policy the runner runs each case under.
const outsideEveryCase = NodeAsyncHooks.AsyncLocalStorage.snapshot();

Test.group('FileSystemPolicy', function() {
    Test.case("answers from the machine's own file system, unsealed, outside any policy", function() {
        outsideEveryCase(function() {
            Assert.same(currentFileSystem(), FileSystemNativeAdapter);
        });
    });

    Test.case('scopes the file system a case is in, and runs the seal itself outside it', function() {
        Assert.notSame(currentFileSystem(), FileSystemNativeAdapter);
        runOutsideFileSystemPolicy(function() {
            Assert.same(currentFileSystem(), FileSystemNativeAdapter);
        });
    });

    Test.group('in report mode', function() {
        Test.case(
            'lets a read outside the roots go ahead and tells the case the path and the call site',
            function(testContext) {
                const places = sealedPlaces(testContext);
                const path = Path.join(places.outside, 'Sample.txt');
                Assert.succeeded(File.write(path, 'text'));

                const read = runSealed(places, 'Report', function() {
                    return File.readText(path);
                });

                Assert.equal(read, { outcome: 'Success', text: 'text' });
                Assert.count(places.lines, 1);
                Assert.startsWith(
                    Assert.exists(places.lines[0]),
                    `would refuse: read outside the project: ${path} (File.readText, `,
                );
                Assert.matches(Assert.exists(places.lines[0]), thisFileCallSite);
            },
        );

        Test.case('tells nothing for a read or a write inside the roots', function(testContext) {
            const places = sealedPlaces(testContext);
            const path = Path.join(places.inside, 'One', 'Two', 'Sample.txt');

            runSealed(places, 'Report', function() {
                Assert.succeeded(File.write(path, 'text', { createDirectories: true }));
                Assert.succeeded(File.readText(path));
                Assert.succeeded(Directory.list(places.inside, { recursive: true }));
                Assert.true(File.exists(path));
            });

            Assert.empty(places.lines);
        });

        Test.case('judges a write by the write roots, not the read roots', function(testContext) {
            const places = sealedPlaces(testContext);
            const readOnly = places.outside;
            const path = Path.join(readOnly, 'Sample.txt');

            const written = runWithFileSystemPolicy(
                {
                    caseName: 'the case',
                    mode: 'Report',
                    readRoots: [places.inside, readOnly],
                    writeRoots: [places.inside],
                    record: places.record,
                },
                function() {
                    Assert.true(File.missing(path));
                    return File.write(path, 'text');
                },
            );

            Assert.succeeded(written);
            Assert.count(places.lines, 1);
            Assert.startsWith(
                Assert.exists(places.lines[0]),
                `would refuse: write outside the case's temporary directories: ${path} (File.write, `,
            );
        });

        Test.case('judges a symbolic link inside a root by the real path it leads to', function(testContext) {
            const places = sealedPlaces(testContext);
            const target = Path.join(places.outside, 'Target.txt');
            const link = Path.join(places.inside, 'Link');
            Assert.succeeded(File.write(target, 'text'));
            // The module leaves links out, so the case makes its own through node:fs.
            Assert.succeeded(File.createSymbolicLink(target, link));

            runSealed(places, 'Report', function() {
                Assert.succeeded(File.readText(link));
            });

            Assert.count(places.lines, 1);
            Assert.startsWith(Assert.exists(places.lines[0]), `would refuse: read outside the project: ${link} (`);
        });

        Test.case('judges a relative path against the working directory', function(testContext) {
            const places = sealedPlaces(testContext);

            runSealed(places, 'Report', function() {
                Assert.true(File.missing('Absent-from-the-working-directory.txt'));
            });

            Assert.count(places.lines, 1);
            Assert.startsWith(
                Assert.exists(places.lines[0]),
                `would refuse: read outside the project: ${Path.absolute('Absent-from-the-working-directory.txt', Process.workingDirectory())} (File.missing, `,
            );
        });

        Test.case('writes a path in the home directory with ~', function(testContext) {
            const places = sealedPlaces(testContext);
            const home = Assert.exists(EnvironmentVariables.get('HOME'));

            runSealed(places, 'Report', function() {
                Assert.true(File.missing(Path.join(home, '.gitconfig')));
            });

            Assert.count(places.lines, 1);
            Assert.startsWith(
                Assert.exists(places.lines[0]),
                'would refuse: read outside the project: ~/.gitconfig (File.missing, ',
            );
        });

        Test.case(
            'checks both ends of a move, and reads the source and writes the target of a copy',
            function(testContext) {
                const places = sealedPlaces(testContext);
                const inside = Path.join(places.inside, 'Inside.txt');
                const outside = Path.join(places.outside, 'Outside.txt');
                Assert.succeeded(File.write(inside, 'text'));

                runSealed(places, 'Report', function() {
                    Assert.succeeded(File.move(inside, outside));
                    Assert.succeeded(File.copy(outside, inside));
                });

                Assert.count(places.lines, 2);
                Assert.startsWith(
                    Assert.exists(places.lines[0]),
                    `would refuse: write outside the case's temporary directories: ${outside} (File.move, `,
                );
                Assert.startsWith(
                    Assert.exists(places.lines[1]),
                    `would refuse: read outside the project: ${outside} (File.copy, `,
                );
            },
        );

        Test.case('holds each piece of work to its own policy while they run at once', async function(testContext) {
            const first = testContext.temporaryDirectory();
            const second = testContext.temporaryDirectory();
            const firstLines: string[] = [];
            const secondLines: string[] = [];
            // Each reads the other's directory after a turn of the event loop, so the two interleave.
            const readAfterATurn = async function(path: string): Promise<void> {
                await new Promise(function(resolve) {
                    setImmediate(resolve);
                });
                File.exists(path);
            };

            await Promise.all([
                runWithFileSystemPolicy(
                    {
                        caseName: 'first',
                        mode: 'Report',
                        readRoots: [first],
                        writeRoots: [first],
                        record: function(line) {
                            firstLines.push(line);
                        },
                    },
                    function() {
                        return readAfterATurn(second);
                    },
                ),
                runWithFileSystemPolicy(
                    {
                        caseName: 'second',
                        mode: 'Report',
                        readRoots: [second],
                        writeRoots: [second],
                        record: function(line) {
                            secondLines.push(line);
                        },
                    },
                    function() {
                        return readAfterATurn(first);
                    },
                ),
            ]);

            Assert.count(firstLines, 1);
            Assert.contains(Assert.exists(firstLines[0]), second);
            Assert.count(secondLines, 1);
            Assert.contains(Assert.exists(secondLines[0]), first);
        });
    });

    Test.group('in refusal mode', function() {
        Test.case('answers Sealed without touching the disk and tells the case', function(testContext) {
            const places = sealedPlaces(testContext);
            const path = Path.join(places.outside, 'Sample.txt');

            const written = runSealed(places, 'Refuse', function() {
                return File.write(path, 'text');
            });

            Assert.equal(written, {
                outcome: 'Failure',
                failure: 'Sealed',
                message: `cannot write ${path}: outside the case's temporary directories, refused by the test's seal in 'the case'`,
                path,
                code: undefined,
            });
            Assert.true(File.missing(path));
            Assert.count(places.lines, 1);
            Assert.startsWith(
                Assert.exists(places.lines[0]),
                `refused: write outside the case's temporary directories: ${path} (File.write, `,
            );
        });

        Test.case('refuses a read outside the project in its own words', function(testContext) {
            const places = sealedPlaces(testContext);
            const path = Path.join(places.outside, 'Sample.txt');
            Assert.succeeded(File.write(path, 'text'));

            const read = runSealed(places, 'Refuse', function() {
                return File.readText(path);
            });

            Assert.failed(read, {
                message: `cannot read ${path}: outside the project, refused by the test's seal in 'the case'`,
            });
        });

        Test.case(
            'refuses a writer, a child, times, a flush and a hard link outside, and opens nothing',
            function(testContext) {
                const places = sealedPlaces(testContext);
                const outside = Path.join(places.outside, 'Sample.txt');
                const inside = Path.join(places.inside, 'Link.txt');
                Assert.succeeded(File.write(outside, 'theirs'));
                const statusBefore = File.status(outside);
                Assert.succeeded(statusBefore);
                const start = testContext.fake(function(descriptor: number): number {
                    return descriptor;
                });

                const answers = runSealed(places, 'Refuse', function() {
                    return [
                        FileStream.openWriter(outside, { append: true }),
                        FileDescriptor.openForChild(outside, start),
                        File.setTimes(outside, { accessedAtInMilliseconds: 0, modifiedAtInMilliseconds: 0 }),
                        File.flushToDisk(outside),
                        // A write through the new name would change the outside file, so its existing end is refused.
                        File.createHardLink(outside, inside),
                        File.freeBytes(outside),
                    ];
                });

                Assert.equal(
                    answers.map(function(answer) {
                        return answer.outcome === 'Failure' ? answer.message.split(':')[0] : answer.outcome;
                    }),
                    [
                        `cannot append to ${outside}`,
                        `cannot write ${outside}`,
                        `cannot set the times of ${outside}`,
                        `cannot flush ${outside}`,
                        `cannot link ${outside}`,
                        `cannot read the free space of the volume holding ${outside}`,
                    ],
                );
                Assert.empty(start.calls);
                Assert.true(File.missing(inside));
                Assert.equal(File.readText(outside), { outcome: 'Success', text: 'theirs' });
                Assert.has(File.status(outside), {
                    outcome: 'Success',
                    modifiedAtInMilliseconds: statusBefore.modifiedAtInMilliseconds,
                });
                Assert.count(places.lines, 6);
            },
        );

        Test.case(
            'refuses identities, pieces, appenders, named pipes and a directory copy outside, and opens nothing',
            async function(testContext) {
                const places = sealedPlaces(testContext);
                const outside = Path.join(places.outside, 'Sample.txt');
                const outsidePipe = Path.join(places.outside, 'inbox.pipe');
                const inside = Path.join(places.inside, 'Copy');
                Assert.succeeded(File.write(outside, 'theirs'));
                const eachPiece = testContext.fake(function(): undefined {
                    // Nothing is read, so nothing is handed over, and the fake answers as a piece's handler that waits on nothing.
                    return undefined;
                });

                const answers = await runSealed(places, 'Refuse', async function() {
                    return [
                        File.identity(outside),
                        await FileStream.readInPieces(outside, eachPiece),
                        await File.copyAsynchronously(outside, inside),
                        FileStream.openAppender(outside, { append: true }),
                        FilePipe.create(outsidePipe),
                        FilePipe.openForWriting(outside),
                        FilePipe.openForReading(outside),
                        Directory.copy(places.outside, inside),
                    ];
                });

                Assert.equal(
                    answers.map(function(answer) {
                        return answer.outcome === 'Failure' ? answer.failure : answer.outcome;
                    }),
                    ['Sealed', 'Sealed', 'Sealed', 'Sealed', 'Sealed', 'Sealed', 'Sealed', 'Sealed'],
                );
                Assert.empty(eachPiece.calls);
                Assert.true(File.missing(inside));
                Assert.true(File.missing(outsidePipe));
                Assert.equal(File.readText(outside), { outcome: 'Success', text: 'theirs' });
                Assert.count(places.lines, 8);
            },
        );

        Test.case(
            "lets the runner's own work outside every policy through, and tells the case nothing",
            function(testContext) {
                const places = sealedPlaces(testContext);
                const path = Path.join(places.outside, 'Made by the runner.txt');

                const written = runSealed(places, 'Refuse', function() {
                    return runOutsideFileSystemPolicy(function() {
                        return File.write(path, 'the seal itself');
                    });
                });

                Assert.equal(written, { outcome: 'Success' });
                Assert.empty(places.lines);
                Assert.equal(File.readText(path), { outcome: 'Success', text: 'the seal itself' });
            },
        );

        Test.case(
            'answers false from exists and true from missing for a path outside, even one that is there',
            function(testContext) {
                const places = sealedPlaces(testContext);
                const path = Path.join(places.outside, 'Sample.txt');
                Assert.succeeded(File.write(path, 'text'));

                runSealed(places, 'Refuse', function() {
                    Assert.false(File.exists(path));
                    Assert.true(File.missing(path));
                });

                Assert.count(places.lines, 2);
            },
        );
    });

    // Outside any policy a capability's one cost is finding its file system, one getStore(); a run with the runner's
    // --benchmark says what that costs.
    Test.benchmark('finding the file system outside any policy', function(benchmark) {
        let native = 0;
        outsideEveryCase(function() {
            while(benchmark.loop()) {
                if(currentFileSystem() === FileSystemNativeAdapter) {
                    native++;
                }
            }
        });
        Assert.atLeast(native, 1);
    });
});
