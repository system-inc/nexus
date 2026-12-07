/*
 * Holds a Cut run to contract/Commands.md, A cut judges the commit a release is cut from: a runner names that commit
 * as STEWARD_BASE with no candidate, so its Begin names Cut, the tree judged is the base, and a steward built from it
 * is built from the base. A candidate beside it is refused before any step, no Landing is written, a measurement never
 * holds back its verify, and a step the project doesn't run on a cut ends Skipped with its reason, a run of only such
 * steps refused. That the FirstParent step isn't there on a Cut is held beside its Land cases, in
 * StewardCommandFirstParent.test.ts.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import type { ProjectInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import type { StepRunType } from '@nexus/source/steward/tests/StewardTestCommandExamples';
import {
    ExampleBase,
    ExampleCandidate,
    ExampleLandingTree,
} from '@nexus/source/steward/tests/StewardTestCommandExamples';
import { runCommand, stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import {
    beginJson,
    endedJson,
    endJson,
    endReasonApart,
    reportJsonOf,
    skippedJson,
    startedJson,
} from '@nexus/source/steward/tests/StewardTestReportJson';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';
import { layCheckout } from '@nexus/source/version-control/tests/GitFixtures';

const scratch = new Scratch('steward-cut-');

Test.afterAll(function() {
    scratch.remove();
});

// The variables a runner hands a cut: the event, and the commit the release is cut from as the base.
const cutVariables: ReadonlyMap<string, string> = new Map([
    ['STEWARD_EVENT', 'Cut'],
    ['STEWARD_BASE', ExampleBase],
]);

// Why a step the project doesn't run on a cut skips itself, the reason its StepEnded holds.
const notOnACut = 'a cut runs only the build and the tests';

// Holds verify: tests that pass, then a measurement that does what measurement says.
function measuringProject(measurement: StepRunType): ProjectInterface {
    return verifyProject(stepOf('Tests', 'Test'), stepOf('Speed', 'Measure', measurement));
}

// A step the project runs on every event but a cut, where it skips itself, saying why.
function skipsOnACut(context: StewardCommandContext): Promise<undefined> {
    if(context.inputs.event === 'Cut') {
        return Promise.reject(context.skip(notOnACut));
    }
    return Promise.resolve(undefined);
}

Test.group('a cut judges the base', function() {
    // The checkout holds the base, so the commit judged is the base, and a steward the runner built from it names the
    // base as the commit it was built from. Begin names Cut, so no reader takes it for a land's green.
    Test.case('a cut that passes names cut in its begin and judges the base', async function() {
        const root = scratch.directory();
        layCheckout(root, ExampleBase);
        const ran = await runCommand(
            measuringProject(async function() {
                return undefined;
            }),
            {
                arguments: ['verify'],
                directory: root,
                variables: new Map([...cutVariables, ['STEWARD_BUILT_FROM', 'Base']]),
            },
        );
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { commit: ExampleBase, base: ExampleBase, builtFrom: ExampleBase, event: 'Cut' }),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            startedJson('Speed', 'Measure'),
            endedJson('Speed', 'Measure', 'Passed'),
            endJson('Passed'),
        ]);
    });

    // A cut judges one commit, the base, so a candidate beside it names a second commit to judge, and the inputs
    // refuse it before any step, exit 2, as they refuse a value that doesn't read: Begin names no event then.
    Test.case('a cut with a candidate is refused before any step', async function() {
        const ran = await runCommand(verifyProject(stepOf('Tests', 'Test')), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([...cutVariables, ['STEWARD_CANDIDATE', ExampleCandidate]]),
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [beginJson('Verify'), endJson('Refused')]);
        Assert.matches(report.reason, /STEWARD_EVENT is Cut and STEWARD_CANDIDATE is set/u);
    });

    // A step that asks a cut for a landing gets an error, as on any event but Land, so the step fails and no Landing
    // is written.
    Test.case('a cut writes no landing', async function() {
        let refusal = '';
        const project = verifyProject(
            stepOf('Stamp', 'Build', async function(context: StewardCommandContext) {
                try {
                    context.landing(ExampleLandingTree, 'Stamp the version');
                }
                catch(error) {
                    refusal = error instanceof Error ? error.message : String(error);
                    throw error;
                }
                return undefined;
            }),
            stepOf('Tests', 'Test'),
        );
        const ran = await runCommand(project, {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: cutVariables,
        });
        Assert.equal(ran.exit, 1);
        Assert.matches(refusal, /only a Land event lands a change, and this run's event is Cut/u);
        const objects = reportJsonOf(ran);
        Assert.equal(
            objects.some((object) => object.type === 'Landing'),
            false,
        );
        Assert.equal(objects.at(-1), endJson('Failed'));
    });
});

Test.group('a cut runs the steps its project runs on a cut', function() {
    // A step the project doesn't run on a cut ends Skipped with its reason, and the steps it does run judge the cut.
    Test.case('a step the project does not run on a cut is skipped with its reason', async function() {
        const ran = await runCommand(
            verifyProject(stepOf('Compile', 'Build'), stepOf('Lint', 'Check', skipsOnACut), stepOf('Tests', 'Test')),
            { arguments: ['verify'], directory: scratch.directory(), variables: cutVariables },
        );
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { base: ExampleBase, event: 'Cut' }),
            startedJson('Compile', 'Build'),
            endedJson('Compile', 'Build', 'Passed'),
            startedJson('Lint', 'Check'),
            skippedJson('Lint', 'Check', notOnACut),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            endJson('Passed'),
        ]);
    });

    // A cut whose every step skipped judged nothing, so it is refused, exit 2, never read as green.
    Test.case('a cut whose every step skipped is refused', async function() {
        const ran = await runCommand(
            verifyProject(stepOf('Lint', 'Check', skipsOnACut), stepOf('Tests', 'Test', skipsOnACut)),
            { arguments: ['verify'], directory: scratch.directory(), variables: cutVariables },
        );
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson('Verify', { base: ExampleBase, event: 'Cut' }),
            startedJson('Lint', 'Check'),
            skippedJson('Lint', 'Check', notOnACut),
            startedJson('Tests', 'Test'),
            skippedJson('Tests', 'Test', notOnACut),
            endJson('Refused'),
        ]);
        Assert.contains(report.reason, 'every step was skipped, so the run judged nothing');
    });
});

Test.group('a measurement never holds back a cut', function() {
    // A measurement that errors on a cut's verify is Skipped with the error as its reason and a Finding holding it,
    // never a Failure, so the cut ends Passed.
    Test.case('a cut whose measurement errors passes with a finding', async function() {
        const ran = await runCommand(
            measuringProject(async function(context) {
                context.failure({ message: 'the benchmark harness exited 2', lines: ['harness: exit status 2'] });
                throw new Error('the harness gave up');
            }),
            { arguments: ['verify'], directory: scratch.directory(), variables: cutVariables },
        );
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { base: ExampleBase, event: 'Cut' }),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            startedJson('Speed', 'Measure'),
            {
                type: 'Finding',
                step: 'Speed',
                rule: 'MeasurementFailed',
                message: 'the benchmark harness exited 2',
                lines: ['harness: exit status 2'],
            },
            skippedJson('Speed', 'Measure', 'measurement failed: the benchmark harness exited 2'),
            endJson('Passed'),
        ]);
    });
});
