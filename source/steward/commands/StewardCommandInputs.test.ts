// Holds the inputs to contract/Commands.md's Inputs: every STEWARD_ variable read once, strictly by its grammar, a
// value that doesn't read refused before any step, and what a step is handed. Under STEWARD_REPLAY None nothing
// replayed passes, a step that changes the variables later moves nothing a later step is handed, and a helper that
// fails stops its caller.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import type { InputsInterface } from '@nexus/source/steward/commands/StewardCommandInputs';
import { StewardCommandStepEnded } from '@nexus/source/steward/commands/StewardCommandStepEnded';
import { StewardCommandStepFailed } from '@nexus/source/steward/commands/StewardCommandStepFailed';
import {
    base64Of,
    ExampleBase,
    ExampleCandidate,
    measuredProject,
    singleTestsProject,
    SingleTestsReport,
} from '@nexus/source/steward/tests/StewardTestCommandExamples';
import { reportOf, runCommand, stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import {
    beginJson,
    endedJson,
    endJson,
    endReasonApart,
    filesUnder,
    reportJsonOf,
    startedJson,
} from '@nexus/source/steward/tests/StewardTestReportJson';
import { layFiles, Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';

const scratch = new Scratch('steward-inputs-');
const exampleBase = 'fedcba9876543210fedcba9876543210fedcba98';

Test.afterAll(function() {
    scratch.remove();
});

Test.group('STEWARD_REPLAY', function() {
    // Under None nothing kept is read, so a unit that says it replayed is refused to the step that wrote it, and a step
    // that says its verdict was replayed fails; under Kept both are taken as said.
    Test.case('fails what says it replayed under None, and takes it under Kept', async function() {
        const unitAnswers: string[] = [];
        const project = verifyProject(
            stepOf('Lint', 'Check', async function(context) {
                try {
                    context.unit({ name: 'reader', outcome: 'Replayed', seconds: 0 });
                    unitAnswers.push('written');
                }
                catch(error) {
                    unitAnswers.push(errorMessage(error));
                }
                return undefined;
            }),
            stepOf('Tests', 'Test', async () => 'Replayed'),
        );
        const none = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_REPLAY', 'None']]),
        });
        Assert.equal(none.exit, 1);
        const refused = unitAnswers[0] ?? '';
        Assert.contains(refused, 'STEWARD_REPLAY is None', `the unit was answered: ${refused}`);
        Assert.equal(reportOf(none), [
            'Begin Verify',
            'Started Lint',
            'Ended Lint Passed',
            'Started Tests',
            'Failure Tests: the step says its verdict was replayed, and STEWARD_REPLAY is None, so nothing kept may be replayed',
            'Ended Tests Failed',
            'End Failed',
        ]);
        const kept = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_REPLAY', 'Kept']]),
        });
        Assert.equal(kept.exit, 0);
        Assert.equal(unitAnswers[1], 'written');
        Assert.equal(reportOf(kept), [
            'Begin Verify',
            'Started Lint',
            'Unit Lint reader',
            'Ended Lint Passed',
            'Started Tests',
            'Ended Tests Replayed',
            'End Passed',
        ]);
    });
});

Test.group('the inputs', function() {
    // The inputs are read once as the run begins, so a step that changes the variables, even to values that wouldn't
    // read, moves nothing a later step is handed.
    Test.case('are read once, before any step', async function() {
        const variables = new Map([['STEWARD_BASE', exampleBase]]);
        const seen: InputsInterface[] = [];
        const project = verifyProject(
            stepOf('Toolchain', 'Prepare', async function() {
                variables.set('STEWARD_BASE', 'HEAD^');
                variables.set('STEWARD_REPLAY', 'None');
                variables.set('STEWARD_EVENT', 'Land');
                return undefined;
            }),
            stepOf('Tests', 'Test', async function(context) {
                seen.push(context.inputs);
                return undefined;
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory(), variables });
        Assert.equal(ran.exit, 0);
        Assert.equal(seen[0]?.base, exampleBase);
        Assert.equal(seen[0]?.replay, 'Kept');
        Assert.equal(seen[0]?.event, 'Ask');
    });

    // Begin names the event the runner set, Proof and Cut among them, so a reader tells a proof or a cut from a land,
    // and names none when the runner set none or the inputs didn't read, as it names no base then.
    Test.table(
        "`Begin` names the runner's event",
        [
            { name: 'a proof', variables: { STEWARD_EVENT: 'Proof' }, exit: 0, event: 'Proof' as const },
            { name: 'a land', variables: { STEWARD_EVENT: 'Land' }, exit: 0, event: 'Land' as const },
            { name: 'a cut', variables: { STEWARD_EVENT: 'Cut' }, exit: 0, event: 'Cut' as const },
            { name: 'none set', variables: {}, exit: 0, event: undefined },
            {
                name: 'inputs that did not read',
                variables: { STEWARD_EVENT: 'Proof', STEWARD_REPLAY: 'Warm' },
                exit: 2,
                event: undefined,
            },
        ],
        async function(_, row) {
            const seen: InputsInterface[] = [];
            const project = verifyProject(
                stepOf('Tests', 'Test', async function(context) {
                    seen.push(context.inputs);
                    return undefined;
                }),
            );
            const ran = await runCommand(project, {
                arguments: ['verify'],
                directory: scratch.directory(),
                variables: new Map(Object.entries(row.variables)),
            });
            Assert.equal(ran.exit, row.exit);
            const objects = reportJsonOf(ran);
            Assert.equal(objects[0], beginJson('Verify', row.event === undefined ? {} : { event: row.event }));
            if(row.exit === 0) {
                Assert.equal(seen[0]?.event, row.event ?? 'Ask');
            }
        },
    );
});

Test.group('context.fail', function() {
    // A helper that fails through fail hands its caller StewardCommandStepFailed rather than nothing, so the caller
    // stops before what the failed check guarded, and the step ends Failed with that one Failure and no second one for
    // what it threw. fail on a step that has ended throws StewardCommandStepEnded.
    Test.case('stops the caller, with one Failure', async function() {
        let late: StewardCommandContext | undefined;
        let answer: StewardCommandStepFailed | undefined;
        let published = false;
        const project = verifyProject(
            stepOf('Publish', 'Test', async function(context) {
                late = context;
                const check = function(): StewardCommandStepFailed | undefined {
                    return context.fail({ message: "the registry didn't answer", rerun: 'npm view example' });
                };
                answer = check();
                if(answer !== undefined) {
                    throw answer;
                }
                published = true;
                return undefined;
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 1);
        Assert.equal(reportOf(ran), [
            'Begin Verify',
            'Started Publish',
            "Failure Publish: the registry didn't answer",
            'Ended Publish Failed',
            'End Failed',
        ]);
        Assert.instanceOf(answer, StewardCommandStepFailed, `the helper answered ${String(answer)}`);
        Assert.equal(published, false);
        const thrown = Assert.throws(function() {
            late?.fail({ message: 'too late' });
        });
        Assert.instanceOf(thrown, StewardCommandStepEnded);
    });
});

Test.group('steps, their order, and the exit each outcome names', function() {
    // STEWARD_BASELINE set but empty means there is no baseline: the run isn't refused, and its step is handed none.
    Test.case('reads an empty baseline as none', async function() {
        const project = measuredProject(async function(context) {
            if(context.inputs.baseline !== undefined) {
                throw new Error(`the step was handed the baseline ${context.inputs.baseline}, and expected none`);
            }
            return undefined;
        });
        const ran = await runCommand(project, {
            arguments: ['measure'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_BASELINE', '']]),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Measure'),
            startedJson('Quiet', 'Preflight'),
            endedJson('Quiet', 'Preflight', 'Passed'),
            startedJson('Speed', 'Measure'),
            endedJson('Speed', 'Measure', 'Passed'),
            endJson('Passed'),
        ]);
    });
});

// A refused run's End gives a reason in words the contract leaves to the implementation, so each case holds the
// reason only to name the variable refused and why.
Test.group(
    'refused before any step: the report says Refused where a command is named, and none is written where none is',
    function() {
        // STEWARD_EVENT set to a word outside Land, Proof, Fill, Cut, Push and Ask is refused, never read as unset,
        // exit 2.
        Test.case('refuses an event outside its set', async function() {
            const ran = await runCommand(singleTestsProject(), {
                arguments: ['verify'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_EVENT', 'Merge']]),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
            Assert.matches(
                report.reason,
                /STEWARD_EVENT is "Merge", and an event is Land, Proof, Fill, Cut, Push or Ask/u,
            );
        });

        // STEWARD_CANDIDATE that isn't 40 hex digits is refused, exit 2.
        Test.case('refuses a candidate that is not a commit', async function() {
            const ran = await runCommand(singleTestsProject(), {
                arguments: ['verify'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_CANDIDATE', 'HEAD']]),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
            Assert.matches(report.reason, /STEWARD_CANDIDATE is "HEAD", and a commit is 40 lowercase hex digits/u);
        });

        // STEWARD_BASELINE that isn't base64 is refused, exit 2.
        Test.case('refuses a baseline that is not base64', async function() {
            const ran = await runCommand(measuredProject(), {
                arguments: ['measure'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_BASELINE', 'not base64!']]),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Measure'), endJson('Refused')]);
            Assert.matches(report.reason, /STEWARD_BASELINE isn't base64/u);
        });

        // STEWARD_BASELINE that is base64 of something that isn't JSON is refused, exit 2.
        Test.case('refuses a baseline that is not json', async function() {
            const ran = await runCommand(measuredProject(), {
                arguments: ['measure'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_BASELINE', base64Of('{nope')]]),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Measure'), endJson('Refused')]);
            Assert.matches(report.reason, /STEWARD_BASELINE is base64, but what it holds isn't JSON/u);
        });

        // STEWARD_BASELINE holding an object with a key twice is refused, as Report.md reads JSON, exit 2.
        Test.case('refuses a baseline with a duplicate key', async function() {
            const ran = await runCommand(measuredProject(), {
                arguments: ['measure'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_BASELINE', base64Of('{"warm root":1,"warm root":2}')]]),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Measure'), endJson('Refused')]);
            Assert.matches(report.reason, /STEWARD_BASELINE is base64, but what it holds isn't JSON/u);
        });

        // STEWARD_BASELINE holding a string with a lone surrogate escaped is refused, as Report.md reads JSON, exit 2.
        Test.case('refuses a baseline with a lone surrogate', async function() {
            const ran = await runCommand(measuredProject(), {
                arguments: ['measure'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_BASELINE', base64Of('{"warm root":"\\ud800"}')]]),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Measure'), endJson('Refused')]);
            Assert.matches(report.reason, /STEWARD_BASELINE is base64, but what it holds isn't JSON/u);
        });

        // STEWARD_BASE that isn't 40 lowercase hex digits is refused, never read as unset or as a commit to find, exit 2.
        Test.case('refuses a base that is not a commit', async function() {
            const ran = await runCommand(singleTestsProject(), {
                arguments: ['verify'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_BASE', 'HEAD^']]),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
            Assert.matches(report.reason, /STEWARD_BASE is "HEAD\^", and a commit is 40 lowercase hex digits/u);
        });

        // STEWARD_REPLAY set to a word outside Kept and None is refused, never read as unset, exit 2.
        Test.case('refuses a replay outside its set', async function() {
            const ran = await runCommand(singleTestsProject(), {
                arguments: ['verify'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_REPLAY', 'Sometimes']]),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
            Assert.matches(report.reason, /STEWARD_REPLAY is "Sometimes", and a replay is Kept or None/u);
        });

        // STEWARD_REPLAY set but empty is outside Kept and None, and is refused, exit 2.
        Test.case('refuses an empty replay', async function() {
            const ran = await runCommand(singleTestsProject(), {
                arguments: ['verify'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_REPLAY', '']]),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
            Assert.matches(report.reason, /STEWARD_REPLAY is "", and a replay is Kept or None/u);
        });

        // STEWARD_HISTORY naming a file, not a directory, is refused, exit 2.
        Test.case('refuses a history that is a file', async function() {
            const directory = scratch.directory();
            layFiles(directory, { history: 'a file, not a repository\n' });
            const ran = await runCommand(singleTestsProject(), {
                arguments: ['verify'],
                directory,
                variables: new Map([['STEWARD_HISTORY', 'history']]),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
            Assert.matches(report.reason, /STEWARD_HISTORY names a file, and it must name a directory/u);
            Assert.equal(filesUnder(directory), { history: 'a file, not a repository\n' });
        });

        // STEWARD_CACHE naming nothing that exists is refused, exit 2.
        Test.case('refuses a cache that is not there', async function() {
            const ran = await runCommand(singleTestsProject(), {
                arguments: ['verify'],
                directory: scratch.directory(),
                variables: new Map([['STEWARD_CACHE', 'kept']]),
            });
            Assert.equal(ran.exit, 2);
            const report = endReasonApart(reportJsonOf(ran));
            Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
            Assert.matches(report.reason, /STEWARD_CACHE names no directory that can be read/u);
        });
    },
);

Test.group('the base and the replay', function() {
    // STEWARD_BASE and STEWARD_REPLAY, each read by its grammar, reach the step as the runner handed them.
    Test.case('reads the base and the replay', async function() {
        const project = verifyProject(
            stepOf('Tests', 'Test', async function(context) {
                if(context.inputs.base !== ExampleBase) {
                    throw new Error(
                        `the step was handed the base ${context.inputs.base ?? 'none'}, and expected ${ExampleBase}`,
                    );
                }
                if(context.inputs.replay !== 'None') {
                    throw new Error(`the step was handed the replay ${context.inputs.replay}, and expected None`);
                }
                return undefined;
            }),
        );
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([
                ['STEWARD_BASE', ExampleBase],
                ['STEWARD_REPLAY', 'None'],
            ]),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [beginJson('Verify', { base: ExampleBase }), ...SingleTestsReport.slice(1)]);
    });

    // With neither set, the step is handed no base, and the replay Kept.
    Test.case('reads no base and a kept replay', async function() {
        const project = verifyProject(
            stepOf('Tests', 'Test', async function(context) {
                if(context.inputs.base !== undefined) {
                    throw new Error(`the step was handed the base ${context.inputs.base}, and expected none`);
                }
                if(context.inputs.replay !== 'Kept') {
                    throw new Error(`the step was handed the replay ${context.inputs.replay}, and expected Kept`);
                }
                return undefined;
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [...SingleTestsReport]);
    });

    // The inputs are read once, as the run begins: a step that sets their variables later, even to values that wouldn't
    // read, moves nothing a later step is handed.
    Test.case('reads the inputs once', async function() {
        const variables = new Map([
            ['STEWARD_BASE', ExampleBase],
            ['STEWARD_REPLAY', 'None'],
        ]);
        const project = verifyProject(
            stepOf('Toolchain', 'Prepare', async function() {
                variables.set('STEWARD_BASE', 'HEAD^');
                variables.set('STEWARD_REPLAY', 'Sometimes');
                variables.set('STEWARD_EVENT', 'Land');
                return undefined;
            }),
            stepOf('Tests', 'Test', async function(context) {
                if(context.inputs.base !== ExampleBase) {
                    throw new Error(
                        `the step was handed the base ${context.inputs.base ?? 'none'}, and expected ${ExampleBase}`,
                    );
                }
                if(context.inputs.replay !== 'None') {
                    throw new Error(`the step was handed the replay ${context.inputs.replay}, and expected None`);
                }
                return undefined;
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory(), variables });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { base: ExampleBase }),
            startedJson('Toolchain', 'Prepare'),
            endedJson('Toolchain', 'Prepare', 'Passed'),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            endJson('Passed'),
        ]);
    });

    // Inputs absent as the run begins stay absent: a step that sets their variables later hands a later step no base
    // and the replay Kept.
    Test.case('reads the inputs once when unset', async function() {
        const variables = new Map<string, string>();
        const project = verifyProject(
            stepOf('Toolchain', 'Prepare', async function() {
                variables.set('STEWARD_BASE', ExampleBase);
                variables.set('STEWARD_REPLAY', 'None');
                return undefined;
            }),
            stepOf('Tests', 'Test', async function(context) {
                if(context.inputs.base !== undefined) {
                    throw new Error(`the step was handed the base ${context.inputs.base}, and expected none`);
                }
                if(context.inputs.replay !== 'Kept') {
                    throw new Error(`the step was handed the replay ${context.inputs.replay}, and expected Kept`);
                }
                return undefined;
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory(), variables });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify'),
            startedJson('Toolchain', 'Prepare'),
            endedJson('Toolchain', 'Prepare', 'Passed'),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            endJson('Passed'),
        ]);
    });
});

// A refused run's End gives a reason in words the contract leaves to the implementation, so each case holds the
// reason only to name what was refused.
Test.group('a steward built from the base', function() {
    // STEWARD_BUILT_FROM that is neither Candidate nor Base is refused, never read as unset, exit 2.
    Test.case('refuses a built from outside its set', async function() {
        const ran = await runCommand(singleTestsProject(), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_BUILT_FROM', 'Head']]),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
        Assert.matches(report.reason, /STEWARD_BUILT_FROM is "Head", and a build is Candidate or Base/u);
    });

    // STEWARD_BUILT_FROM Base with no STEWARD_BASE is refused, since no input names the commit the steward was built
    // from, exit 2.
    Test.case('refuses a built from base without a base', async function() {
        const ran = await runCommand(singleTestsProject(), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([
                ['STEWARD_BUILT_FROM', 'Base'],
                ['STEWARD_CANDIDATE', ExampleCandidate],
            ]),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
        Assert.matches(report.reason, /STEWARD_BUILT_FROM is Base and STEWARD_BASE is unset/u);
    });
});
