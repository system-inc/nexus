// Holds the run to failing closed on what no step's own promise holds: a crash while a step runs fails that step, a
// crash between steps fails the run, which still ends with its End; a writer a step hands a tool that throws is said,
// never thrown where no one hears it; and a deadline past the longest timer doesn't pass at once.

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import type { MachineReaderInterface } from '@nexus/source/steward/commands/StewardCommandMachine';
import type {
    CrashWatchInterface,
    ProjectInterface,
    StepInterface,
    StepVerdictType,
} from '@nexus/source/steward/commands/StewardCommandProject';
import { stewardCommandRun } from '@nexus/source/steward/commands/StewardCommandRun';
import { StewardCommandToolStopped } from '@nexus/source/steward/commands/StewardCommandToolStopped';
import type { ToolCommandInterface } from '@nexus/source/steward/commands/StewardCommandTools';
import type { StewardReportObjectType } from '@nexus/source/steward/report/StewardReportObjects';
import { readLog } from '@nexus/source/steward/report/StewardReportReader';
import {
    bytesOf,
    fakeToolRunner,
    reportOf,
    runCommand,
    stepOf,
    verifyProject,
} from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { MemorySynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/MemorySynchronousByteWriter';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';
import { ClockManualAdapter } from '@nexus/source/time/clock/ClockManualAdapter';
import { ClockNativeAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';

const scratch = new Scratch('steward-crashes-');

Test.afterAll(function() {
    scratch.remove();
});

// A crash watch a test drives by hand, standing in for the process's uncaughtException and unhandledRejection.
class FakeCrashes {
    onCrash: ((error: unknown) => void) | undefined = undefined;
    readonly watch: CrashWatchInterface = {
        listen: (onCrash: (error: unknown) => void): (() => void) => {
            this.onCrash = onCrash;
            return (): void => {
                this.onCrash = undefined;
            };
        },
    };

    crash(error: unknown): void {
        this.onCrash?.(error);
    }
}

// An object in a few words: a Failure with its step and message, a step's end or the run's with its outcome, any other
// by its type.
function sayObject(object: StewardReportObjectType): string {
    if(object.type === 'Failure') {
        return `Failure ${object.step}: ${object.message}`;
    }
    if(object.type === 'StepEnded') {
        return `Ended ${object.name} ${object.outcome}`;
    }
    if(object.type === 'End') {
        return `End ${object.outcome}`;
    }
    return object.type;
}

// Runs verify over the steps given, with the crash watch given, and reads its report back.
async function runWithCrashes(
    crashes: FakeCrashes,
    machine: MachineReaderInterface | undefined,
    ...steps: StepInterface[]
): Promise<{ readonly exit: number; readonly report: string[] }> {
    const standardOutput = new MemorySynchronousByteWriter();
    const exit = await stewardCommandRun(verifyProject(...steps), ['verify'], {
        standardOutput,
        standardError: new MemorySynchronousByteWriter(),
        variables: new Map(),
        workingDirectory: scratch.directory(),
        standardOutputIsTerminal: false,
        clock: new ClockManualAdapter(),
        crashes: crashes.watch,
        ...(machine === undefined ? {} : { machine }),
    });
    const result = readLog(standardOutput.bytes(), { exit });
    if(result.answer !== 'Read') {
        throw new Error(`the report doesn't read: ${result.refusal.message}`);
    }
    return { exit, report: result.objects.map((read) => sayObject(read.object)) };
}

Test.group('a crash', function() {
    // A crash while a step runs, from a timer or a promise the step left behind, fails that step with a Failure saying
    // what crashed, even though the step itself never answers; the run goes on failing fast and ends with its End.
    Test.case('while a step runs fails that step', async function() {
        const crashes = new FakeCrashes();
        const ran = await runWithCrashes(
            crashes,
            undefined,
            stepOf('Tests', 'Test', function(): Promise<StepVerdictType | undefined> {
                Clock.schedule(function() {
                    crashes.crash(new Error('a timer threw'));
                }, 1);
                return new Promise(function() {
                    // Never settles: the step itself never answers.
                });
            }),
            stepOf('Speed', 'Measure'),
        );
        Assert.equal(ran.exit, 1);
        Assert.equal(ran.report, [
            'Begin',
            'StepStarted',
            'Failure Tests: the step crashed outside its own work: a timer threw',
            'Ended Tests Failed',
            'Ended Speed Skipped',
            'End Failed',
        ]);
    });

    // A crash while no step runs, here while the machine is read before the first, fails the run: every step is
    // Skipped, and the report still ends with an End that says Failed.
    Test.case('outside any step fails the run, which still ends', async function() {
        const crashes = new FakeCrashes();
        const journal: string[] = [];
        const note = function(name: string): void {
            journal.push(name);
        };
        const ran = await runWithCrashes(
            crashes,
            {
                system: 'linux',
                readFile: async function(): Promise<string> {
                    crashes.crash(new Error('a floating rejection'));
                    return '';
                },
            },
            stepOf('Build', 'Build', undefined, note),
            stepOf('Tests', 'Test', undefined, note),
        );
        Assert.equal(ran.exit, 1);
        Assert.equal(journal, []);
        Assert.equal(ran.report, ['Begin', 'Ended Build Skipped', 'Ended Tests Skipped', 'End Failed']);
    });
});

Test.group('a writer a step hands a tool', function() {
    // A writer that throws as the tool's output arrives would throw where no one hears it; runTool keeps the throw and,
    // once the tool has ended, throws StewardCommandToolStopped saying it, so the step fails with the writer's own
    // words.
    Test.case('that throws is said once the tool ends', async function(testContext) {
        const fakeRun = testContext.fake(function(_: AbortSignal, command: ToolCommandInterface) {
            command.standardOutput.write(bytesOf('a report\n'));
            return Promise.resolve({ code: 0 });
        });
        let thrown: unknown;
        const project = verifyProject(
            stepOf('Tests', 'Test', async function(context) {
                try {
                    await context.runTool({
                        name: 'reporter',
                        standardOutput: {
                            write: function(): void {
                                throw new Error('the report has no header');
                            },
                        },
                    });
                }
                catch(error) {
                    thrown = error;
                    throw error;
                }
                return undefined;
            }),
        );
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            tools: fakeToolRunner(fakeRun),
        });
        Assert.equal(ran.exit, 1);
        Assert.instanceOf(thrown, StewardCommandToolStopped, `the step caught ${String(thrown)}`);
        Assert.equal(errorMessage(thrown), "reporter's output couldn't be handed on: the report has no header");
        Assert.equal(reportOf(ran), [
            'Begin Verify',
            'Started Tests',
            "Failure Tests: reporter's output couldn't be handed on: the report has no header",
            'Ended Tests Failed',
            'End Failed',
        ]);
    });
});

Test.group('a deadline', function() {
    // Node runs a timer longer than about 24.8 days at once; a 30-day deadline must instead leave a short step to pass.
    // The run waits on the machine's own clock here, since its timers are what can't hold so long a delay.
    Test.case('past the longest timer does not pass at once', async function() {
        const project: ProjectInterface = {
            name: 'example',
            verify: {
                deadlineMilliseconds: 30 * 24 * 60 * 60 * 1000,
                steps: [
                    stepOf('Tests', 'Test', async function() {
                        await delay(20);
                        return undefined;
                    }),
                ],
            },
        };
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            clock: ClockNativeAdapter,
        });
        Assert.equal(ran.exit, 0);
    });
});
