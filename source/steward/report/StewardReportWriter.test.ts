// Holds the writer to its promise: whatever it writes reads back as Read, and whatever a reader would refuse it
// refuses first, naming the reader's own reason and field, with the report left as it was.

// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import type {
    DeclarationInterface,
    FailureInterface,
    InstallInterface,
    StewardReportObjectType,
} from '@nexus/source/steward/report/StewardReportObjects';
import type { ReasonType } from '@nexus/source/steward/report/StewardReportReasons';
import { Refusal } from '@nexus/source/steward/report/StewardReportReasons';
import { BaselineBound, MaximumCount } from '@nexus/source/steward/report/StewardReportShape';
import { EndLinePrefix, FrameLineBound } from '@nexus/source/steward/report/StewardReportWriter';
import { StewardReportWriterBroken } from '@nexus/source/steward/report/StewardReportWriterBroken';
import { StewardReportWriterClosed } from '@nexus/source/steward/report/StewardReportWriterClosed';
import type { ReportFormInterface } from '@nexus/source/steward/tests/StewardTestReportExamples';
import {
    checkCut,
    ExampleCommit,
    explainReport,
    FileForm,
    greenVerifyReport,
    LogForm,
    readReport,
    redReleaseReport,
    typedObjects,
    writeReport,
} from '@nexus/source/steward/tests/StewardTestReportExamples';
import type { SynchronousByteWriterInterface } from '@nexus/source/streams/SynchronousByteWriter';
import { MemorySynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/MemorySynchronousByteWriter';
import { Test } from '@nexus/source/testing/Test';

// A destination that keeps what it is written until its failingWrite'th write, which throws, as a closed pipe or
// a full disk does.
class FailingWriter implements SynchronousByteWriterInterface {
    readonly kept = new MemorySynchronousByteWriter();
    readonly failingWrite: number;
    writes = 0;

    constructor(failingWrite: number) {
        this.failingWrite = failingWrite;
    }

    write(bytes: Uint8Array): void {
        this.writes++;
        if(this.writes === this.failingWrite) {
            throw new Error('the disk is full');
        }
        this.kept.write(bytes);
    }
}

// The report written reads back as Read with the same typed objects, on a log and in a file, and the outcome and
// notes the exit and the report agree on.
Test.table(
    'a written report reads back',
    [
        { name: 'GreenVerify on a log', form: LogForm, report: greenVerifyReport, exit: 0, outcome: 'Passed' },
        { name: 'GreenVerify in a file', form: FileForm, report: greenVerifyReport, exit: 0, outcome: 'Passed' },
        { name: 'RedRelease on a log', form: LogForm, report: redReleaseReport, exit: 1, outcome: 'Failed' },
        { name: 'RedRelease in a file', form: FileForm, report: redReleaseReport, exit: 1, outcome: 'Failed' },
        { name: 'Explain on a log', form: LogForm, report: explainReport, exit: 0, outcome: 'Passed' },
        { name: 'Explain in a file', form: FileForm, report: explainReport, exit: 0, outcome: 'Passed' },
    ],
    function(_, row) {
        const objects = row.report();
        const result = readReport(row.form, writeReport(row.form, objects), { exit: row.exit });
        Assert.equal(typedObjects(result), objects);
        Assert.equal(result.outcome, row.outcome);
        Assert.equal(result.notes, []);
    },
);

// An object is on the log before the next is given, so a runner can tell people about it while the steward still
// runs, and the end line waits for close.
Test.case('the writer writes each object as it is given', function() {
    const memoryWriter = new MemorySynchronousByteWriter();
    const writer = LogForm.newWriter(memoryWriter);
    writer.write({ type: 'Begin', command: 'Verify', project: 'example' });
    Assert.equal(memoryWriter.text().startsWith('steward-report: 1 1/1 '), true);
    Assert.true(
        !memoryWriter.text().includes(EndLinePrefix),
        `the end line was written before close:\n${memoryWriter.text()}`,
    );
    writer.write({ type: 'StepStarted', name: 'Tests', phase: 'Test' });
    Assert.equal(memoryWriter.text().split('\n').length - 1, 2);
    writer.close();
    Assert.equal(memoryWriter.text().split('\n').at(-2)?.startsWith(`${EndLinePrefix} 2 `), true);
});

// An object too long for one frame line travels as several, each line within the bound, and reads back whole.
Test.case('the writer cuts a large object into frames', function() {
    const failure: FailureInterface = {
        type: 'Failure',
        step: 'Tests',
        message: '😀'.repeat(4000),
        lines: Array.from({ length: 30 }, function() {
            return '😀'.repeat(400);
        }),
    };
    const objects: StewardReportObjectType[] = [
        { type: 'Begin', command: 'Verify', project: 'example' },
        { type: 'StepStarted', name: 'Tests', phase: 'Test' },
        failure,
        { type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Failed', seconds: 1 },
        { type: 'End', outcome: 'Failed', seconds: 2 },
    ];
    const output = writeReport(LogForm, objects);
    // A log's frames are ASCII, so a line's characters are its bytes.
    const lines = bytesToUtf8(output).split('\n');
    for(const line of lines) {
        Assert.atMost(line.length, FrameLineBound, `a line is ${String(line.length)}`);
    }
    const framesOfObject3 = lines.filter(function(line) {
        return line.startsWith('steward-report: 3 ');
    }).length;
    Assert.atLeast(framesOfObject3, 5, `object 3 is in ${String(framesOfObject3)} frames`);
    Assert.equal(typedObjects(readReport(LogForm, output, { exit: 1 }))[2], failure);
});

// An object needing more than 64 pieces is refused on a log, where a reader couldn't hold it, with nothing of it
// written, and written in a file, where nothing bounds a line.
Test.case('the writer refuses an object past its pieces on a log only', function() {
    const explain: StewardReportObjectType = { type: 'Begin', command: 'Explain', project: 'example' };
    const declaration: StewardReportObjectType = {
        type: 'Declaration',
        commands: [],
        toolchains: new Map(),
        inputs: Array.from({ length: 2400 }, function() {
            return 'i'.repeat(400);
        }),
        metrics: [],
        events: [],
    };
    const memoryWriter = new MemorySynchronousByteWriter();
    const writer = LogForm.newWriter(memoryWriter);
    writer.write(explain);
    const refusal = Assert.throws(function() {
        writer.write(declaration);
    });
    Assert.instanceOf(refusal, Refusal, `the writer answered ${String(refusal)}`);
    Assert.equal(refusal.reason, 'ObjectTooLarge');
    Assert.equal(refusal.object, 2);
    Assert.missing(refusal.field);
    Assert.count(memoryWriter.writes, 1);

    const read = typedObjects(readReport(FileForm, writeReport(FileForm, [explain, declaration]), { exit: 0 }))[1];
    Assert.equal(read?.type === 'Declaration' ? read.inputs.length : 0, 2400);
});

const begin: StewardReportObjectType = { type: 'Begin', command: 'Verify', project: 'example' };

// A Failure's 45 lines: 44 short ones, each ending with a letter in turn, and a last one past the bound.
const manyLines: readonly string[] = [
    ...Array.from({ length: 44 }, function(_, index) {
        return 'l'.repeat(10) + String.fromCharCode(0x61 + (index % 26));
    }),
    'ü'.repeat(500),
];

// A report with a text past each bound, and a message held at its own.
const objectsPastTheirBounds: readonly StewardReportObjectType[] = [
    { type: 'Begin', command: 'Verify', project: 'p'.repeat(401) },
    { type: 'StepStarted', name: 'Tests', phase: 'Test' },
    { type: 'UnitEnded', step: 'Tests', name: 'unit', outcome: 'Passed', seconds: 1, why: 'w'.repeat(201) },
    { type: 'Finding', step: 'Tests', file: 'a.go', rule: 'Rule', message: 'é'.repeat(4000) },
    { type: 'Failure', step: 'Tests', message: 'é'.repeat(5000), lines: manyLines },
    { type: 'Event', name: 'Said', fields: [{ name: 'text', value: '😀'.repeat(401) }] },
    { type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Failed', seconds: 1 },
    { type: 'End', outcome: 'Failed', seconds: 2 },
];

// Every text bound: a text at its bound is kept whole, and a longer one is cut to it, counted in code points, ending
// with how long it was. A Failure keeps its last 30 lines, the first saying how many were cut.
Test.table(
    'the writer shortens text at its bounds',
    [
        { name: 'a log', form: LogForm },
        { name: 'a file', form: FileForm },
    ],
    function(_, row) {
        const read = typedObjects(readReport(row.form, writeReport(row.form, objectsPastTheirBounds), { exit: 1 }));
        const readBegin = read[0];
        const unit = read[2];
        const finding = read[3];
        const failure = read[4];
        const event = read[5];
        if(
            readBegin?.type !== 'Begin' ||
            unit?.type !== 'UnitEnded' ||
            finding?.type !== 'Finding' ||
            failure?.type !== 'Failure' ||
            event?.type !== 'Event'
        ) {
            throw new Error('the report read back holds other objects');
        }
        Assert.passes(checkCut('project', readBegin.project, 400, 401));
        Assert.passes(checkCut('why', unit.why, 200, 201));
        Assert.equal(finding.message, 'é'.repeat(4000));
        Assert.passes(checkCut('message', failure.message, 4000, 5000));
        Assert.equal(failure.lines?.length, 30);
        Assert.equal(failure.lines?.[0], '[the first 16 lines cut, from 45]');
        Assert.equal(failure.lines?.[1], manyLines[16]);
        Assert.passes(checkCut('last line', failure.lines?.[29], 400, 500));
        const said = event.fields[0]?.value;
        Assert.passes(checkCut('event text', typeof said === 'string' ? said : undefined, 400, 401));
    },
);

// A Skipped step's reason as a report written with it reads it back.
function reasonWrittenAs(form: ReportFormInterface, reason: string): string | undefined {
    const skipped: StewardReportObjectType[] = [
        begin,
        { type: 'StepEnded', name: 'Build', phase: 'Build', outcome: 'Skipped', seconds: 0, reason },
        { type: 'End', outcome: 'Passed', seconds: 1 },
    ];
    const ended = typedObjects(readReport(form, writeReport(form, skipped), { exit: 0 }))[1];
    if(ended?.type !== 'StepEnded') {
        throw new Error('the report read back holds another object');
    }
    return ended.reason;
}

// A Proof's Begin, the one run event beside Ask whose steps may say their scope.
const proofBegin: StewardReportObjectType = { type: 'Begin', command: 'Verify', project: 'example', event: 'Proof' };

// A Proof's step's scope as a report written with it reads it back.
function scopeWrittenAs(form: ReportFormInterface, scope: string): string | undefined {
    const scoped: StewardReportObjectType[] = [
        proofBegin,
        { type: 'StepStarted', name: 'Tests', phase: 'Test' },
        { type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Passed', seconds: 1, scope },
        { type: 'End', outcome: 'Passed', seconds: 2 },
    ];
    const ended = typedObjects(readReport(form, writeReport(form, scoped), { exit: 0 }))[2];
    if(ended?.type !== 'StepEnded') {
        throw new Error('the report read back holds another object');
    }
    return ended.scope;
}

// A step's name one character past its bound.
const longName = 's'.repeat(401);

// A part of a split verify built from the base, the second step it asks past its bound.
const part: readonly StewardReportObjectType[] = [
    {
        type: 'Begin',
        command: 'Verify',
        project: 'example',
        commit: ExampleCommit,
        base: '89abcdef0123456789abcdef0123456789abcdef',
        builtFrom: '89abcdef0123456789abcdef0123456789abcdef',
        steps: ['Tests', longName],
    },
    { type: 'StepEnded', name: 'Build', phase: 'Build', outcome: 'Skipped', seconds: 0, reason: 'not asked' },
    { type: 'StepStarted', name: 'Tests', phase: 'Test' },
    { type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Passed', seconds: 1 },
    { type: 'End', outcome: 'Passed', seconds: 2 },
];

const declarationWithInstall: DeclarationInterface = {
    type: 'Declaration',
    commands: [{ command: 'Verify', steps: [{ name: 'Tests', phase: 'Test' }] }],
    toolchains: new Map([['go', '1.27.4']]),
    inputs: [],
    metrics: [],
    events: [],
    builtFrom: 'Base',
    install: {
        paths: ['go.mod', 'go.sum'],
        modules: [
            { system: 'Git', name: 'libraries/structure', version: ExampleCommit },
            { system: 'Go', name: 'golang.org/x/sys', version: 'v0.30.0' },
        ],
    },
};

// An explain built from the base, its declaration holding an install.
const explainWithInstall: readonly StewardReportObjectType[] = [
    { type: 'Begin', command: 'Explain', project: 'example', builtFrom: ExampleCommit },
    declarationWithInstall,
    { type: 'End', outcome: 'Passed', seconds: 0.2 },
];

// A part of a split verify and an explain built from the base read back with every new field as written, a step
// asked cut at its bound as the step's own name is, and an install written exactly as given.
Test.group('the writer writes a part and an install', function() {
    Test.table(
        'a part reads back with its steps asked',
        [
            { name: 'a log', form: LogForm },
            { name: 'a file', form: FileForm },
        ],
        function(_, row) {
            const read = typedObjects(readReport(row.form, writeReport(row.form, part), { exit: 0 }));
            const readBegin = read[0];
            if(readBegin?.type !== 'Begin') {
                throw new Error('the report read back opens with another object');
            }
            Assert.equal(readBegin.steps?.[0], 'Tests');
            Assert.passes(checkCut('a step asked', readBegin.steps?.[1], 400, 401));
            Assert.equal(read.slice(1), part.slice(1));
        },
    );

    Test.table(
        'an install reads back as given',
        [
            { name: 'a log', form: LogForm },
            { name: 'a file', form: FileForm },
        ],
        function(_, row) {
            Assert.equal(
                typedObjects(readReport(row.form, writeReport(row.form, explainWithInstall), { exit: 0 })),
                explainWithInstall,
            );
        },
    );

    Test.table(
        "a step's reason past its bound is cut",
        [
            { name: 'a log', form: LogForm },
            { name: 'a file', form: FileForm },
        ],
        function(_, row) {
            Assert.passes(checkCut('reason', reasonWrittenAs(row.form, 'r'.repeat(401)), 400, 401));
        },
    );

    Test.table(
        "a run of breaking characters in a step's reason becomes one space",
        [
            { name: 'a log', form: LogForm },
            { name: 'a file', form: FileForm },
        ],
        function(_, row) {
            Assert.equal(reasonWrittenAs(row.form, 'the cache\r\n\u{2028}said nothing'), 'the cache said nothing');
        },
    );

    Test.table(
        "a run at either end of a step's reason is dropped",
        [
            { name: 'a log', form: LogForm },
            { name: 'a file', form: FileForm },
        ],
        function(_, row) {
            Assert.equal(reasonWrittenAs(row.form, '\t\u{200b}not asked\n'), 'not asked');
        },
    );

    // Ten byte order marks, `U+FEFF`, straddle the 400th character: cleaned first, they become one space and the
    // reason fits whole.
    Test.table(
        "a step's reason is cleaned before it is cut",
        [
            { name: 'a log', form: LogForm },
            { name: 'a file', form: FileForm },
        ],
        function(_, row) {
            const reason = `${'r'.repeat(395)}${'\u{feff}'.repeat(10)}rrrr`;
            Assert.equal(reasonWrittenAs(row.form, reason), `${'r'.repeat(395)} rrrr`);
        },
    );

    // A scope is a line as a reason is, so the writer cuts one past its bound rather than refusing it, and the step's
    // end is never lost for the words that say what it judged.
    Test.table(
        "a step's scope past its bound is cut, and its breaking characters become one space",
        [
            { name: 'a log', form: LogForm },
            { name: 'a file', form: FileForm },
        ],
        function(_, row) {
            Assert.passes(checkCut('scope', scopeWrittenAs(row.form, 's'.repeat(401)), 400, 401));
            Assert.equal(scopeWrittenAs(row.form, '3 of 9 packages:\nthe 1 changed'), '3 of 9 packages: the 1 changed');
        },
    );
});

const started: StewardReportObjectType = { type: 'StepStarted', name: 'Tests', phase: 'Test' };

const beginExplain: StewardReportObjectType = { type: 'Begin', command: 'Explain', project: 'example' };

// A declaration whose install is the one given, for the cases that hold the writer to an install's rules.
function declaredWithInstall(install: InstallInterface): DeclarationInterface {
    return { type: 'Declaration', commands: [], toolchains: new Map(), inputs: [], metrics: [], events: [], install };
}

// One object the writer refuses, after the objects written before it, with the reason and field a reader names.
interface RefusedCaseInterface {
    readonly before: readonly StewardReportObjectType[];
    readonly object: StewardReportObjectType;
    readonly reason: ReasonType;
    readonly field?: string;
}

// A refused object written on one form of report.
interface RefusedRowInterface {
    readonly name: string;
    readonly form: ReportFormInterface;
    readonly refused: RefusedCaseInterface;
}

// Each object the writer refuses, by the case it makes.
const refusedObjects = {
    firstNotBegin: { before: [], object: started, reason: 'FirstNotBegin' },
    secondBegin: { before: [begin], object: begin, reason: 'FirstNotBegin' },
    commitNotWhole: {
        before: [],
        object: { type: 'Begin', command: 'Verify', project: 'example', commit: '0123ABC' },
        reason: 'ValueNotInSet',
        field: 'commit',
    },
    pathOutsideTheProject: {
        before: [begin, started],
        object: { type: 'Finding', step: 'Tests', file: '../secret', rule: 'R', message: 'm' },
        reason: 'ValueNotInSet',
        field: 'file',
    },
    pathOnTheMachine: {
        before: [begin, started],
        object: { type: 'Finding', step: 'Tests', file: '/home/a.go', rule: 'R', message: 'm' },
        reason: 'ValueNotInSet',
        field: 'file',
    },
    artifactNamedByAPath: {
        before: [begin, started],
        object: { type: 'Artifact', step: 'Tests', name: 'a/b', bytes: 0, sha256: '0'.repeat(64) },
        reason: 'ValueNotInSet',
        field: 'name',
    },
    negativeSeconds: {
        before: [begin, started],
        object: { type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Passed', seconds: -1 },
        reason: 'ValueNotInSet',
        field: 'seconds',
    },
    secondsNotFinite: {
        before: [begin, started],
        object: {
            type: 'StepEnded',
            name: 'Tests',
            phase: 'Test',
            outcome: 'Passed',
            seconds: Number.POSITIVE_INFINITY,
        },
        reason: 'ValueNotInSet',
        field: 'seconds',
    },
    partNotANumber: {
        before: [begin, started],
        object: {
            type: 'StepEnded',
            name: 'Tests',
            phase: 'Test',
            outcome: 'Passed',
            seconds: 1,
            parts: [{ name: 'a', seconds: Number.NaN }],
        },
        reason: 'ValueNotInSet',
        field: 'parts.0.seconds',
    },
    measuredWithoutAValue: {
        before: [begin],
        object: { type: 'Metric', name: 'm', unit: 's', better: 'Lower', measured: 'Measured' },
        reason: 'FieldMissing',
        field: 'value',
    },
    unchangedWithAValue: {
        before: [begin],
        object: { type: 'Metric', name: 'm', value: 1, unit: 's', better: 'Lower', measured: 'Unchanged' },
        reason: 'FieldUnknown',
        field: 'value',
    },
    countPastWhatAFloatHolds: {
        before: [begin],
        object: { type: 'Count', name: 'c', value: MaximumCount + 1 },
        reason: 'ValueNotInSet',
        field: 'value',
    },
    countNotWhole: {
        before: [begin],
        object: { type: 'Count', name: 'c', value: 1.5 },
        reason: 'FieldWrongType',
        field: 'value',
    },
    shardPastItsCount: {
        before: [begin, started],
        object: {
            type: 'UnitEnded',
            step: 'Tests',
            name: 'u',
            outcome: 'Passed',
            seconds: 0,
            shard: { index: 4, of: 3 },
        },
        reason: 'ValueNotInSet',
        field: 'shard.index',
    },
    eventNameNotPascalCase: {
        before: [begin],
        object: { type: 'Event', name: 'built', fields: [] },
        reason: 'ValueNotInSet',
        field: 'name',
    },
    tooManyEventFields: {
        before: [begin],
        object: {
            type: 'Event',
            name: 'Built',
            fields: Array.from({ length: 17 }, function(_, index) {
                return { name: `field${String(index)}`, value: true };
            }),
        },
        reason: 'FieldPastBound',
        field: 'fields',
    },
    baselineNotJson: {
        before: [begin],
        object: { type: 'Baseline', value: '{"a":1} {"b":2}' },
        reason: 'NotJson',
    },
    baselinePastItsBound: {
        before: [begin],
        object: { type: 'Baseline', value: `"${'b'.repeat(BaselineBound)}"` },
        reason: 'FieldPastBound',
        field: 'value',
    },
    stepUnknown: {
        before: [begin],
        object: { type: 'Count', name: 'c', value: 0, step: 'Nowhere' },
        reason: 'StepUnknown',
        field: 'step',
    },
    stepsThatOverlap: {
        before: [begin, started],
        object: { type: 'StepStarted', name: 'Build', phase: 'Build' },
        reason: 'StepOverlaps',
    },
    landingOutsideVerify: {
        before: [{ type: 'Begin', command: 'Measure', project: 'example' }],
        object: { type: 'Landing', tree: ExampleCommit, message: 'm' },
        reason: 'ObjectMisplaced',
    },
    declarationOutsideExplain: {
        before: [begin],
        object: { type: 'Declaration', commands: [], toolchains: new Map(), inputs: [], metrics: [], events: [] },
        reason: 'ObjectMisplaced',
    },
    objectAfterEnd: {
        before: [begin, { type: 'End', outcome: 'Passed', seconds: 1 }],
        object: { type: 'Count', name: 'c', value: 0 },
        reason: 'ObjectMisplaced',
    },
    stepsEmpty: {
        before: [],
        object: { type: 'Begin', command: 'Verify', project: 'example', steps: [] },
        reason: 'ValueNotInSet',
        field: 'steps',
    },
    stepAskedTwice: {
        before: [],
        object: { type: 'Begin', command: 'Verify', project: 'example', steps: ['Build', 'Build'] },
        reason: 'ValueNotInSet',
        field: 'steps.1',
    },
    builtFromNotACommit: {
        before: [],
        object: { type: 'Begin', command: 'Verify', project: 'example', builtFrom: 'Base' },
        reason: 'ValueNotInSet',
        field: 'builtFrom',
    },
    reasonOnAPassedStep: {
        before: [begin, started],
        object: { type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Passed', seconds: 1, reason: 'r' },
        reason: 'FieldUnknown',
        field: 'reason',
    },
    scopeInALand: {
        before: [{ type: 'Begin', command: 'Verify', project: 'example', event: 'Land' }, started],
        object: { type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Passed', seconds: 1, scope: 's' },
        reason: 'FieldUnknown',
        field: 'scope',
    },
    scopeOnASkippedStep: {
        before: [proofBegin],
        object: { type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Skipped', seconds: 0, scope: 's' },
        reason: 'FieldUnknown',
        field: 'scope',
    },
    installPathOutsideItsGrammar: {
        before: [beginExplain],
        object: declaredWithInstall({ paths: ['go mod'], modules: [] }),
        reason: 'ValueNotInSet',
        field: 'install.paths.0',
    },
    installPathsOutOfOrder: {
        before: [beginExplain],
        object: declaredWithInstall({ paths: ['go.sum', 'go.mod'], modules: [] }),
        reason: 'ValueNotInSet',
        field: 'install.paths.1',
    },
    gitModuleVersionNotACommit: {
        before: [beginExplain],
        object: declaredWithInstall({ paths: [], modules: [{ system: 'Git', name: 'structure', version: 'main' }] }),
        reason: 'ValueNotInSet',
        field: 'install.modules.0.version',
    },
    modulesOutOfOrder: {
        before: [beginExplain],
        object: declaredWithInstall({
            paths: [],
            modules: [
                { system: 'Npm', name: 'typescript', version: '5.7.2' },
                { system: 'Go', name: 'golang.org/x/sys', version: 'v0.30.0' },
            ],
        }),
        reason: 'ValueNotInSet',
        field: 'install.modules.1',
    },
    moduleVersionPastItsBound: {
        before: [beginExplain],
        object: declaredWithInstall({ paths: [], modules: [{ system: 'Npm', name: 'n', version: 'v'.repeat(401) }] }),
        reason: 'FieldPastBound',
        field: 'install.modules.0.version',
    },
} satisfies Readonly<Record<string, RefusedCaseInterface>>;

// The writer refuses what a reader would, with the reader's reason, the object's number and the field, writes
// nothing of the refused object, and the report goes on: it closes and reads whole with only what came before.
Test.table(
    'the writer refuses what a reader would',
    [
        { name: 'FirstNotBegin on a log', form: LogForm, refused: refusedObjects.firstNotBegin },
        { name: 'FirstNotBegin in a file', form: FileForm, refused: refusedObjects.firstNotBegin },
        { name: 'SecondBegin on a log', form: LogForm, refused: refusedObjects.secondBegin },
        { name: 'SecondBegin in a file', form: FileForm, refused: refusedObjects.secondBegin },
        { name: 'CommitNotWhole on a log', form: LogForm, refused: refusedObjects.commitNotWhole },
        { name: 'CommitNotWhole in a file', form: FileForm, refused: refusedObjects.commitNotWhole },
        { name: 'PathOutsideTheProject on a log', form: LogForm, refused: refusedObjects.pathOutsideTheProject },
        { name: 'PathOutsideTheProject in a file', form: FileForm, refused: refusedObjects.pathOutsideTheProject },
        { name: 'PathOnTheMachine on a log', form: LogForm, refused: refusedObjects.pathOnTheMachine },
        { name: 'PathOnTheMachine in a file', form: FileForm, refused: refusedObjects.pathOnTheMachine },
        { name: 'ArtifactNamedByAPath on a log', form: LogForm, refused: refusedObjects.artifactNamedByAPath },
        { name: 'ArtifactNamedByAPath in a file', form: FileForm, refused: refusedObjects.artifactNamedByAPath },
        { name: 'NegativeSeconds on a log', form: LogForm, refused: refusedObjects.negativeSeconds },
        { name: 'NegativeSeconds in a file', form: FileForm, refused: refusedObjects.negativeSeconds },
        { name: 'SecondsNotFinite on a log', form: LogForm, refused: refusedObjects.secondsNotFinite },
        { name: 'SecondsNotFinite in a file', form: FileForm, refused: refusedObjects.secondsNotFinite },
        { name: 'PartNotANumber on a log', form: LogForm, refused: refusedObjects.partNotANumber },
        { name: 'PartNotANumber in a file', form: FileForm, refused: refusedObjects.partNotANumber },
        { name: 'MeasuredWithoutAValue on a log', form: LogForm, refused: refusedObjects.measuredWithoutAValue },
        { name: 'MeasuredWithoutAValue in a file', form: FileForm, refused: refusedObjects.measuredWithoutAValue },
        { name: 'UnchangedWithAValue on a log', form: LogForm, refused: refusedObjects.unchangedWithAValue },
        { name: 'UnchangedWithAValue in a file', form: FileForm, refused: refusedObjects.unchangedWithAValue },
        { name: 'CountPastWhatAFloatHolds on a log', form: LogForm, refused: refusedObjects.countPastWhatAFloatHolds },
        {
            name: 'CountPastWhatAFloatHolds in a file',
            form: FileForm,
            refused: refusedObjects.countPastWhatAFloatHolds,
        },
        { name: 'CountNotWhole on a log', form: LogForm, refused: refusedObjects.countNotWhole },
        { name: 'CountNotWhole in a file', form: FileForm, refused: refusedObjects.countNotWhole },
        { name: 'ShardPastItsCount on a log', form: LogForm, refused: refusedObjects.shardPastItsCount },
        { name: 'ShardPastItsCount in a file', form: FileForm, refused: refusedObjects.shardPastItsCount },
        { name: 'EventNameNotPascalCase on a log', form: LogForm, refused: refusedObjects.eventNameNotPascalCase },
        { name: 'EventNameNotPascalCase in a file', form: FileForm, refused: refusedObjects.eventNameNotPascalCase },
        { name: 'TooManyEventFields on a log', form: LogForm, refused: refusedObjects.tooManyEventFields },
        { name: 'TooManyEventFields in a file', form: FileForm, refused: refusedObjects.tooManyEventFields },
        { name: 'BaselineNotJson on a log', form: LogForm, refused: refusedObjects.baselineNotJson },
        { name: 'BaselineNotJson in a file', form: FileForm, refused: refusedObjects.baselineNotJson },
        { name: 'BaselinePastItsBound on a log', form: LogForm, refused: refusedObjects.baselinePastItsBound },
        { name: 'BaselinePastItsBound in a file', form: FileForm, refused: refusedObjects.baselinePastItsBound },
        { name: 'StepUnknown on a log', form: LogForm, refused: refusedObjects.stepUnknown },
        { name: 'StepUnknown in a file', form: FileForm, refused: refusedObjects.stepUnknown },
        { name: 'StepsThatOverlap on a log', form: LogForm, refused: refusedObjects.stepsThatOverlap },
        { name: 'StepsThatOverlap in a file', form: FileForm, refused: refusedObjects.stepsThatOverlap },
        { name: 'LandingOutsideVerify on a log', form: LogForm, refused: refusedObjects.landingOutsideVerify },
        { name: 'LandingOutsideVerify in a file', form: FileForm, refused: refusedObjects.landingOutsideVerify },
        {
            name: 'DeclarationOutsideExplain on a log',
            form: LogForm,
            refused: refusedObjects.declarationOutsideExplain,
        },
        {
            name: 'DeclarationOutsideExplain in a file',
            form: FileForm,
            refused: refusedObjects.declarationOutsideExplain,
        },
        { name: 'ObjectAfterEnd on a log', form: LogForm, refused: refusedObjects.objectAfterEnd },
        { name: 'ObjectAfterEnd in a file', form: FileForm, refused: refusedObjects.objectAfterEnd },
        { name: 'StepsEmpty on a log', form: LogForm, refused: refusedObjects.stepsEmpty },
        { name: 'StepsEmpty in a file', form: FileForm, refused: refusedObjects.stepsEmpty },
        { name: 'StepAskedTwice on a log', form: LogForm, refused: refusedObjects.stepAskedTwice },
        { name: 'StepAskedTwice in a file', form: FileForm, refused: refusedObjects.stepAskedTwice },
        { name: 'BuiltFromNotACommit on a log', form: LogForm, refused: refusedObjects.builtFromNotACommit },
        { name: 'BuiltFromNotACommit in a file', form: FileForm, refused: refusedObjects.builtFromNotACommit },
        { name: 'ReasonOnAPassedStep on a log', form: LogForm, refused: refusedObjects.reasonOnAPassedStep },
        { name: 'ReasonOnAPassedStep in a file', form: FileForm, refused: refusedObjects.reasonOnAPassedStep },
        { name: 'ScopeInALand on a log', form: LogForm, refused: refusedObjects.scopeInALand },
        { name: 'ScopeInALand in a file', form: FileForm, refused: refusedObjects.scopeInALand },
        { name: 'ScopeOnASkippedStep on a log', form: LogForm, refused: refusedObjects.scopeOnASkippedStep },
        { name: 'ScopeOnASkippedStep in a file', form: FileForm, refused: refusedObjects.scopeOnASkippedStep },
        {
            name: 'InstallPathOutsideItsGrammar on a log',
            form: LogForm,
            refused: refusedObjects.installPathOutsideItsGrammar,
        },
        {
            name: 'InstallPathOutsideItsGrammar in a file',
            form: FileForm,
            refused: refusedObjects.installPathOutsideItsGrammar,
        },
        { name: 'InstallPathsOutOfOrder on a log', form: LogForm, refused: refusedObjects.installPathsOutOfOrder },
        { name: 'InstallPathsOutOfOrder in a file', form: FileForm, refused: refusedObjects.installPathsOutOfOrder },
        {
            name: 'GitModuleVersionNotACommit on a log',
            form: LogForm,
            refused: refusedObjects.gitModuleVersionNotACommit,
        },
        {
            name: 'GitModuleVersionNotACommit in a file',
            form: FileForm,
            refused: refusedObjects.gitModuleVersionNotACommit,
        },
        { name: 'ModulesOutOfOrder on a log', form: LogForm, refused: refusedObjects.modulesOutOfOrder },
        { name: 'ModulesOutOfOrder in a file', form: FileForm, refused: refusedObjects.modulesOutOfOrder },
        {
            name: 'ModuleVersionPastItsBound on a log',
            form: LogForm,
            refused: refusedObjects.moduleVersionPastItsBound,
        },
        {
            name: 'ModuleVersionPastItsBound in a file',
            form: FileForm,
            refused: refusedObjects.moduleVersionPastItsBound,
        },
    ],
    function(_, row: RefusedRowInterface) {
        const memoryWriter = new MemorySynchronousByteWriter();
        const writer = row.form.newWriter(memoryWriter);
        for(const object of row.refused.before) {
            writer.write(object);
        }
        const written = memoryWriter.writes.length;
        const refusal = Assert.throws(function() {
            writer.write(row.refused.object);
        });
        Assert.instanceOf(refusal, Refusal, `the writer answered ${String(refusal)}`);
        Assert.equal(refusal.reason, row.refused.reason);
        Assert.equal(refusal.field, row.refused.field);
        Assert.equal(refusal.object, row.refused.before.length + 1);
        Assert.equal(refusal.line, 0);
        Assert.equal(refusal.early, row.refused.before.length);
        Assert.count(memoryWriter.writes, written);
        if(row.refused.before.length === 0) {
            return;
        }
        writer.close();
        const result = row.form.read(memoryWriter.bytes(), {});
        Assert.equal(result.answer, 'Read', result.answer === 'Refused' ? result.refusal.message : '');
        Assert.count(result.objects, row.refused.before.length);
    },
);

// A refused object takes no number: the next valid object is written in its place and the report reads whole.
Test.table(
    'the next write after a refusal',
    [
        { name: 'a log', form: LogForm },
        { name: 'a file', form: FileForm },
    ],
    function(_, row) {
        const memoryWriter = new MemorySynchronousByteWriter();
        const writer = row.form.newWriter(memoryWriter);
        const ended: StewardReportObjectType = {
            type: 'StepEnded',
            name: 'Tests',
            phase: 'Test',
            outcome: 'Passed',
            seconds: 1,
        };
        writer.write(begin);
        writer.write(started);
        const refusal = Assert.throws(function() {
            writer.write({ type: 'StepEnded', name: 'Tests', phase: 'Test', outcome: 'Passed', seconds: -1 });
        });
        Assert.instanceOf(refusal, Refusal, `the writer answered ${String(refusal)}`);
        Assert.equal(refusal.reason, 'ValueNotInSet');
        Assert.equal(refusal.object, 3);
        writer.write(ended);
        writer.write({ type: 'End', outcome: 'Passed', seconds: 2 });
        writer.close();
        const result = readReport(row.form, memoryWriter.bytes(), { exit: 0 });
        Assert.equal(result.outcome, 'Passed');
        Assert.equal(result.notes, []);
        Assert.equal(
            result.objects.map(function(read) {
                return read.number;
            }),
            [1, 2, 3, 4],
        );
        Assert.equal(result.objects[2]?.object, ended);
    },
);

// A report with no objects is refused, since it would read as none, and the writer stays open; a closed writer
// writes nothing more, and a report closed without End still reads, saying so.
Test.table(
    'closing the writer',
    [
        { name: 'a log', form: LogForm },
        { name: 'a file', form: FileForm },
    ],
    function(_, row) {
        const memoryWriter = new MemorySynchronousByteWriter();
        const writer = row.form.newWriter(memoryWriter);
        const empty = Assert.throws(function() {
            writer.close();
        });
        Assert.instanceOf(empty, Refusal, `an empty close answered ${String(empty)}`);
        Assert.equal(empty.reason, 'FirstNotBegin');
        Assert.equal(empty.object, 0);
        Assert.missing(empty.field);
        Assert.equal(empty.early, 0);
        Assert.count(memoryWriter.writes, 0);

        writer.write(begin);
        writer.close();
        const written = memoryWriter.writes.length;
        Assert.instanceOf(
            Assert.throws(function() {
                writer.write({ type: 'End', outcome: 'Passed', seconds: 0 });
            }),
            StewardReportWriterClosed,
            'a write after close did not answer WriterClosed',
        );
        Assert.instanceOf(
            Assert.throws(function() {
                writer.close();
            }),
            StewardReportWriterClosed,
            'a second close did not answer WriterClosed',
        );
        Assert.count(memoryWriter.writes, written);

        const result = readReport(row.form, memoryWriter.bytes(), { exit: 0 });
        Assert.equal(result.outcome, 'Failed');
        Assert.equal(result.notes, [{ kind: 'EndMissing' }]);
    },
);

// A destination that throws breaks the writer: the call that met it answers StewardReportWriterBroken saying what it
// was writing and why, and every later write and close answers the same, since an object half written can't read whole.
Test.group('a destination that throws breaks the writer', function() {
    Test.table(
        'writing an object',
        [
            { name: 'a log', form: LogForm },
            { name: 'a file', form: FileForm },
        ],
        function(_, row) {
            const failingWriter = new FailingWriter(2);
            const writer = row.form.newWriter(failingWriter);
            writer.write(begin);
            const broken = Assert.throws(function() {
                writer.write(started);
            });
            Assert.instanceOf(broken, StewardReportWriterBroken, `a failed destination answered ${String(broken)}`);
            Assert.equal(broken.message, 'report: writing object 2: the disk is full');
            Assert.equal(
                Assert.throws(function() {
                    writer.write(started);
                }),
                broken,
            );
            Assert.equal(
                Assert.throws(function() {
                    writer.close();
                }),
                broken,
            );
            Assert.equal(failingWriter.writes, 2);
        },
    );

    Test.case('writing the end line', function() {
        const failingWriter = new FailingWriter(2);
        const writer = LogForm.newWriter(failingWriter);
        writer.write(begin);
        const broken = Assert.throws(function() {
            writer.close();
        });
        Assert.instanceOf(broken, StewardReportWriterBroken, `a failed end line answered ${String(broken)}`);
        Assert.equal(broken.message, 'report: writing the end line: the disk is full');
        Assert.equal(
            Assert.throws(function() {
                writer.close();
            }),
            broken,
        );
        // Without its end line the log keeps nothing.
        const result = LogForm.read(failingWriter.kept.bytes(), {});
        Assert.equal(result.answer === 'Refused' ? result.refusal.reason : result.answer, 'EndLineMissing');
    });
});
