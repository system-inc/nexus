/*
 * Holds the node:test kit to what a step's report owes a runner: a unit for each test file in the plan's order,
 * Passed when its tests ran and passed, Failed when one failed or the file failed outside any test, Skipped when it
 * ran none; a Failure for each failed test naming it and the command that reruns its file; and the three standard
 * counts, TestsPassed, TestsFailed and TestsSkipped, once for the step. Every run here starts node for real, the node
 * running the test, over small node:test files laid in a scratch tree.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import type { ToolRunnerInterface } from '@nexus/source/steward/commands/StewardCommandTools';
import { runToolCommand } from '@nexus/source/steward/commands/StewardCommandTools';
import type { NodeTestRanInterface } from '@nexus/source/steward/node-test/StewardNodeTest';
import { runNodeTest } from '@nexus/source/steward/node-test/StewardNodeTest';
import type { StewardReportObjectType } from '@nexus/source/steward/report/StewardReportObjects';
import type { RanInterface } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { readRunLog, runCommand, stepOf, verifyProject } from '@nexus/source/steward/tests/StewardTestCommandSupport';
import { Process } from '@nexus/source/system/Process';
import { layFiles, Scratch } from '@nexus/source/system/tests/ScratchDirectory';
import { Test } from '@nexus/source/testing/Test';

const scratch = new Scratch('steward-node-test-');

Test.afterAll(function() {
    scratch.remove();
});

// Runs node for real, found as the node running the test.
const nodeRunner: ToolRunnerInterface = {
    find: function(name: string): string | undefined {
        return name === 'node' ? Process.runtimePath() : undefined;
    },
    run: runToolCommand,
};

// A node:test file holding the cases given, each a line of its body.
function testFile(...cases: readonly string[]): string {
    return ["import { test } from 'node:test';", "import assert from 'node:assert/strict';", ...cases, ''].join('\n');
}

const passingFile = testFile(
    "test('adds', function() { assert.equal(2 + 3, 5); });",
    "test('joins', function() { assert.equal(['a', 'b'].join(''), 'ab'); });",
);

const skippingFile = testFile(
    "test('counts', function() { assert.equal('abc'.length, 3); });",
    "test('waits', { skip: 'not on this box' }, function() {});",
);

const failingFile = testFile(
    "test('holds', function() { assert.equal(1, 1); });",
    "test('subtracts', function() { assert.equal(5 - 3, 3, 'five less three is three'); });",
);

// What one verify of a step running the kit over files ran, and the report it wrote.
interface KitRanInterface {
    readonly ran: RanInterface;
    readonly kit: NodeTestRanInterface | undefined;
    readonly objects: readonly StewardReportObjectType[];
}

async function runKit(files: Readonly<Record<string, string>>, plan: readonly string[]): Promise<KitRanInterface> {
    const root = scratch.directory();
    layFiles(root, files);
    let kit: NodeTestRanInterface | undefined;
    const ran = await runCommand(
        verifyProject(
            stepOf('Tests', 'Test', async function(context: StewardCommandContext) {
                kit = await runNodeTest(context, { files: plan, concurrency: 2 });
                return undefined;
            }),
        ),
        { arguments: ['verify'], directory: root, tools: nodeRunner, temporaryDirectory: scratch.directory() },
    );
    return { ran, kit, objects: readRunLog(ran).objects.map((read) => read.object) };
}

// The report's objects of one type, each as the fields a case compares.
function unitsOf(objects: readonly StewardReportObjectType[]): string[] {
    return objects.flatMap((object) =>
        object.type === 'UnitEnded' ? [`${object.step} ${object.name} ${object.outcome}`] : [],
    );
}

function countsOf(objects: readonly StewardReportObjectType[]): string[] {
    return objects.flatMap((object) =>
        object.type === 'Count' ? [`${object.step ?? ''} ${object.name} ${String(object.value)}`] : [],
    );
}

Test.group("the node:test kit's report", function() {
    Test.case('counts what passed and what was skipped, a unit for each file in the plan order', async function() {
        const kitRan = await runKit({ 'b.test.mjs': skippingFile, 'a.test.mjs': passingFile }, [
            'b.test.mjs',
            'a.test.mjs',
        ]);
        Assert.equal(kitRan.ran.exit, 0, kitRan.ran.standardError);
        Assert.equal(unitsOf(kitRan.objects), ['Tests b.test.mjs Passed', 'Tests a.test.mjs Passed']);
        Assert.equal(countsOf(kitRan.objects), ['Tests TestsPassed 3', 'Tests TestsFailed 0', 'Tests TestsSkipped 1']);
        Assert.equal(
            kitRan.kit?.units.map((unit) => [unit.name, unit.passed, unit.failed, unit.skipped]),
            [
                ['b.test.mjs', 1, 0, 1],
                ['a.test.mjs', 2, 0, 0],
            ],
        );
        // node:test's own words for people go to the step's standard error.
        Assert.contains(kitRan.ran.standardError, 'adds');
    });

    Test.case(
        'fails the step with a Failure for each failed test, naming it and the rerun of its file',
        async function() {
            const kitRan = await runKit({ 'red.test.mjs': failingFile, 'green.test.mjs': passingFile }, [
                'red.test.mjs',
                'green.test.mjs',
            ]);
            Assert.equal(kitRan.ran.exit, 1, kitRan.ran.standardError);
            Assert.equal(unitsOf(kitRan.objects), ['Tests red.test.mjs Failed', 'Tests green.test.mjs Passed']);
            Assert.equal(countsOf(kitRan.objects), [
                'Tests TestsPassed 3',
                'Tests TestsFailed 1',
                'Tests TestsSkipped 0',
            ]);
            const failures = kitRan.objects.flatMap((object) => (object.type === 'Failure' ? [object] : []));
            Assert.equal(
                failures.map((failure) => [failure.where, failure.test, failure.file, failure.rerun]),
                [['red.test.mjs', 'subtracts', 'red.test.mjs', 'node --test red.test.mjs']],
            );
            Assert.contains(failures[0]?.message ?? '', 'five less three is three');
        },
    );

    Test.case('fails a file that throws as it loads, and skips one that holds no test', async function() {
        const kitRan = await runKit(
            {
                'broken.test.mjs': "throw new Error('the module is broken');\n",
                'empty.test.mjs': "import 'node:test';\n",
            },
            ['broken.test.mjs', 'empty.test.mjs'],
        );
        Assert.equal(kitRan.ran.exit, 1, kitRan.ran.standardError);
        Assert.equal(unitsOf(kitRan.objects), ['Tests broken.test.mjs Failed', 'Tests empty.test.mjs Skipped']);
        const failures = kitRan.objects.flatMap((object) => (object.type === 'Failure' ? [object] : []));
        Assert.count(failures, 1);
        Assert.contains(failures[0]?.message ?? '', 'broken.test.mjs failed outside any test');
        Assert.equal(failures[0]?.rerun, 'node --test broken.test.mjs');
    });
});
