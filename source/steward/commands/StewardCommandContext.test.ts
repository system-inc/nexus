// Holds what a step adds to the report through its StewardCommandContext to contract/Commands.md: units, counts,
// findings, metrics, events and a baseline under the step's own name, a landing written only after every step passed on
// a Land of every step, and generate's files written in place and removed, failing on drift.

// Dependencies - Node
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    base64Of,
    ExampleLandingTree,
    GeneratedTree,
    generatingProject,
    landingProject,
    measuredProject,
    pruningProject,
    StaleTree,
} from '@nexus/source/steward/tests/StewardTestCommandExamples';
import { runCommand, stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { decodeJsonValue } from '@nexus/source/steward/tests/StewardTestJson';
import type { ReportJsonType } from '@nexus/source/steward/tests/StewardTestReportJson';
import {
    beginJson,
    endedJson,
    endJson,
    failureJson,
    filesUnder,
    reportJsonOf,
    skippedJson,
    startedJson,
} from '@nexus/source/steward/tests/StewardTestReportJson';
import { layFiles, Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';

const scratch = new Scratch('steward-context-');

Test.afterAll(function() {
    scratch.remove();
});

// The message an object of a report holds, empty when it holds none. The contract leaves a Failure's and a Generated
// Finding's message to the implementation's own wording, so a case holds the message to what it must name, then the
// object whole with the message it read.
function messageOf(object: ReportJsonType | undefined): string {
    const message = object?.message;
    return typeof message === 'string' ? message : '';
}

Test.group('steps, their order, and the exit each outcome names', function() {
    // A green verify: every step passes, each object a step adds is recorded under its name, exit 0.
    Test.case('verify passes', async function() {
        const project = verifyProject(
            stepOf('Compile', 'Build', async function(context) {
                context.unit({
                    name: 'reader',
                    outcome: 'Passed',
                    seconds: 1.5,
                    why: 'its imports changed',
                    shard: { index: 1, of: 2 },
                    slowest: { name: 'TestFrames', seconds: 0.5 },
                });
                context.count('packages', 3);
                return undefined;
            }),
            stepOf('Tests', 'Test', async function(context) {
                context.finding({
                    file: 'reader/frames.go',
                    line: 12,
                    column: 4,
                    rule: 'no-shadow',
                    message: 'lines shadows the outer lines',
                });
                return undefined;
            }),
        );
        const ran = await runCommand(project, { arguments: ['verify'], directory: scratch.directory() });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Verify'),
            startedJson('Compile', 'Build'),
            {
                type: 'UnitEnded',
                step: 'Compile',
                name: 'reader',
                outcome: 'Passed',
                seconds: 1.5,
                why: 'its imports changed',
                shard: { index: 1, of: 2 },
                slowest: { name: 'TestFrames', seconds: 0.5 },
            },
            { type: 'Count', name: 'packages', value: 3, step: 'Compile' },
            endedJson('Compile', 'Build', 'Passed'),
            startedJson('Tests', 'Test'),
            {
                type: 'Finding',
                step: 'Tests',
                file: 'reader/frames.go',
                line: 12,
                column: 4,
                rule: 'no-shadow',
                message: 'lines shadows the outer lines',
            },
            endedJson('Tests', 'Test', 'Passed'),
            endJson('Passed'),
        ]);
    });

    // measure hands its step the baseline the runner gave, and records each metric, taken or not, a declared event and
    // the next baseline.
    Test.case('measure passes', async function() {
        const project = measuredProject(async function(context) {
            const handed = context.inputs.baseline;
            if(
                handed === undefined ||
                !NodeUtil.isDeepStrictEqual(
                    decodeJsonValue(handed, 'the baseline handed'),
                    decodeJsonValue('{"warm root":0.5}', 'the expected baseline'),
                )
            ) {
                throw new Error(`the step was handed the baseline ${handed ?? 'none'}, and expected {"warm root":0.5}`);
            }
            context.metric({ name: 'warm root', value: 0.42, unit: 's', better: 'Lower', measured: 'Measured' });
            context.metric({ name: 'cold root', unit: 's', better: 'Lower', measured: 'NotQuiet' });
            context.event({
                name: 'BlockBuilt',
                fields: [
                    { name: 'block', value: 'stage3' },
                    { name: 'units', value: 120 },
                    { name: 'vouched', value: true },
                ],
            });
            context.baseline('{"warm root":0.42}');
            return undefined;
        });
        const ran = await runCommand(project, {
            arguments: ['measure'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_BASELINE', base64Of('{"warm root":0.5}')]]),
        });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Measure'),
            startedJson('Quiet', 'Preflight'),
            endedJson('Quiet', 'Preflight', 'Passed'),
            startedJson('Speed', 'Measure'),
            { type: 'Metric', name: 'warm root', value: 0.42, unit: 's', better: 'Lower', measured: 'Measured' },
            { type: 'Metric', name: 'cold root', unit: 's', better: 'Lower', measured: 'NotQuiet' },
            { type: 'Event', name: 'BlockBuilt', fields: { block: 'stage3', units: 120, vouched: true } },
            { type: 'Baseline', value: { 'warm root': 0.42 } },
            endedJson('Speed', 'Measure', 'Passed'),
            endJson('Passed'),
        ]);
    });
});

Test.group('events', function() {
    // On a Land event whose every step passed, the Landing a step asked for is written after the last step.
    Test.case('lands after every step passed', async function() {
        const ran = await runCommand(landingProject(), {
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
            { type: 'Landing', tree: ExampleLandingTree, message: 'Stamp the version' },
            endJson('Passed'),
        ]);
    });

    // On a Land event, a step that fails after a landing was asked for leaves no Landing in the report.
    Test.case('lands nothing after a failure', async function() {
        const project = landingProject(async function() {
            throw new Error('a test failed');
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
            failureJson('Tests', 'a test failed'),
            endedJson('Tests', 'Test', 'Failed'),
            endJson('Failed'),
        ]);
    });

    // Only a Land event lands: asked for on a Push, the landing is refused to the step that asked, which fails with
    // that refusal, and the report holds no Landing.
    Test.case('refuses a landing on push', async function() {
        const ran = await runCommand(landingProject(), {
            arguments: ['verify'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_EVENT', 'Push']]),
        });
        Assert.equal(ran.exit, 1);
        const objects = reportJsonOf(ran);
        const message = messageOf(objects[2]);
        Assert.matches(message, /only a Land event lands a change/u);
        Assert.equal(objects, [
            beginJson('Verify', { event: 'Push' }),
            startedJson('Stamp', 'Build'),
            failureJson('Stamp', message),
            endedJson('Stamp', 'Build', 'Failed'),
            skippedJson('Tests', 'Test', 'after the run failed at Stamp'),
            endJson('Failed'),
        ]);
    });
});

Test.group('generate', function() {
    // generate writes every generated file in place, records a Generated Finding for each whose bytes changed, fails no
    // step, and ends Failed on its findings, exit 1.
    Test.case('generate fails on drift', async function() {
        const directory = scratch.directory();
        layFiles(directory, StaleTree);
        const ran = await runCommand(generatingProject(), { arguments: ['generate'], directory });
        Assert.equal(ran.exit, 1);
        const objects = reportJsonOf(ran);
        const tableMessage = messageOf(objects[2]);
        const indexMessage = messageOf(objects[5]);
        Assert.matches(tableMessage, /its bytes changed/u);
        Assert.matches(indexMessage, /its bytes changed/u);
        Assert.equal(objects, [
            beginJson('Generate'),
            startedJson('Tables', 'Build'),
            { type: 'Finding', step: 'Tables', file: 'generated/table.txt', rule: 'Generated', message: tableMessage },
            endedJson('Tables', 'Build', 'Passed'),
            startedJson('Index', 'Build'),
            { type: 'Finding', step: 'Index', file: 'index.txt', rule: 'Generated', message: indexMessage },
            endedJson('Index', 'Build', 'Passed'),
            endJson('Failed'),
        ]);
        Assert.equal(filesUnder(directory), GeneratedTree);
    });

    // generate on a tree already holding every generated file changes nothing, finds nothing and passes.
    Test.case('generate passes without drift', async function() {
        const directory = scratch.directory();
        layFiles(directory, GeneratedTree);
        const ran = await runCommand(generatingProject(), { arguments: ['generate'], directory });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Generate'),
            startedJson('Tables', 'Build'),
            endedJson('Tables', 'Build', 'Passed'),
            startedJson('Index', 'Build'),
            endedJson('Index', 'Build', 'Passed'),
            endJson('Passed'),
        ]);
        Assert.equal(filesUnder(directory), GeneratedTree);
    });

    // generate removes a generated file no generator makes any more, records a Generated Finding for it as for a
    // changed file, fails no step, and ends Failed on its findings, exit 1.
    Test.case('generate removes a stale file', async function() {
        const directory = scratch.directory();
        layFiles(directory, { 'steady.txt': 'steady\n', 'retired/table.txt': 'old table\n' });
        const ran = await runCommand(pruningProject(), { arguments: ['generate'], directory });
        Assert.equal(ran.exit, 1);
        const objects = reportJsonOf(ran);
        const message = messageOf(objects[2]);
        Assert.matches(message, /no generator makes it any more/u);
        Assert.equal(objects, [
            beginJson('Generate'),
            startedJson('Tables', 'Build'),
            { type: 'Finding', step: 'Tables', file: 'retired/table.txt', rule: 'Generated', message },
            endedJson('Tables', 'Build', 'Passed'),
            endJson('Failed'),
        ]);
        Assert.equal(filesUnder(directory), { 'steady.txt': 'steady\n' });
    });

    // generate asked to remove a generated file that is already gone changes nothing, finds nothing and passes.
    Test.case('generate passes with nothing stale', async function() {
        const directory = scratch.directory();
        layFiles(directory, { 'steady.txt': 'steady\n' });
        const ran = await runCommand(pruningProject(), { arguments: ['generate'], directory });
        Assert.equal(ran.exit, 0);
        Assert.equal(reportJsonOf(ran), [
            beginJson('Generate'),
            startedJson('Tables', 'Build'),
            endedJson('Tables', 'Build', 'Passed'),
            endJson('Passed'),
        ]);
        Assert.equal(filesUnder(directory), { 'steady.txt': 'steady\n' });
    });
});

Test.group('running named steps', function() {
    // A verify of named steps has judged only part of the change, so a step that asks to land a tree there gets an
    // error and fails, and no Landing is printed, exit 1.
    Test.case('fails a landing on a verify of named steps', async function() {
        const ran = await runCommand(landingProject(), {
            arguments: ['verify', '--step', 'Stamp', '--step', 'Tests'],
            directory: scratch.directory(),
            variables: new Map([['STEWARD_EVENT', 'Land']]),
        });
        Assert.equal(ran.exit, 1);
        const objects = reportJsonOf(ran);
        const message = messageOf(objects[2]);
        Assert.matches(message, /a verify of named steps lands nothing/u);
        Assert.equal(objects, [
            beginJson('Verify', { steps: ['Stamp', 'Tests'], event: 'Land' }),
            startedJson('Stamp', 'Build'),
            failureJson('Stamp', message),
            endedJson('Stamp', 'Build', 'Failed'),
            skippedJson('Tests', 'Test', 'after the run failed at Stamp'),
            endJson('Failed'),
        ]);
    });
});
