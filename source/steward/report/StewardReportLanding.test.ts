// Holds takeLanding to contract/Report.md's Taking a landing: a verify's Landing is taken only when its report passed
// and every step that skipped is one the base's own plan names in Measure, with the Landing naming exactly those, and
// held otherwise with the first reason of the table that holds. The phase is the plan's, never the report's.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import type { LandingAnswerType } from '@nexus/source/steward/report/StewardReportLanding';
import { takeLanding } from '@nexus/source/steward/report/StewardReportLanding';
import type {
    DeclaredStepInterface,
    LandingInterface,
    PhaseType,
    StewardReportObjectType,
} from '@nexus/source/steward/report/StewardReportObjects';
import { FileForm, writeReport } from '@nexus/source/steward/tests/StewardTestReportExamples';
import { Test } from '@nexus/source/testing/Test';

const tree = '89abcdef0123456789abcdef0123456789abcdef';

// The base steward's explain report, its verify holding the steps given, as a runner keeps it.
function planOf(...steps: DeclaredStepInterface[]): Uint8Array {
    return writeReport(FileForm, [
        { type: 'Begin', command: 'Explain', project: 'example' },
        {
            type: 'Declaration',
            commands: [{ command: 'Verify', steps }],
            toolchains: new Map(),
            inputs: [],
            metrics: [],
            events: [],
        },
        { type: 'End', outcome: 'Passed', seconds: 0.1 },
    ]);
}

// The base's plan: tests, then a measurement.
const plan = planOf({ name: 'Tests', phase: 'Test' }, { name: 'Speed', phase: 'Measure' });

// One step of a verify's report, as it ended: Passed, or Skipped with a reason, in the phase the report names.
interface EndedStepInterface {
    readonly name: string;
    readonly phase: PhaseType;
    readonly skipped?: string;
}

// A verify's report of a Land: each step as given, then the Landing, written as the candidate's steward writes it.
function landed(steps: readonly EndedStepInterface[], measureSkipped?: LandingInterface['measureSkipped']): Uint8Array {
    const objects: StewardReportObjectType[] = [{ type: 'Begin', command: 'Verify', project: 'example' }];
    for(const step of steps) {
        objects.push({ type: 'StepStarted', name: step.name, phase: step.phase });
        objects.push({
            type: 'StepEnded',
            name: step.name,
            phase: step.phase,
            outcome: step.skipped === undefined ? 'Passed' : 'Skipped',
            seconds: 1,
            ...(step.skipped === undefined ? {} : { reason: step.skipped }),
        });
    }
    objects.push({
        type: 'Landing',
        tree,
        message: 'Stamp the version',
        ...(measureSkipped === undefined ? {} : { measureSkipped }),
    });
    objects.push({ type: 'End', outcome: 'Passed', seconds: 2 });
    return writeReport(FileForm, objects);
}

function held(answer: LandingAnswerType): string {
    return answer.answer === 'Held' ? `${answer.reason}${answer.step === undefined ? '' : ` ${answer.step}`}` : 'Lands';
}

Test.group('takeLanding', function() {
    Test.case('lands a verify whose measurement the plan names skipped, the landing naming it', function() {
        const answer = takeLanding(
            plan,
            landed(
                [
                    { name: 'Tests', phase: 'Test' },
                    { name: 'Speed', phase: 'Measure', skipped: 'the box is busy' },
                ],
                [{ step: 'Speed', reason: 'the box is busy' }],
            ),
            0,
        );
        Assert.equal(answer.answer, 'Lands');
        Assert.equal(answer.answer === 'Lands' ? answer.landing.measureSkipped : undefined, [
            { step: 'Speed', reason: 'the box is busy' },
        ]);
        Assert.equal(held(takeLanding(plan, landed([{ name: 'Tests', phase: 'Test' }]))), 'Lands');
    });

    // The runner reads the phase from the base's plan: a step the candidate moved into Measure, so its report shows a
    // Measure skip the writer let through, is held as the skip of a step that judges the change.
    Test.case('holds a skip in a phase the candidate moved into measure', function() {
        const report = landed(
            [
                { name: 'Tests', phase: 'Measure', skipped: 'no tests today' },
                { name: 'Speed', phase: 'Measure' },
            ],
            [{ step: 'Tests', reason: 'no tests today' }],
        );
        Assert.equal(held(takeLanding(plan, report)), 'StepSkipped Tests');
    });

    Test.case('holds a skip of a step the plan does not hold', function() {
        const report = landed(
            [
                { name: 'Tests', phase: 'Test' },
                { name: 'Warmth', phase: 'Measure', skipped: 'too cold' },
            ],
            [{ step: 'Warmth', reason: 'too cold' }],
        );
        Assert.equal(held(takeLanding(plan, report)), 'StepNotPlanned Warmth');
    });

    // The table's reasons are taken in order, every skipped step for one before the next, so a step the plan holds in
    // Test is named before an earlier one it doesn't hold.
    Test.case('names a step skipped outside measure before one not planned', function() {
        const report = landed(
            [
                { name: 'Warmth', phase: 'Measure', skipped: 'too cold' },
                { name: 'Tests', phase: 'Measure', skipped: 'no tests today' },
            ],
            [
                { step: 'Warmth', reason: 'too cold' },
                { step: 'Tests', reason: 'no tests today' },
            ],
        );
        Assert.equal(held(takeLanding(plan, report)), 'StepSkipped Tests');
    });

    Test.case('holds a landing that names the measurements skipped otherwise', function() {
        const steps: EndedStepInterface[] = [
            { name: 'Tests', phase: 'Test' },
            { name: 'Speed', phase: 'Measure', skipped: 'the box is busy' },
        ];
        Assert.equal(held(takeLanding(plan, landed(steps))), 'MeasureSkippedDisagrees');
        Assert.equal(
            held(takeLanding(plan, landed(steps, [{ step: 'Speed', reason: 'another reason' }]))),
            'MeasureSkippedDisagrees',
        );
        Assert.equal(
            held(takeLanding(plan, landed([{ name: 'Tests', phase: 'Test' }], [{ step: 'Speed', reason: 'busy' }]))),
            'MeasureSkippedDisagrees',
        );
    });

    Test.case('holds a report that does not read, did not pass, or holds no landing', function() {
        const green = landed([{ name: 'Tests', phase: 'Test' }]);
        Assert.equal(held(takeLanding(plan, utf8ToBytes('not a report\n'))), 'ReportUnread');
        Assert.equal(held(takeLanding(plan, green, 1)), 'ReportUnread');
        const noLanding = writeReport(FileForm, [
            { type: 'Begin', command: 'Verify', project: 'example' },
            { type: 'End', outcome: 'Passed', seconds: 1 },
        ]);
        Assert.equal(held(takeLanding(plan, noLanding)), 'ReportUnread');
        // A Landing after a skip in Test is misplaced, so the report itself doesn't read.
        const misplaced = utf8ToBytes(
            [
                '{"type":"Begin","format":"StewardReport","version":1,"command":"Verify","project":"example"}',
                '{"type":"StepEnded","name":"Tests","phase":"Test","outcome":"Skipped","seconds":0,"reason":"no display"}',
                `{"type":"Landing","tree":"${tree}","message":"Stamp the version"}`,
                '{"type":"End","outcome":"Passed","seconds":1}',
                '',
            ].join('\n'),
        );
        Assert.equal(held(takeLanding(plan, misplaced)), 'ReportUnread');
    });

    Test.case('holds against a plan that does not read, is no explain, or holds no verify', function() {
        const green = landed([{ name: 'Tests', phase: 'Test' }]);
        Assert.equal(held(takeLanding(utf8ToBytes('{}\n'), green)), 'PlanUnread');
        Assert.equal(held(takeLanding(green, green)), 'PlanUnread');
        const measureOnly = writeReport(FileForm, [
            { type: 'Begin', command: 'Explain', project: 'example' },
            {
                type: 'Declaration',
                commands: [{ command: 'Measure', steps: [{ name: 'Speed', phase: 'Measure' }] }],
                toolchains: new Map(),
                inputs: [],
                metrics: [],
                events: [],
            },
            { type: 'End', outcome: 'Passed', seconds: 0.1 },
        ]);
        Assert.equal(held(takeLanding(measureOnly, green)), 'PlanUnread');
    });
});
