/*
 * Holds a Proof run to contract/Commands.md, A proof lands nothing: a runner judges a candidate for a merge that may
 * never land, so its Begin names Proof, no Landing is written, a measurement never holds back its verify, and a run
 * that would run a step that ships, one of the Publish or Deploy phase, is refused before any step, naming it. The
 * FirstParent step on a Proof is held beside its Land cases, in StewardCommandFirstParent.test.ts.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import type { ProjectInterface } from '@nexus/source/steward/commands/StewardCommandProject';
import type { StepRunType } from '@nexus/source/steward/tests/StewardTestCommandExamples';
import {
    ExampleLandingTree,
    ReleasedArtifact,
    releasingProject,
} from '@nexus/source/steward/tests/StewardTestCommandExamples';
import { runCommand, stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import {
    beginJson,
    endedJson,
    endJson,
    endReasonApart,
    notAskedJson,
    reportJsonOf,
    skippedJson,
    startedJson,
} from '@nexus/source/steward/tests/StewardTestReportJson';
import { Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';

const scratch = new Scratch('steward-proof-');

Test.afterAll(function() {
    scratch.remove();
});

// The variables a runner hands a proof.
const proofVariables: ReadonlyMap<string, string> = new Map([['STEWARD_EVENT', 'Proof']]);

// Holds verify: tests that pass, then a measurement that does what measurement says.
function measuringProject(measurement: StepRunType): ProjectInterface {
    return verifyProject(stepOf('Tests', 'Test'), stepOf('Speed', 'Measure', measurement));
}

Test.group('a proof lands nothing', function() {
    // A proof whose every step passed ends Passed, and its Begin names Proof, so no reader takes it for a land's green.
    Test.case('a proof that passes names proof in its begin', async function() {
        const ran = await runCommand(
            measuringProject(async function() {
                return undefined;
            }),
            { arguments: ['verify'], directory: scratch.directory(), variables: proofVariables },
        );
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { event: 'Proof' }),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            startedJson('Speed', 'Measure'),
            endedJson('Speed', 'Measure', 'Passed'),
            endJson('Passed'),
        ]);
    });

    // A step that asks a proof for a landing gets an error, as on any event but Land, so the step fails and no Landing
    // is written.
    Test.case('a proof writes no landing', async function() {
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
            variables: proofVariables,
        });
        Assert.equal(ran.exit, 1);
        Assert.matches(refusal, /only a Land event lands a change, and this run's event is Proof/u);
        const objects = reportJsonOf(ran);
        Assert.equal(
            objects.some((object) => object.type === 'Landing'),
            false,
        );
        Assert.equal(objects.at(-1), endJson('Failed'));
    });

    // Explain says a proof's report as a proof, so a person reading it in plain words never takes it for a land.
    Test.case("explain says a proof's report is a proof", async function() {
        const directory = scratch.directory();
        const proved = await runCommand(
            measuringProject(async function() {
                return undefined;
            }),
            { arguments: ['verify', '--report', 'run.jsonl'], directory, variables: proofVariables },
        );
        Assert.equal(proved.exit, 0);
        const explained = await runCommand(verifyProject(stepOf('Tests', 'Test')), {
            arguments: ['explain', 'run.jsonl'],
            directory,
        });
        Assert.equal(explained.exit, 0);
        Assert.contains(explained.standardOutput, 'Verify of example on Proof: Passed');
    });
});

Test.group('a measurement never holds back a proof', function() {
    // A measurement that skips on a busy box lets a proof whose judging steps passed end Passed.
    Test.case('a proof whose measurement skipped passes', async function() {
        const ran = await runCommand(
            measuringProject(async function(context) {
                context.baseline('{"warm root":0.5}');
                throw context.skip('the box is busy');
            }),
            { arguments: ['verify'], directory: scratch.directory(), variables: proofVariables },
        );
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { event: 'Proof' }),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            startedJson('Speed', 'Measure'),
            { type: 'Baseline', value: { 'warm root': 0.5 } },
            skippedJson('Speed', 'Measure', 'the box is busy'),
            endJson('Passed'),
        ]);
    });

    // A measurement that errors on a proof's verify is Skipped with the error as its reason and a Finding holding it,
    // never a Failure, so the proof ends Passed.
    Test.case('a proof whose measurement errors passes with a finding', async function() {
        const ran = await runCommand(
            measuringProject(async function(context) {
                context.failure({ message: 'the benchmark harness exited 2', lines: ['harness: exit status 2'] });
                throw new Error('the harness gave up');
            }),
            { arguments: ['verify'], directory: scratch.directory(), variables: proofVariables },
        );
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { event: 'Proof' }),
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

// One run of a proof that would ship: the project, the arguments, and the step and phase the refusal names.
interface ShippingRowInterface {
    readonly name: string;
    readonly project: () => ProjectInterface;
    readonly arguments: readonly string[];
    readonly step: string;
    readonly phase: string;
}

// A proof never pushes and never writes the base's history, so one that would run a step of the Publish or Deploy
// phase is refused before any step runs, naming the first such step, exit 2. Its Begin still names Proof.
Test.table<ShippingRowInterface>(
    'a proof that would ship is refused before any step',
    [
        {
            name: 'a release that publishes',
            project: function() {
                return releasingProject();
            },
            arguments: ['release', '--version', '1.2.0'],
            step: 'Publish',
            phase: 'Publish',
        },
        {
            name: 'a verify that deploys',
            project: function() {
                return verifyProject(stepOf('Tests', 'Test'), stepOf('Preview', 'Deploy'));
            },
            arguments: ['verify'],
            step: 'Preview',
            phase: 'Deploy',
        },
        {
            name: 'a verify that deploys a step it asked',
            project: function() {
                return verifyProject(stepOf('Tests', 'Test'), stepOf('Preview', 'Deploy'));
            },
            arguments: ['verify', '--step', 'Preview'],
            step: 'Preview',
            phase: 'Deploy',
        },
    ],
    async function(_, row) {
        const ran = await runCommand(row.project(), {
            arguments: [...row.arguments],
            directory: scratch.directory(),
            variables: proofVariables,
        });
        Assert.equal(ran.exit, 2);
        const report = endReasonApart(reportJsonOf(ran));
        Assert.equal(report.objects, [
            beginJson(row.arguments[0] === 'release' ? 'Release' : 'Verify', { event: 'Proof' }),
            endJson('Refused'),
        ]);
        Assert.contains(report.reason, `${row.step} is a step of the ${row.phase} phase`);
        Assert.contains(report.reason, 'Proof');
    },
);

// A step that ships but won't run refuses nothing: a dry run's Publish is skipped, and a step a verify of named steps
// didn't ask stays not asked.
Test.group('a proof runs what ships nothing', function() {
    Test.case('a dry run of a release', async function() {
        const ran = await runCommand(releasingProject(), {
            arguments: ['release', '--version', '1.2.0', '--dry-run'],
            directory: scratch.directory(),
            variables: proofVariables,
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Release', { event: 'Proof' }),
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

    Test.case('a verify whose deploy was not asked', async function() {
        const ran = await runCommand(verifyProject(stepOf('Tests', 'Test'), stepOf('Preview', 'Deploy')), {
            arguments: ['verify', '--step', 'Tests'],
            directory: scratch.directory(),
            variables: proofVariables,
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify', { event: 'Proof', steps: ['Tests'] }),
            startedJson('Tests', 'Test'),
            endedJson('Tests', 'Test', 'Passed'),
            notAskedJson('Preview', 'Deploy'),
            endJson('Passed'),
        ]);
    });
});
