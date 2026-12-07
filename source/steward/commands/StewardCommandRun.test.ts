/*
 * Holds run to contract/Commands.md: steps in phase order and fail fast, each skipped step's reason, a step that
 * refuses, says not now, panics or meets the deadline, a run that judged nothing refused, verify's named steps, where
 * the report goes, Begin's commit, base and build, a project that needs a base build, and release's dry run; and to
 * what a person sees beside the report: help that says the steps in the order they run, a step's half line that
 * can't hide the next frame, a project whose declaration can't be told apart refused, the variables and flags a step
 * reads, a failure said on standard error with its rerun and the root taken out, a step cut off by the deadline that
 * writes nothing more, a landing a skipped step holds back, and explain saying a report in plain words; and to the
 * candidate's tree: copied once, read-only, outside the checkout and shared by every step that asks, the checkout itself
 * with no candidate, a tree that can't be copied refused even when the step catches it, and the run's scratch removed.
 */

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { createTrackedPromise } from '@nexus/source/coordination/TrackedPromise';
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import { StewardCommandNotNow } from '@nexus/source/steward/commands/StewardCommandNotNow';
import type { ProjectInterface, StepInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import { StewardCommandRefuse } from '@nexus/source/steward/commands/StewardCommandRefuse';
import { StewardCommandStepEnded } from '@nexus/source/steward/commands/StewardCommandStepEnded';
import type { StepRunType } from '@nexus/source/steward/tests/StewardTestCommandExamples';
import {
    ExampleBase,
    ExampleCandidate,
    ExampleLandingTree,
    landingProject,
    partedProject,
    PublishedArtifact,
    quietlessProject,
    ReleasedArtifact,
    releasingProject,
    singleTestsProject,
    SingleTestsReport,
} from '@nexus/source/steward/tests/StewardTestCommandExamples';
import {
    bytesOf,
    readRunFile,
    readRunLog,
    reportOf,
    runCommand,
    stepOf,
    untilAborted,
    verifyProject,
    within,
} from '@nexus/source/steward/tests/StewardTestCommandSupport';
import type { ReportJsonType } from '@nexus/source/steward/tests/StewardTestReportJson';
import {
    beginJson,
    endedJson,
    endJson,
    endReasonApart,
    failureJson,
    filesUnder,
    holdsFrames,
    notAskedJson,
    reportJsonInFile,
    reportJsonOf,
    skippedJson,
    startedJson,
} from '@nexus/source/steward/tests/StewardTestReportJson';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import type { TestManualClock } from '@nexus/source/testing/TestManualClock';
import type { TreeEntryFixtureInterface } from '@nexus/source/version-control/tests/GitFixtures';
import {
    commitTextOfTree,
    ExampleBaseA,
    layCheckout,
    treeText,
    writeLoose,
} from '@nexus/source/version-control/tests/GitFixtures';

const scratch = new Scratch('steward-run-');

Test.afterAll(function() {
    scratch.remove();
});

// The names of what is directly in directory, sorted.
function entryNames(directory: string): string[] {
    return requireSuccessOutcome(Directory.list(directory)).entries.map((entry) => entry.name);
}

// A project holding verify and measure that declares a toolchain, an input, a metric and an event; its Reader step
// records a Failure with every field a person reads, then throws. Given a clock, Tests and Compile each move it half a
// second, so a report of the run has seconds to say.
function explainedProject(clock?: TestManualClock): ProjectInterface {
    const halfASecond = function(): Promise<undefined> {
        clock?.advance(500);
        return Promise.resolve(undefined);
    };
    return {
        name: 'example',
        toolchains: new Map([['node', '24.14.1']]),
        inputs: ['EXAMPLE_ROOT'],
        metrics: [{ name: 'build', unit: 's', better: 'Lower' }],
        events: [{ name: 'BlockBuilt', fields: [{ name: 'block', type: 'String' }] }],
        verify: {
            steps: [
                stepOf('Tests', 'Test', halfASecond),
                { ...stepOf('Compile', 'Build', halfASecond), description: 'builds every package' },
                stepOf('Reader', 'Test', async function(context: StewardCommandContext) {
                    context.failure({
                        test: 'reads a frame',
                        file: 'reader/Reader.test.ts',
                        line: 40,
                        message: 'a frame was misread',
                        lines: ['want 3 objects', 'got 2'],
                        rerun: 'vitest run reader/Reader.test.ts -t "reads a frame"',
                    });
                    throw new Error('a test failed');
                }),
            ],
        },
        measure: { steps: [stepOf('Speed', 'Measure')] },
    };
}

// A step that asks to land ExampleLandingTree.
function stampStep(): StepInterface {
    return stepOf('Stamp', 'Build', async function(context: StewardCommandContext) {
        context.landing(ExampleLandingTree, 'Stamp the version');
        return undefined;
    });
}

Test.group('help', function() {
    // A command's help lists its steps in the order they run, each with its description lined up, as explain says them,
    // the library's FirstParent among them, and runs nothing and writes no report.
    Test.case('says the steps in the order they run', async function() {
        const journal: string[] = [];
        const project = explainedProject();
        const watched: ProjectInterface = {
            ...project,
            verify: {
                steps: (project.verify?.steps ?? []).map(function(step: StepInterface) {
                    return {
                        ...step,
                        run: stepOf(step.name, step.phase, step.run, function(name) {
                            journal.push(name);
                        }).run,
                    };
                }),
            },
        };
        const ran = await runCommand(watched, { arguments: ['verify', '--help'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.contains(
            ran.standardOutput,
            "Steps, in order:\n  Preflight  FirstParent  the library's own step, run on Land or Proof with STEWARD_BASE set and on no other run: the candidate's first parent is that base\n" +
                '  Build      Compile      builds every package\n  Test       Tests\n  Test       Reader\n',
        );
        Assert.doesNotContain(ran.standardOutput, 'steward-report');
        Assert.equal(journal, []);
    });

    // Verify alone takes --step, so its help says it, given a step's name, and measure's doesn't.
    Test.case('says --step on verify alone', async function() {
        const verified = await runCommand(explainedProject(), {
            arguments: ['verify', '--help'],
            directory: scratch.directory(),
        });
        Assert.equal(verified.exit, 0);
        Assert.contains(verified.standardOutput, '  --step <name>   ');
        const measured = await runCommand(explainedProject(), {
            arguments: ['measure', '--help'],
            directory: scratch.directory(),
        });
        Assert.equal(measured.exit, 0);
        Assert.doesNotContain(measured.standardOutput, '--step');
    });
});

Test.group('standard output', function() {
    // A frame is found only at the start of a line, so a step's half line is ended before the next frame rather than
    // hiding it.
    Test.case("a step's half line doesn't hide the next frame", async function() {
        const project = verifyProject(
            stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                context.standardOutput.write(bytesOf('running, no newline yet'));
                context.count('tests', 12);
                return undefined;
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportOf(ran), [
            'Begin Verify',
            'Started Tests',
            'Count tests 12',
            'Ended Tests Passed',
            'End Passed',
        ]);
        Assert.contains(ran.standardOutput, 'running, no newline yet\n');
    });
});

// A project refused for its declaration: its project, built around note so a journal shows whether any step ran, and
// what standard error says of it.
interface RefusedDeclarationRowInterface {
    readonly name: string;
    readonly project: (note: (name: string) => void) => ProjectInterface;
    readonly says: string;
}

Test.group('a project refused for its declaration', function() {
    // A project whose steps a report couldn't tell apart, or whose flags a person couldn't call, is refused before any
    // step runs, saying why.
    Test.table<RefusedDeclarationRowInterface>(
        'refuses before any step',
        [
            {
                name: 'two steps of one name',
                project: (note) =>
                    verifyProject(stepOf('Tests', 'Test', undefined, note), stepOf('Tests', 'Build', undefined, note)),
                says: 'two steps "Tests"',
            },
            {
                name: 'a step with no name',
                project: (note) => verifyProject(stepOf('', 'Test', undefined, note)),
                says: 'step 1 has no name',
            },
            {
                name: 'a flag every command takes',
                project: (note) => ({
                    name: 'example',
                    verify: {
                        steps: [stepOf('Tests', 'Test', undefined, note)],
                        flags: [{ name: 'report', takesValue: true, help: 'mine' }],
                    },
                }),
                says: '--report is taken',
            },
            {
                name: 'a malformed flag',
                project: (note) => ({
                    name: 'example',
                    verify: {
                        steps: [stepOf('Tests', 'Test', undefined, note)],
                        flags: [{ name: '--Quick', takesValue: false, help: 'quick' }],
                    },
                }),
                says: "isn't a flag's name",
            },
            {
                name: 'a flag named twice',
                project: (note) => ({
                    name: 'example',
                    verify: {
                        steps: [stepOf('Tests', 'Test', undefined, note)],
                        flags: [
                            { name: 'quick', takesValue: false, help: 'quick' },
                            { name: 'quick', takesValue: true, help: 'again' },
                        ],
                    },
                }),
                says: '--quick is taken',
            },
            {
                name: "a flag named as verify's own --step",
                project: (note) => ({
                    name: 'example',
                    verify: {
                        steps: [stepOf('Tests', 'Test', undefined, note)],
                        flags: [{ name: 'step', takesValue: true, help: 'mine' }],
                    },
                }),
                says: '--step is taken',
            },
        ],
        async function(_, row) {
            const journal: string[] = [];
            const project = row.project(function(name) {
                journal.push(name);
            });
            const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
            Assert.equal(ran.exit, 2);
            Assert.contains(ran.standardError, row.says);
            Assert.equal(reportOf(ran), ['Begin Verify', 'End Refused']);
            Assert.equal(journal, []);
        },
    );

    // Release's own flags are taken on release, so a project's release flag can't reuse them.
    Test.case("a release flag named as release's own", async function() {
        const project: ProjectInterface = {
            name: 'example',
            release: {
                steps: [stepOf('Package', 'Package')],
                flags: [{ name: 'dry-run', takesValue: false, help: 'mine' }],
            },
        };
        const ran = await runCommand(project, {
            arguments: ['release', '--version', '1.2.0'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 2);
        Assert.contains(ran.standardError, '--dry-run is taken');
    });
});

Test.group('what a step reads', function() {
    // A step reads its command's flags and the variables the project declares, one declared and unset as undefined; a
    // variable the project doesn't declare throws, failing the step, since the declaration would mislead.
    Test.case('flags and declared variables', async function() {
        const seen = createTrackedPromise<string>();
        const project: ProjectInterface = {
            name: 'example',
            inputs: ['EXAMPLE_ROOT', 'EXAMPLE_UNSET'],
            verify: {
                flags: [
                    { name: 'quick', takesValue: false, help: 'the quick tier' },
                    { name: 'shard', takesValue: true, help: 'which shard to run' },
                    { name: 'slow', takesValue: false, help: 'the slow tier' },
                ],
                steps: [
                    stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                        seen.resolve(
                            [
                                context.flag('shard'),
                                context.flag('quick'),
                                context.flag('slow'),
                                context.variable('EXAMPLE_ROOT'),
                                context.variable('EXAMPLE_UNSET'),
                            ]
                                .map((value) => (value === undefined ? 'undefined' : JSON.stringify(value)))
                                .join(' '),
                        );
                        return undefined;
                    }),
                    stepOf('Undeclared', 'Test', async function(context: StewardCommandContext) {
                        context.variable('HOME');
                        return undefined;
                    }),
                ],
            },
        };
        const ran = await runCommand(project, {
            arguments: ['verify', '--shard', '3', '--quick'],
            directory: scratch.directory(),
            variables: new Map([
                ['EXAMPLE_ROOT', 'toolchains/example'],
                ['HOME', 'elsewhere'],
            ]),
        });
        Assert.equal(ran.exit, 1);
        Assert.equal(await seen.promise, '"3" "" undefined "toolchains/example" undefined');
        Assert.equal(reportOf(ran), [
            'Begin Verify',
            'Started Tests',
            'Ended Tests Passed',
            'Started Undeclared',
            "Failure Undeclared: the step reads the variable HOME, which the project doesn't declare in its inputs",
            'Ended Undeclared Failed',
            'End Failed',
        ]);
    });
});

Test.group('a landing asked for', function() {
    // A run that asked for a landing in which a step was skipped lands nothing and fails, saying which step, rather than
    // leave the runner to land the candidate without the tree its project asked for. Whichever step skipped, before
    // the step that asked or after it, the steward says so itself, never only through the writer refusing the Landing.
    Test.table<{ readonly name: string; readonly phase: 'Prepare' | 'Test' }>(
        'fails with a step skipped',
        [
            { name: 'in Prepare', phase: 'Prepare' },
            { name: 'in Test', phase: 'Test' },
        ],
        async function(_, row) {
            const skipped = stepOf('Display', row.phase, async function(context: StewardCommandContext) {
                throw context.skip('this machine has no display');
            });
            const ran = await runCommand(verifyProject(stampStep(), skipped, stepOf('Tests', 'Test')), {
                arguments: ['verify'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_EVENT', 'Land']]),
            });
            Assert.equal(ran.exit, 1);
            Assert.contains(
                ran.standardError,
                'a step asked for a landing, and Display was skipped, so nothing can land',
            );
            Assert.true(!reportOf(ran).some((said) => said.startsWith('Landing')), ran.standardOutput);
        },
    );
});

Test.group('a failure', function() {
    // A Failure is said on standard error too, with the command that reruns it, since a terminal keeps the report
    // back; a step that records one fails even when it returns, and gets no second Failure.
    Test.case('is said on standard error with its rerun', async function() {
        const project = verifyProject(
            stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                context.failure({ message: 'reads a frame failed', rerun: 'vitest run reader -t "reads a frame"' });
                return undefined;
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportOf(ran), [
            'Begin Verify',
            'Started Tests',
            'Failure Tests: reads a frame failed',
            'Ended Tests Failed',
            'End Failed',
        ]);
        Assert.contains(
            ran.standardError,
            'steward verify: Tests failed: reads a frame failed\n  rerun it alone: vitest run reader -t "reads a frame"\n',
        );
    });

    // The project's root is taken out of every text a step builds itself, in the report and on standard error alike,
    // not only out of an error it throws.
    Test.case("holds no path of the project's root", async function() {
        const directory = scratch.directory();
        const project = verifyProject(
            stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                context.unit({ name: `${context.workingDirectory}/reader`, outcome: 'Failed', seconds: 1 });
                context.failure({
                    where: `${context.workingDirectory}/reader`,
                    message: `reads a frame failed in ${context.workingDirectory}/reader/Reader.test.ts`,
                    lines: [
                        `${context.workingDirectory}/reader/Reader.test.ts:40: misread`,
                        `cd ${context.workingDirectory}`,
                    ],
                    rerun: `vitest run --root ${context.workingDirectory}/reader`,
                });
                return undefined;
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory });
        Assert.equal(ran.exit, 1);
        const objects = readRunLog(ran).objects.map((read) => read.object);
        const unit = objects[2];
        const failure = objects[3];
        if(unit?.type !== 'UnitEnded' || failure?.type !== 'Failure') {
            throw new Error(`the report holds ${String(unit?.type)} and ${String(failure?.type)}`);
        }
        Assert.equal(unit.name, 'reader');
        Assert.equal(failure.where, 'reader');
        Assert.equal(failure.message, 'reads a frame failed in reader/Reader.test.ts');
        Assert.equal(failure.lines, ['reader/Reader.test.ts:40: misread', 'cd .']);
        Assert.equal(failure.rerun, 'vitest run --root reader');
        Assert.contains(ran.standardError, 'Tests failed: reads a frame failed in reader/Reader.test.ts');
        Assert.contains(ran.standardError, 'rerun it alone: vitest run --root reader');
        Assert.doesNotContain(ran.standardError, directory);
    });

    // A step that throws with nothing to say still has its Failure say something, and a thrown value that isn't an
    // Error is said as text.
    Test.table<{ readonly name: string; readonly thrown: unknown; readonly message: string }>(
        'says something for what a step throws',
        [
            { name: 'an Error with no message', thrown: new Error(''), message: 'the step failed and gave no reason' },
            { name: 'a thrown text', thrown: 'an index out of range', message: 'an index out of range' },
        ],
        async function(_, row) {
            const project = verifyProject(
                stepOf('Tests', 'Test', async function() {
                    throw row.thrown;
                }),
                stepOf('Speed', 'Measure'),
            );
            const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
            Assert.equal(ran.exit, 1);
            Assert.equal(reportOf(ran), [
                'Begin Verify',
                'Started Tests',
                `Failure Tests: ${row.message}`,
                'Ended Tests Failed',
                'Ended Speed Skipped',
                'End Failed',
            ]);
        },
    );
});

Test.group('the deadline', function() {
    // A step that never listens to its signal is cut off at the deadline, which the run doesn't wait for; a write it
    // makes afterwards throws StewardCommandStepEnded, since it would belong to no open step. The deadline passes only
    // once Tests has begun, when the test moves the clock past it, so a busy machine can't spend it before Tests starts
    // and leave a different run.
    Test.case('closes a step that ignores it to writing', async function(testContext) {
        const released = createTrackedPromise<undefined>();
        const lateWrite = createTrackedPromise<unknown>();
        const project: ProjectInterface = {
            name: 'example',
            verify: {
                deadlineMilliseconds: 20,
                steps: [
                    stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                        testContext.clock.advance(20);
                        await released.promise;
                        try {
                            context.count('late', 1);
                            lateWrite.resolve(undefined);
                        }
                        catch(error) {
                            lateWrite.resolve(error);
                        }
                        return undefined;
                    }),
                    stepOf('Speed', 'Measure'),
                ],
            },
        };
        const ran = await within(
            runCommand(project, { arguments: ['verify'], directory: scratch.directory(), clock: testContext.clock }),
            'the run ended',
        );
        released.resolve(undefined);
        Assert.equal(ran.exit, 124);
        Assert.equal(reportOf(ran), [
            'Begin Verify',
            'Started Tests',
            "Failure Tests: the command's deadline of 20ms passed while this step ran",
            'Ended Tests Failed',
            'Ended Speed Skipped',
            'End TimedOut',
        ]);
        const late = await within(lateWrite.promise, 'the late write answered');
        Assert.instanceOf(late, StewardCommandStepEnded, `the late write answered ${String(late)}`);
    });
});

Test.group('declarations a step writes against', function() {
    // A metric or an event is taken only as the project declares it: its name, its unit and direction, its fields and
    // their types. One that doesn't match throws and is never written.
    Test.case('metrics and events', async function() {
        const answers: string[] = [];
        const attempt = function(write: () => void): void {
            try {
                write();
                answers.push('taken');
            }
            catch(error) {
                answers.push(error instanceof Error ? error.message : String(error));
            }
        };
        const project: ProjectInterface = {
            name: 'example',
            metrics: [{ name: 'build', unit: 's', better: 'Lower' }],
            events: [{ name: 'BlockBuilt', fields: [{ name: 'block', type: 'String' }] }],
            measure: {
                steps: [
                    stepOf('Speed', 'Measure', async function(context: StewardCommandContext) {
                        attempt(function() {
                            context.metric({
                                name: 'build',
                                value: 41.2,
                                unit: 's',
                                better: 'Lower',
                                measured: 'Measured',
                            });
                        });
                        attempt(function() {
                            context.metric({ name: 'tests', unit: 's', better: 'Lower', measured: 'Unchanged' });
                        });
                        attempt(function() {
                            context.metric({ name: 'build', unit: 'ms', better: 'Lower', measured: 'NotQuiet' });
                        });
                        attempt(function() {
                            context.event({ name: 'BlockBuilt', fields: [{ name: 'block', value: 'stage3' }] });
                        });
                        attempt(function() {
                            context.event({ name: 'BlockBuilt', fields: [{ name: 'block', value: 3 }] });
                        });
                        attempt(function() {
                            context.event({ name: 'BlockLost', fields: [] });
                        });
                        return undefined;
                    }),
                ],
            },
        };
        const ran = await runCommand(project, { arguments: ['measure'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(answers, [
            'taken',
            'steward: the metric "tests" isn\'t one the project declares',
            'steward: the metric "build" is declared in s, Lower is better, and was given in ms, Lower is better',
            'taken',
            "steward: the event BlockBuilt's field block is declared String",
            'steward: the event "BlockLost" isn\'t one the project declares',
        ]);
        Assert.equal(reportOf(ran), [
            'Begin Measure',
            'Started Speed',
            'Metric build',
            'Event BlockBuilt',
            'Ended Speed Passed',
            'End Passed',
        ]);
    });

    // A generated file is written only by generate, and only under the project's root.
    Test.case('generated files stay under the root and on generate', async function() {
        const answers: string[] = [];
        const attempt = function(write: () => void): void {
            try {
                write();
                answers.push('taken');
            }
            catch(error) {
                answers.push(error instanceof Error ? error.message : String(error));
            }
        };
        const directory = scratch.directory();
        const project: ProjectInterface = {
            name: 'example',
            generate: {
                steps: [
                    stepOf('Tables', 'Build', async function(context: StewardCommandContext) {
                        attempt(function() {
                            context.generated('../outside.txt', 'x');
                        });
                        attempt(function() {
                            context.generated('/outside.txt', 'x');
                        });
                        return undefined;
                    }),
                ],
            },
            verify: {
                steps: [
                    stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                        attempt(function() {
                            context.generated('inside.txt', 'x');
                        });
                        return undefined;
                    }),
                ],
            },
        };
        Assert.equal((await runCommand(project, { arguments: ['generate'], directory })).exit, 0);
        Assert.equal((await runCommand(project, { arguments: ['verify'], directory })).exit, 0);
        Assert.equal(
            answers.map((answer) => answer.slice(0, 40)),
            [
                "steward: a generated file's path is rela",
                "steward: a generated file's path is rela",
                'steward: only generate writes generated ',
            ],
        );
        Assert.equal(entryNames(directory), []);
    });
});

Test.group('explain of a report', function() {
    // Explain says a report in plain words, from a file or from a log among a runner's other lines: what ran, what
    // failed and why with the command that reruns it, and what wasn't judged. Its own report holds the declaration.
    Test.table(
        'reads a report',
        [
            { name: 'in a File', form: 'File' },
            { name: 'in a Log', form: 'Log' },
        ],
        async function(testContext, row) {
            const directory = scratch.directory();
            const failed = await runCommand(explainedProject(testContext.clock), {
                arguments: row.form === 'File' ? ['verify', '--report', 'run.jsonl'] : ['verify'],
                directory,
                clock: testContext.clock,
            });
            Assert.equal(failed.exit, 1);
            if(row.form === 'File') {
                Assert.doesNotContain(failed.standardOutput, 'steward-report');
                readRunFile(NodePath.join(directory, 'run.jsonl'), failed.exit);
            }
            else {
                Assert.succeeded(
                    File.write(NodePath.join(directory, 'run.log'), `runner: starting\n${failed.standardOutput}`),
                );
            }
            const explained = await runCommand(explainedProject(), {
                arguments: ['explain', row.form === 'File' ? 'run.jsonl' : 'run.log'],
                directory,
            });
            Assert.equal(explained.exit, 0);
            Assert.equal(reportOf(explained), ['Begin Explain', 'Declaration', 'End Passed']);
            for(const words of [
                'Verify of example: Failed',
                'Compile (Build): Passed in 0.5s',
                'Tests (Test): Passed in 0.5s',
                'Reader (Test): Failed',
                '  Reader: a frame was misread\n',
                '    test reads a frame\n',
                '    at reader/Reader.test.ts:40\n',
                '    | want 3 objects\n    | got 2\n',
                '    rerun it alone: vitest run reader/Reader.test.ts -t "reads a frame"\n',
            ]) {
                Assert.contains(explained.standardOutput, words);
            }
        },
    );

    // A report that doesn't read, or can't be read, is refused, exit 2, saying why in plain words and naming it by the
    // path given, never by the machine's own path; explain's own report still declares the project.
    Test.table(
        'refuses a report that does not read',
        [
            {
                name: 'cut.log',
                path: 'cut.log',
                says: 'the log ended with no end line, so the report was cut off (EndLineMissing',
            },
            { name: 'garbage.json', path: 'garbage.json', says: 'FieldMissing, object 1, field format' },
            { name: 'absent.jsonl', path: 'absent.jsonl', says: 'The report "absent.jsonl" can\'t be read' },
        ],
        async function(_, given) {
            const directory = scratch.directory();
            Assert.succeeded(
                File.write(
                    NodePath.join(directory, 'cut.log'),
                    'steward-report: 1 1/1 eyJ0eXBlIjoiQmVnaW4iLCJmb3JtYXQiOiJTdGV3YXJkUmVwb3J0IiwidmVyc2lvbiI6MSwiY29tbWFuZCI6IlZlcmlmeSIsInByb2plY3QiOiJleGFtcGxlIn0=\n',
                ),
            );
            Assert.succeeded(File.write(NodePath.join(directory, 'garbage.json'), '{"type":"Begin"}\n'));
            const ran = await runCommand(explainedProject(), { arguments: ['explain', given.path], directory });
            Assert.equal(ran.exit, 2);
            Assert.contains(ran.standardOutput, given.says);
            Assert.doesNotContain(ran.standardOutput, directory);
            Assert.equal(reportOf(ran), ['Begin Explain', 'Declaration', 'End Refused']);
        },
    );
});

// A project whose steward must be built from the base: singleTestsProject, saying so.
function baseBuiltProject(): ProjectInterface {
    return { ...singleTestsProject(), builtFrom: 'Base' };
}

// The report partedProject's verify of Format and Tests writes, in whichever order the two were named.
const partedReport: readonly ReportJsonType[] = [
    beginJson('Verify', { steps: ['Format', 'Tests'] }),
    startedJson('Format', 'Preflight'),
    endedJson('Format', 'Preflight', 'Passed'),
    notAskedJson('Compile', 'Build'),
    notAskedJson('Lint', 'Check'),
    startedJson('Tests', 'Test'),
    endedJson('Tests', 'Test', 'Passed'),
    endJson('Passed'),
];

// A verify that lands, measuring last: a step that asks to land, tests, and a measurement, Speed, that does what
// measurement says.
function measuringLandProject(measurement: StepRunType): ProjectInterface {
    return verifyProject(stampStep(), stepOf('Tests', 'Test'), stepOf('Speed', 'Measure', measurement));
}

// The message an object of a report holds, empty when it holds none, so a case can hold a message the contract
// leaves open to what it must name, then the object whole with the message it read.
function messageOf(object: ReportJsonType | undefined): string {
    const message = object?.message;
    return typeof message === 'string' ? message : '';
}

// From here on, a run that judged nothing gives End a reason, and a Failure the steward writes itself gives a message,
// in words the contract leaves to the implementation, so each case holds them only to what they must name.
Test.group('steps, their order, and the exit each outcome names', function() {
    // The first failed step ends the command with its Failure, every later step is Skipped unrun, and a Measure step
    // declared first is never measured, exit 1.
    Test.case('fails fast', async function() {
        const project = verifyProject(
            stepOf('Speed', 'Measure'),
            stepOf('Tests', 'Test'),
            stepOf('Compile', 'Build', async function() {
                throw new Error('source/main.go:3: undefined: reader');
            }),
            stepOf('Format', 'Preflight'),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify'),
            startedJson('Format', 'Preflight'),
            endedJson('Format', 'Preflight', 'Passed'),
            startedJson('Compile', 'Build'),
            failureJson('Compile', 'source/main.go:3: undefined: reader'),
            endedJson('Compile', 'Build', 'Failed'),
            skippedJson('Tests', 'Test', 'after the run failed at Compile'),
            skippedJson('Speed', 'Measure', 'after the run failed at Compile'),
            endJson('Failed'),
        ]);
    });

    // Steps run in the contract's phase order whatever order they were declared in, the declared order kept within a
    // phase, and Measure after every step that judges the change.
    Test.case('runs steps in phase order', async function() {
        const project = verifyProject(
            stepOf('Speed', 'Measure'),
            stepOf('Tests', 'Test'),
            stepOf('Vet', 'Check'),
            stepOf('Compile', 'Build'),
            stepOf('Lint', 'Check'),
            stepOf('Format', 'Preflight'),
            stepOf('Toolchain', 'Prepare'),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify'),
            startedJson('Toolchain', 'Prepare'),
            endedJson('Toolchain', 'Prepare', 'Passed'),
            startedJson('Format', 'Preflight'),
            endedJson('Format', 'Preflight', 'Passed'),
            startedJson('Compile', 'Build'),
            endedJson('Compile', 'Build', 'Passed'),
            startedJson('Vet', 'Check'),
            endedJson('Vet', 'Check', 'Passed'),
            startedJson('Lint', 'Check'),
            endedJson('Lint', 'Check', 'Passed'),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            startedJson('Speed', 'Measure'),
            endedJson('Speed', 'Measure', 'Passed'),
            endJson('Passed'),
        ]);
    });

    // A step that refuses judged nothing: it and every later step are Skipped, and the run ends Refused with a reason,
    // exit 2.
    Test.case('ends refused when a step refuses', async function() {
        const project = verifyProject(
            stepOf('Toolchain', 'Prepare', async function() {
                throw new StewardCommandRefuse("go 1.27 isn't installed");
            }),
            stepOf('Tests', 'Test'),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson('Verify'),
            startedJson('Toolchain', 'Prepare'),
            endedJson('Toolchain', 'Prepare', 'Skipped'),
            endedJson('Tests', 'Test', 'Skipped'),
            endJson('Refused'),
        ]);
        Assert.matches(report.reason, /refused by Toolchain: go 1\.27 isn't installed/u);
    });

    // A step that says not now judged nothing: it and every later step are Skipped, and the run ends NotNow with a
    // reason, exit 75.
    Test.case('ends not now when a step says not now', async function() {
        const ran = await runCommand(quietlessProject(), { arguments: ['measure'], directory: scratch.directory() });
        Assert.equal(ran.exit, 75);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson('Measure'),
            startedJson('Quiet', 'Preflight'),
            endedJson('Quiet', 'Preflight', 'Skipped'),
            endedJson('Speed', 'Measure', 'Skipped'),
            endJson('NotNow'),
        ]);
        Assert.matches(report.reason, /not now, said Quiet: the machine isn't quiet/u);
    });

    // A step that crashes the steward's own code is Failed with a Failure holding what the crash said, later steps
    // Skipped, and the report still ends, exit 1.
    Test.case('fails a step that panics', async function() {
        const project = verifyProject(
            stepOf('Tests', 'Test', async function() {
                throw new Error('an index out of range');
            }),
            stepOf('Speed', 'Measure'),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 1);
        const objects = reportJsonOf(ran);
        const message = messageOf(objects[2]);
        Assert.matches(message, /an index out of range/u);
        Assert.equal(objects, [
            beginJson('Verify'),
            startedJson('Tests', 'Test'),
            failureJson('Tests', message),
            endedJson('Tests', 'Test', 'Failed'),
            skippedJson('Speed', 'Measure', 'after the run failed at Tests'),
            endJson('Failed'),
        ]);
    });

    // The step running when the command's deadline passes is Failed with a Failure naming the deadline, later steps
    // Skipped, and the run ends TimedOut with a reason, exit 124. The deadline passes only once Tests has begun, when
    // the test moves the clock past it, so a busy machine can't spend it before Tests starts and leave a different run.
    Test.case('times out at the deadline', async function(testContext) {
        const project: ProjectInterface = {
            name: 'example',
            verify: {
                deadlineMilliseconds: 50,
                steps: [
                    stepOf('Tests', 'Test', async function(context) {
                        const aborted = untilAborted(context.signal);
                        testContext.clock.advance(50);
                        await aborted;
                        throw new Error('the deadline passed');
                    }),
                    stepOf('Speed', 'Measure'),
                ],
            },
        };
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            clock: testContext.clock,
        });
        Assert.equal(ran.exit, 124);
        const report = endReasonApart(reportJsonOf(ran));
        const message = messageOf(report.objects[2]);
        Assert.matches(message, /deadline of 50ms passed/u);
        // Tests and the run each took the 50ms the test moved the clock by.
        Assert.equal(report.objects, [
            beginJson('Verify'),
            startedJson('Tests', 'Test'),
            failureJson('Tests', message),
            { ...endedJson('Tests', 'Test', 'Failed'), seconds: 0.05 },
            skippedJson('Speed', 'Measure', 'after the run failed at Tests'),
            { ...endJson('TimedOut'), seconds: 0.05 },
        ]);
        Assert.matches(report.reason, /the deadline of 50ms passed during Tests/u);
    });

    // A step whose verdict was replayed from a kept one is Replayed, which counts as passed.
    Test.case('records replayed steps', async function() {
        const project = verifyProject(
            stepOf('Lint', 'Check', async () => 'Replayed'),
            stepOf('Tests', 'Test', async () => 'Replayed'),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify'),
            startedJson('Lint', 'Check'),
            endedJson('Lint', 'Check', 'Replayed'),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Replayed'),
            endJson('Passed'),
        ]);
    });

    // A Failure says why a step failed, so a step that recorded one is Failed though it went on to finish, with no
    // second Failure, exit 1.
    Test.case('fails a step that recorded a failure', async function() {
        const project = verifyProject(
            stepOf('Tests', 'Test', async function(context) {
                context.failure({
                    where: 'reader',
                    test: 'TestReader',
                    file: 'reader/reader_test.go',
                    line: 40,
                    message: 'a frame was misread',
                    lines: ['want 3 objects', 'got 2'],
                    rerun: 'go test ./reader -run TestReader',
                });
                return undefined;
            }),
            stepOf('Speed', 'Measure'),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify'),
            startedJson('Tests', 'Test'),
            {
                type: 'Failure',
                step: 'Tests',
                where: 'reader',
                test: 'TestReader',
                file: 'reader/reader_test.go',
                line: 40,
                message: 'a frame was misread',
                lines: ['want 3 objects', 'got 2'],
                rerun: 'go test ./reader -run TestReader',
            },
            endedJson('Tests', 'Test', 'Failed'),
            skippedJson('Speed', 'Measure', 'after the run failed at Tests'),
            endJson('Failed'),
        ]);
    });
});

Test.group('where the report goes', function() {
    // --report Log prints the report framed on standard output, even to a terminal.
    Test.case('writes the report to the log', async function() {
        const ran = await runCommand(singleTestsProject(), {
            arguments: ['verify', '--report', 'Log'],
            directory: scratch.directory(),
            terminal: true,
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), SingleTestsReport);
    });

    // --report with a path writes the report as plain lines to that file, and frames nothing.
    Test.case('writes the report to a file', async function() {
        const ran = await runCommand(singleTestsProject(), {
            arguments: ['verify', '--report', 'run.jsonl'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonInFile(ran, 'run.jsonl'), SingleTestsReport);
        Assert.false(holdsFrames(ran.standardOutput));
    });

    // With no --report and a terminal on standard output, the report is kept back, and written to no file.
    Test.case('keeps the report from a terminal', async function() {
        const directory = scratch.directory();
        const ran = await runCommand(singleTestsProject(), { arguments: ['verify'], directory, terminal: true });
        Assert.equal(ran.exit, 0);
        Assert.false(holdsFrames(ran.standardOutput));
        Assert.equal(filesUnder(directory), {});
    });

    // With no --report and no terminal on standard output, the report is printed framed.
    Test.case('frames the report off a terminal', async function() {
        const ran = await runCommand(singleTestsProject(), { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), SingleTestsReport);
    });
});

Test.group('events', function() {
    // A Fill event judges the base and measures nothing: its Measure step is Skipped unrun, and the run passes.
    Test.case('skips measure on fill', async function() {
        const project = verifyProject(
            stepOf('Speed', 'Measure', async function() {
                throw new Error('a fill measured');
            }),
            stepOf('Tests', 'Test'),
        );
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_EVENT', 'Fill']]),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { event: 'Fill' }),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            endedJson('Speed', 'Measure', 'Skipped'),
            endJson('Passed'),
        ]);
    });
});

Test.group('release', function() {
    // release --dry-run, its version named, does every step but Publish, recorded Skipped, and passes with the
    // artifacts it packaged.
    Test.case('releases without publishing on a dry run', async function() {
        const ran = await runCommand(releasingProject(), {
            arguments: ['release', '--version', '1.2.0', '--dry-run'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Release'),
            startedJson('Version', 'Preflight'),
            endedJson('Version', 'Preflight', 'Passed'),
            startedJson('Compile', 'Build'),
            endedJson('Compile', 'Build', 'Passed'),
            startedJson('Package', 'Package'),
            ReleasedArtifact,
            endedJson('Package', 'Package', 'Passed'),
            endedJson('Publish', 'Publish', 'Skipped'),
            endJson('Passed'),
        ]);
    });

    // release with its version named packages an artifact and publishes it, saying where.
    Test.case('releases and publishes', async function() {
        const ran = await runCommand(releasingProject(), {
            arguments: ['release', '--version=1.2.0'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Release'),
            startedJson('Version', 'Preflight'),
            endedJson('Version', 'Preflight', 'Passed'),
            startedJson('Compile', 'Build'),
            endedJson('Compile', 'Build', 'Passed'),
            startedJson('Package', 'Package'),
            ReleasedArtifact,
            endedJson('Package', 'Package', 'Passed'),
            startedJson('Publish', 'Publish'),
            PublishedArtifact,
            endedJson('Publish', 'Publish', 'Passed'),
            endJson('Passed'),
        ]);
    });

    // How a version names its commit is the project's, so its own Preflight step checks it, and a failure there
    // publishes nothing, exit 1.
    Test.case('stops a release whose commit is not the versions', async function() {
        const project = releasingProject(async function() {
            throw new Error('1.2.0 names another commit');
        });
        const ran = await runCommand(project, {
            arguments: ['release', '--version', '1.2.0'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Release'),
            startedJson('Version', 'Preflight'),
            failureJson('Version', '1.2.0 names another commit'),
            endedJson('Version', 'Preflight', 'Failed'),
            skippedJson('Compile', 'Build', 'after the run failed at Version'),
            skippedJson('Package', 'Package', 'after the run failed at Version'),
            skippedJson('Publish', 'Publish', 'after the run failed at Version'),
            endJson('Failed'),
        ]);
    });
});

Test.group('the base and the replay', function() {
    // With STEWARD_REPLAY None nothing kept is read, so a step that says its verdict was replayed fails with a Failure,
    // exit 1.
    Test.case('fails a replay when nothing kept is read', async function() {
        const ran = await runCommand(verifyProject(stepOf('Tests', 'Test', async () => 'Replayed')), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_REPLAY', 'None']]),
        });
        Assert.equal(ran.exit, 1);
        const objects = reportJsonOf(ran);
        const message = messageOf(objects[2]);
        Assert.matches(message, /STEWARD_REPLAY is None/u);
        Assert.equal(objects, [
            beginJson('Verify'),
            startedJson('Tests', 'Test'),
            failureJson('Tests', message),
            endedJson('Tests', 'Test', 'Failed'),
            endJson('Failed'),
        ]);
    });
});

Test.group("begin's commit", function() {
    // Begin names the commit judged: STEWARD_CANDIDATE when the runner sets it.
    Test.case('names the candidate in begin', async function() {
        const ran = await runCommand(singleTestsProject(), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_CANDIDATE', ExampleCandidate]]),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { commit: ExampleCandidate, builtFrom: ExampleCandidate }),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            endJson('Passed'),
        ]);
    });
});

Test.group('a steward built from the base', function() {
    // A steward built from the base names the base and, as the commit it was built from, the base again in Begin,
    // beside the commit it judged.
    Test.case('names the base and the build in begin', async function() {
        const ran = await runCommand(singleTestsProject(), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([
                ['STEWARD_BUILT_FROM', 'Base'],
                ['STEWARD_BASE', ExampleBase],
                ['STEWARD_CANDIDATE', ExampleCandidate],
            ]),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { commit: ExampleCandidate, base: ExampleBase, builtFrom: ExampleBase }),
            ...SingleTestsReport.slice(1),
        ]);
    });

    // A project whose steward must be built from the base runs when the runner built it from the base.
    Test.case('runs a project that needs the base built from the base', async function() {
        const ran = await runCommand(baseBuiltProject(), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([
                ['STEWARD_BUILT_FROM', 'Base'],
                ['STEWARD_BASE', ExampleBase],
                ['STEWARD_CANDIDATE', ExampleCandidate],
            ]),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { commit: ExampleCandidate, base: ExampleBase, builtFrom: ExampleBase }),
            ...SingleTestsReport.slice(1),
        ]);
    });

    // A project whose steward must be built from the base refuses a run built from the candidate, as a runner that lent
    // the job's own value would hand it, before any step, exit 2.
    Test.case('refuses a project that needs the base built from the candidate', async function() {
        const ran = await runCommand(baseBuiltProject(), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([
                ['STEWARD_BUILT_FROM', 'Candidate'],
                ['STEWARD_BASE', ExampleBase],
                ['STEWARD_CANDIDATE', ExampleCandidate],
            ]),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson('Verify', { commit: ExampleCandidate, base: ExampleBase, builtFrom: ExampleCandidate }),
            endJson('Refused'),
        ]);
        Assert.matches(report.reason, /must be built from the base, and STEWARD_BUILT_FROM isn't Base/u);
    });

    // A project whose steward must be built from the base refuses a run with no STEWARD_BUILT_FROM, which means
    // Candidate, before any step, exit 2.
    Test.case('refuses a project that needs the base without a build', async function() {
        const ran = await runCommand(baseBuiltProject(), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([
                ['STEWARD_BASE', ExampleBase],
                ['STEWARD_CANDIDATE', ExampleCandidate],
            ]),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson('Verify', { commit: ExampleCandidate, base: ExampleBase, builtFrom: ExampleCandidate }),
            endJson('Refused'),
        ]);
        Assert.matches(report.reason, /must be built from the base, and STEWARD_BUILT_FROM isn't Base/u);
    });
});

Test.group('running named steps', function() {
    // verify --step runs only the steps named, in phase order, and records every other step Skipped, not asked, in its
    // place; Begin names the steps asked, in the order they ran.
    Test.case('runs named steps alone', async function() {
        const ran = await runCommand(partedProject(), {
            arguments: ['verify', '--step', 'Format', '--step', 'Tests'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), partedReport);
    });

    // Steps named out of phase order still run in phase order, and Begin names them in that order.
    Test.case('runs named steps in phase order', async function() {
        const ran = await runCommand(partedProject(), {
            arguments: ['verify', '--step=Tests', '--step', 'Format'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), partedReport);
    });

    // The first named step that fails ends the run: a later named step is Skipped as any step after a failure is, and a
    // step not asked is still Skipped, not asked, exit 1.
    Test.case('fails fast among named steps', async function() {
        const project = verifyProject(
            stepOf('Tests', 'Test'),
            stepOf('Lint', 'Check'),
            stepOf('Compile', 'Build'),
            stepOf('Format', 'Preflight', async function() {
                throw new Error('main.go is not formatted');
            }),
        );
        const ran = await runCommand(project, {
            arguments: ['verify', '--step', 'Format', '--step', 'Tests'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { steps: ['Format', 'Tests'] }),
            startedJson('Format', 'Preflight'),
            failureJson('Format', 'main.go is not formatted'),
            endedJson('Format', 'Preflight', 'Failed'),
            notAskedJson('Compile', 'Build'),
            notAskedJson('Lint', 'Check'),
            skippedJson('Tests', 'Test', 'after the run failed at Format'),
            endJson('Failed'),
        ]);
    });

    // --step naming a step the verify doesn't hold is refused before any step, exit 2.
    Test.case('refuses a step not held', async function() {
        const ran = await runCommand(partedProject(), {
            arguments: ['verify', '--step', 'Tests', '--step', 'Bench'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
        Assert.matches(report.reason, /--step "Bench" names no step verify holds/u);
    });

    // --step FirstParent is refused on a run where the steward's own step doesn't exist, here a Land with no base, exit
    // 2.
    Test.case('refuses first parent where it does not run', async function() {
        const ran = await runCommand(partedProject(), {
            arguments: ['verify', '--step', 'FirstParent'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_EVENT', 'Land']]),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Verify', { event: 'Land' }), endJson('Refused')]);
        Assert.matches(report.reason, /--step FirstParent names the library's own step, which runs only on Land/u);
    });
});

Test.group('a step skipping itself, and a run whose every step was skipped', function() {
    // A step that skips itself is Skipped with its reason, the next step runs, and a run that judged other steps
    // passes.
    Test.case('goes on after a step skips itself', async function() {
        const project = verifyProject(
            stepOf('Build', 'Build'),
            stepOf('Assemble', 'Package', async function(context) {
                throw context.skip("this run's stage is build");
            }),
            stepOf('Upload', 'Publish'),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify'),
            startedJson('Build', 'Build'),
            endedJson('Build', 'Build', 'Passed'),
            startedJson('Assemble', 'Package'),
            skippedJson('Assemble', 'Package', "this run's stage is build"),
            startedJson('Upload', 'Publish'),
            endedJson('Upload', 'Publish', 'Passed'),
            endJson('Passed'),
        ]);
    });

    // A run in which every step skipped itself judged nothing, so it ends Refused with a reason, exit 2, never Passed.
    Test.case('refuses a run whose every step skipped', async function() {
        const project = verifyProject(
            stepOf('Assemble', 'Package', async function(context) {
                throw context.skip("this run's stage is build");
            }),
            stepOf('Upload', 'Publish', async function(context) {
                throw context.skip("this run's stage is build");
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson('Verify'),
            startedJson('Assemble', 'Package'),
            skippedJson('Assemble', 'Package', "this run's stage is build"),
            startedJson('Upload', 'Publish'),
            skippedJson('Upload', 'Publish', "this run's stage is build"),
            endJson('Refused'),
        ]);
        Assert.matches(report.reason, /every step was skipped, so the run judged nothing/u);
    });

    // Skips count whatever made them: a step that skipped itself and a Measure a Fill skips leave nothing judged, so
    // the run ends Refused, exit 2.
    Test.case('refuses a run that judged nothing on a fill', async function() {
        const project = verifyProject(
            stepOf('Tests', 'Test', async function(context) {
                throw context.skip('this machine runs no tests');
            }),
            stepOf('Speed', 'Measure'),
        );
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_EVENT', 'Fill']]),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson('Verify', { event: 'Fill' }),
            startedJson('Tests', 'Test'),
            skippedJson('Tests', 'Test', 'this machine runs no tests'),
            endedJson('Speed', 'Measure', 'Skipped'),
            endJson('Refused'),
        ]);
        Assert.matches(report.reason, /every step was skipped, so the run judged nothing/u);
    });

    // A writer puts one space in place of each run of control and format characters in a reason, and drops a run at
    // either end.
    Test.case('writes a skip reason on one line', async function() {
        const project = verifyProject(
            stepOf('Build', 'Build'),
            stepOf('Assemble', 'Package', async function(context) {
                throw context.skip("\nthis run's stage\r\n\tis​build‮");
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify'),
            startedJson('Build', 'Build'),
            endedJson('Build', 'Build', 'Passed'),
            startedJson('Assemble', 'Package'),
            skippedJson('Assemble', 'Package', "this run's stage is build"),
            endJson('Passed'),
        ]);
    });

    // A step that skips itself with a reason of nothing but control and format characters, which cleaning to one line
    // leaves empty, is recorded as the step giving none, and the run goes on.
    Test.case('names a skip that gave no reason', async function() {
        const project = verifyProject(
            stepOf('Build', 'Build'),
            stepOf('Assemble', 'Package', async function(context) {
                throw context.skip('\n\t​');
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify'),
            startedJson('Build', 'Build'),
            endedJson('Build', 'Build', 'Passed'),
            startedJson('Assemble', 'Package'),
            skippedJson('Assemble', 'Package', 'the step skipped itself and gave no reason'),
            endJson('Passed'),
        ]);
    });

    // A command that holds no step judges nothing, so running it ends Refused with a reason saying so, exit 2, never
    // Passed.
    Test.case('refuses a command holding no step', async function() {
        const ran = await runCommand(verifyProject(), { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
        Assert.matches(report.reason, /the command holds no step, so the run judged nothing/u);
    });

    // On a Land event, a step that skips itself after a landing was asked for leaves no Landing, and the run fails,
    // since the candidate would land without the tree its project asked for.
    Test.case('lands nothing when a step skipped', async function() {
        const project = landingProject(async function(context) {
            throw context.skip('this machine has no display');
        });
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_EVENT', 'Land']]),
        });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { event: 'Land' }),
            startedJson('Stamp', 'Build'),
            endedJson('Stamp', 'Build', 'Passed'),
            startedJson('Tests', 'Test'),
            skippedJson('Tests', 'Test', 'this machine has no display'),
            endJson('Failed'),
        ]);
    });

    // A verify of named steps whose asked step skipped itself, every other step not asked, judged nothing, so it ends
    // Refused, exit 2.
    Test.case('refuses a named run whose every step was skipped', async function() {
        const project = verifyProject(
            stepOf('Tests', 'Test'),
            stepOf('Docs', 'Check', async function(context) {
                throw context.skip('no documentation changed');
            }),
        );
        const ran = await runCommand(project, {
            arguments: ['verify', '--step', 'Docs'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson('Verify', { steps: ['Docs'] }),
            startedJson('Docs', 'Check'),
            skippedJson('Docs', 'Check', 'no documentation changed'),
            notAskedJson('Tests', 'Test'),
            endJson('Refused'),
        ]);
        Assert.matches(report.reason, /every step was skipped, so the run judged nothing/u);
    });
});

Test.group("fail fast's reason", function() {
    // Every step after the first that failed is Skipped with the reason after the run failed at that step; a step that
    // skipped itself before it failed nothing, exit 1.
    Test.case('names the failed step in every later skip', async function() {
        const project = verifyProject(
            stepOf('Tests', 'Test'),
            stepOf('Lint', 'Check'),
            stepOf('Compile', 'Build', async function() {
                throw new Error('source/main.go:3: undefined: reader');
            }),
            stepOf('Format', 'Preflight', async function(context) {
                throw context.skip('no source changed');
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify'),
            startedJson('Format', 'Preflight'),
            skippedJson('Format', 'Preflight', 'no source changed'),
            startedJson('Compile', 'Build'),
            failureJson('Compile', 'source/main.go:3: undefined: reader'),
            endedJson('Compile', 'Build', 'Failed'),
            skippedJson('Lint', 'Check', 'after the run failed at Compile'),
            skippedJson('Tests', 'Test', 'after the run failed at Compile'),
            endJson('Failed'),
        ]);
    });

    // Among named steps, a step not asked keeps not asked, before the failure and after it, and an asked step after the
    // failure is Skipped after the run failed at it, exit 1.
    Test.case('names both reasons among named steps', async function() {
        const project = verifyProject(
            stepOf('Tests', 'Test'),
            stepOf('Lint', 'Check'),
            stepOf('Compile', 'Build', async function() {
                throw new Error('source/main.go:3: undefined: reader');
            }),
            stepOf('Format', 'Preflight'),
        );
        const ran = await runCommand(project, {
            arguments: ['verify', '--step', 'Tests', '--step', 'Compile'],
            directory: scratch.directory(),
        });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { steps: ['Compile', 'Tests'] }),
            notAskedJson('Format', 'Preflight'),
            startedJson('Compile', 'Build'),
            failureJson('Compile', 'source/main.go:3: undefined: reader'),
            endedJson('Compile', 'Build', 'Failed'),
            notAskedJson('Lint', 'Check'),
            skippedJson('Tests', 'Test', 'after the run failed at Compile'),
            endJson('Failed'),
        ]);
    });
});

Test.group('a measurement never holds back a verify', function() {
    // A Measure step that skips on a busy box, carrying the last numbers in its Baseline, lets a Land whose judging
    // steps passed end Passed and land, and the Landing names the measurement that skipped, with its reason.
    Test.case('a land whose measurement skipped lands and passes', async function() {
        const project = measuringLandProject(async function(context) {
            context.baseline('{"warm root":0.5}');
            throw context.skip('the box is busy');
        });
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_EVENT', 'Land']]),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { event: 'Land' }),
            startedJson('Stamp', 'Build'),
            endedJson('Stamp', 'Build', 'Passed'),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            startedJson('Speed', 'Measure'),
            { type: 'Baseline', value: { 'warm root': 0.5 } },
            skippedJson('Speed', 'Measure', 'the box is busy'),
            {
                type: 'Landing',
                tree: ExampleLandingTree,
                message: 'Stamp the version',
                measureSkipped: [{ step: 'Speed', reason: 'the box is busy' }],
            },
            endJson('Passed'),
        ]);
    });

    // A skip in a step that judges the change still holds the Landing, however the measurement went, and the run
    // fails.
    Test.case('a land whose test step skipped does not land', async function() {
        const project = verifyProject(
            stampStep(),
            stepOf('Tests', 'Test', async function(context) {
                throw context.skip('this machine has no display');
            }),
            stepOf('Speed', 'Measure', async function(context) {
                throw context.skip('the box is busy');
            }),
        );
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_EVENT', 'Land']]),
        });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { event: 'Land' }),
            startedJson('Stamp', 'Build'),
            endedJson('Stamp', 'Build', 'Passed'),
            startedJson('Tests', 'Test'),
            skippedJson('Tests', 'Test', 'this machine has no display'),
            startedJson('Speed', 'Measure'),
            skippedJson('Speed', 'Measure', 'the box is busy'),
            endJson('Failed'),
        ]);
    });

    // On a verify a measurement never counts as judging, so a verify whose judging steps all skipped judged nothing
    // and is refused, though its measurement passed.
    Test.case('judging steps skipped and measure passed is refused', async function() {
        const project = verifyProject(
            stepOf('Compile', 'Build', async function(context) {
                throw context.skip('this run builds elsewhere');
            }),
            stepOf('Tests', 'Test', async function(context) {
                throw context.skip('this machine has no display');
            }),
            stepOf('Speed', 'Measure'),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson('Verify'),
            startedJson('Compile', 'Build'),
            skippedJson('Compile', 'Build', 'this run builds elsewhere'),
            startedJson('Tests', 'Test'),
            skippedJson('Tests', 'Test', 'this machine has no display'),
            startedJson('Speed', 'Measure'),
            endedJson('Speed', 'Measure', 'Passed'),
            endJson('Refused'),
        ]);
        Assert.matches(report.reason, /every step was skipped, so the run judged nothing/u);
    });

    // A verify whose judging steps all skipped, its measurement skipped too, judged nothing, and is refused.
    Test.case('a verify whose judging steps all skipped is refused', async function() {
        const project = verifyProject(
            stepOf('Compile', 'Build', async function(context) {
                throw context.skip('this run builds elsewhere');
            }),
            stepOf('Tests', 'Test', async function(context) {
                throw context.skip('this machine has no display');
            }),
            stepOf('Speed', 'Measure', async function(context) {
                throw context.skip('the box is busy');
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson('Verify'),
            startedJson('Compile', 'Build'),
            skippedJson('Compile', 'Build', 'this run builds elsewhere'),
            startedJson('Tests', 'Test'),
            skippedJson('Tests', 'Test', 'this machine has no display'),
            startedJson('Speed', 'Measure'),
            skippedJson('Speed', 'Measure', 'the box is busy'),
            endJson('Refused'),
        ]);
        Assert.matches(report.reason, /every step was skipped, so the run judged nothing/u);
    });

    // A Measure step that errors on a verify is Skipped, its reason the error, with a Finding holding the error and
    // its lines and no Failure, so the run ends Passed, and a Land still lands, naming it.
    Test.case('a verify whose measurement errors ends passed with its step skipped and a finding', async function() {
        const landed = await runCommand(
            measuringLandProject(async function(context) {
                context.failure({
                    message: 'the benchmark harness exited 2',
                    lines: ['harness: reading the baseline', 'harness: exit status 2'],
                });
                throw new Error('the harness gave up');
            }),
            {
                arguments: ['verify'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_EVENT', 'Land']]),
            },
        );
        Assert.equal(landed.exit, 0);
        Assert.equal(reportJsonOf(landed), [
            beginJson('Verify', { event: 'Land' }),
            startedJson('Stamp', 'Build'),
            endedJson('Stamp', 'Build', 'Passed'),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            startedJson('Speed', 'Measure'),
            {
                type: 'Finding',
                step: 'Speed',
                rule: 'MeasurementFailed',
                message: 'the benchmark harness exited 2',
                lines: ['harness: reading the baseline', 'harness: exit status 2'],
            },
            skippedJson('Speed', 'Measure', 'measurement failed: the benchmark harness exited 2'),
            {
                type: 'Landing',
                tree: ExampleLandingTree,
                message: 'Stamp the version',
                measureSkipped: [{ step: 'Speed', reason: 'measurement failed: the benchmark harness exited 2' }],
            },
            endJson('Passed'),
        ]);
        const crashed = await runCommand(
            verifyProject(
                stepOf('Tests', 'Test'),
                stepOf('Speed', 'Measure', async function() {
                    throw new Error('the harness\ncrashed');
                }),
            ),
            { arguments: ['verify'], directory: scratch.directory() },
        );
        Assert.equal(crashed.exit, 0);
        Assert.equal(reportJsonOf(crashed), [
            beginJson('Verify'),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            startedJson('Speed', 'Measure'),
            { type: 'Finding', step: 'Speed', rule: 'MeasurementFailed', message: 'the harness\ncrashed' },
            skippedJson('Speed', 'Measure', 'measurement failed: the harness crashed'),
            endJson('Passed'),
        ]);
    });

    // The measure command is unchanged: a measurement that errors fails it, with its Failure, and a busy box is not
    // now.
    Test.case('the measure command still fails on an error and waits on a busy box', async function() {
        const failed = await runCommand(
            {
                name: 'example',
                measure: {
                    steps: [
                        stepOf('Speed', 'Measure', async function() {
                            throw new Error('the harness gave up');
                        }),
                    ],
                },
            },
            { arguments: ['measure'], directory: scratch.directory() },
        );
        Assert.equal(failed.exit, 1);
        Assert.equal(reportJsonOf(failed), [
            beginJson('Measure'),
            startedJson('Speed', 'Measure'),
            failureJson('Speed', 'the harness gave up'),
            endedJson('Speed', 'Measure', 'Failed'),
            endJson('Failed'),
        ]);
        const busy = await runCommand(
            {
                name: 'example',
                measure: {
                    steps: [
                        stepOf('Speed', 'Measure', async function() {
                            throw new StewardCommandNotNow('the box is busy');
                        }),
                    ],
                },
            },
            { arguments: ['measure'], directory: scratch.directory() },
        );
        Assert.equal(busy.exit, 75);
        const report = endReasonApart(reportJsonOf(busy));
        Assert.equal(report.objects, [
            beginJson('Measure'),
            startedJson('Speed', 'Measure'),
            endedJson('Speed', 'Measure', 'Skipped'),
            endJson('NotNow'),
        ]);
        Assert.matches(report.reason, /not now, said Speed: the box is busy/u);
    });
});

Test.group("the candidate's tree", function() {
    // A history at root whose candidate commit's tree holds README.md and the entries given, answering the candidate.
    function writeCandidate(root: string, ...entries: TreeEntryFixtureInterface[]): string {
        const gitDirectory = layCheckout(root);
        const readme = writeLoose(gitDirectory, 'Blob', utf8ToBytes('copied\n'));
        const tree = writeLoose(
            gitDirectory,
            'Tree',
            treeText([{ mode: '100644', name: 'README.md', object: readme }, ...entries]),
        );
        return writeLoose(gitDirectory, 'Commit', commitTextOfTree(tree, 'The candidate'));
    }

    // The system's code for a write that failed, or written when it didn't.
    function writeTried(path: string): string {
        const written = File.write(path, 'changed\n');
        return written.outcome === 'Success' ? 'written' : (written.code ?? written.failure);
    }

    // One step writes into the tree and is refused, the next reads the bytes copied, and both are handed the one tree,
    // outside the checkout, which the run removes as it ends.
    Test.case('is copied once, read-only, and shared by every step that asks', async function() {
        const root = scratch.directory();
        const candidate = writeCandidate(root);
        const temporary = scratch.directory();
        const trees: string[] = [];
        const writes: string[] = [];
        const candidates: (string | undefined)[] = [];
        let read = '';
        const ran = await runCommand(
            verifyProject(
                stepOf('Writer', 'Check', function(context: StewardCommandContext) {
                    const tree = context.candidateTree();
                    trees.push(tree);
                    candidates.push(context.candidate());
                    writes.push(writeTried(NodePath.join(tree, 'README.md')));
                    writes.push(writeTried(NodePath.join(tree, 'added.txt')));
                    return Promise.resolve(undefined);
                }),
                stepOf('Reader', 'Test', function(context: StewardCommandContext) {
                    const tree = context.candidateTree();
                    trees.push(tree);
                    read = requireSuccessOutcome(File.readText(NodePath.join(tree, 'README.md'))).text;
                    return Promise.resolve(undefined);
                }),
            ),
            {
                arguments: ['verify'],
                directory: root,
                variables: new Map([['STEWARD_CANDIDATE', candidate]]),
                temporaryDirectory: temporary,
            },
        );
        Assert.equal(ran.exit, 0, ran.standardError);
        Assert.equal(writes, ['EACCES', 'EACCES']);
        Assert.equal(read, 'copied\n');
        Assert.equal(candidates, [candidate]);
        Assert.count(trees, 2);
        Assert.equal(trees[0], trees[1], 'each step was handed its own tree');
        Assert.startsWith(trees[0] ?? '', temporary, "the tree isn't in the run's scratch");
        Assert.equal(entryNames(root), ['.git'], 'something was written into the checkout');
        Assert.equal(entryNames(temporary), [], "the run's scratch wasn't removed as it ended");
    });

    // With no candidate the tree to judge is the checkout, and nothing is copied. The commit judged is the checkout's
    // `HEAD`, and none when `HEAD` can't be read.
    Test.table(
        'is the checkout itself when no candidate is named',
        [
            { name: 'its HEAD read', withHead: true },
            { name: 'no HEAD to read', withHead: false },
        ],
        async function(testContext, row) {
            const root = scratch.directory();
            const head = writeCandidate(root);
            if(row.withHead) {
                Assert.succeeded(File.write(NodePath.join(root, '.git', 'HEAD'), `${head}\n`));
            }
            const temporary = scratch.directory();
            const asked: (string | undefined)[] = [];
            const ran = await runCommand(
                verifyProject(
                    stepOf('Asker', 'Check', function(context: StewardCommandContext) {
                        asked.push(context.candidateTree(), context.candidate());
                        return Promise.resolve(undefined);
                    }),
                ),
                { arguments: ['verify'], directory: root, temporaryDirectory: temporary },
            );
            Assert.equal(ran.exit, 0, ran.standardError);
            Assert.equal(asked, [root, row.withHead ? head : undefined]);
            Assert.equal(entryNames(temporary), []);
        },
    );

    // The candidate is read from STEWARD_HISTORY's repository when it is set, not the checkout's.
    Test.case("is read from STEWARD_HISTORY's repository", async function() {
        const root = scratch.directory();
        layCheckout(root);
        const history = scratch.directory();
        const candidate = writeCandidate(history);
        let read = '';
        const ran = await runCommand(
            verifyProject(
                stepOf('Reader', 'Check', function(context: StewardCommandContext) {
                    read = requireSuccessOutcome(
                        File.readText(NodePath.join(context.candidateTree(), 'README.md')),
                    ).text;
                    return Promise.resolve(undefined);
                }),
            ),
            {
                arguments: ['verify'],
                directory: root,
                variables: new Map([
                    ['STEWARD_CANDIDATE', candidate],
                    ['STEWARD_HISTORY', history],
                ]),
                temporaryDirectory: scratch.directory(),
            },
        );
        Assert.equal(ran.exit, 0, ran.standardError);
        Assert.equal(read, 'copied\n');
    });

    // A tree that can't be copied refuses the run, exit 2, naming why, even when the step catches the refusal and goes
    // on, and every later ask is refused the same way.
    Test.table(
        "that can't be copied is refused",
        [
            {
                name: "a candidate the history doesn't hold",
                entries: [],
                candidate: ExampleBaseA,
                words: [`the candidate ${ExampleBaseA}`, "isn't in the history"],
            },
            {
                name: 'a path with a .. part',
                entries: [{ mode: '100644', name: '..', object: ExampleBaseA }],
                candidate: undefined,
                words: ['has a .. part'],
            },
        ],
        async function(testContext, row) {
            const root = scratch.directory();
            const written = writeCandidate(root, ...row.entries);
            const temporary = scratch.directory();
            const caught: string[] = [];
            const ran = await runCommand(
                verifyProject(
                    stepOf('Asker', 'Check', function(context: StewardCommandContext) {
                        for(let ask = 0; ask < 2; ask++) {
                            try {
                                context.candidateTree();
                            }
                            catch(error) {
                                caught.push(error instanceof StewardCommandRefuse ? error.reason : 'not a refusal');
                            }
                        }
                        return Promise.resolve(undefined);
                    }),
                    stepOf('Later', 'Test'),
                ),
                {
                    arguments: ['verify'],
                    directory: root,
                    variables: new Map([['STEWARD_CANDIDATE', row.candidate ?? written]]),
                    temporaryDirectory: temporary,
                },
            );
            Assert.equal(ran.exit, 2, ran.standardError);
            Assert.equal(reportOf(ran).slice(1), [
                'Started Asker',
                'Ended Asker Skipped',
                'Ended Later Skipped',
                'End Refused',
            ]);
            Assert.count(caught, 2);
            Assert.equal(caught[0], caught[1], 'a later ask was refused another way');
            for(const said of row.words) {
                Assert.contains(caught[0] ?? '', said);
                Assert.contains(ran.standardError, said);
            }
            Assert.equal(entryNames(temporary), [], "the run's scratch wasn't removed as it ended");
        },
    );

    // A run handed no temporary directory has no scratch to copy a candidate in, and says so.
    Test.case('is refused with no temporary directory to copy it in', async function() {
        const root = scratch.directory();
        const candidate = writeCandidate(root);
        const ran = await runCommand(
            verifyProject(
                stepOf('Asker', 'Check', function(context: StewardCommandContext) {
                    context.candidateTree();
                    return Promise.resolve(undefined);
                }),
            ),
            { arguments: ['verify'], directory: root, variables: new Map([['STEWARD_CANDIDATE', candidate]]) },
        );
        Assert.equal(ran.exit, 2, ran.standardError);
        Assert.contains(ran.standardError, 'no temporary directory');
    });
});
