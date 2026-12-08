/*
 * The testing module's bootstrap, the one test file written on node:test itself, since it proves the module the other
 * test files stand on. It runs planted files, each a fault the seal must catch or a clean case it must pass, in a
 * node:test run of their own with the house's reporter, and reads what the reporter wrote. It never imports Test.ts
 * itself, since that would arm the seal in its own process, so the assertions are proved the same way, in
 * tests/AssertionVerdicts.ts run as a child.
 */

// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import * as NodeChildProcess from 'node:child_process';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';
import * as NodeTest from 'node:test';

// Dependencies - Nexus
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { decodeJson } from '@nexus/source/structured-text/json/Json';

const reporterPath = NodePath.join(import.meta.dirname, 'TestReporter.ts');
const plantedRoot = requireSuccessOutcome(
    Directory.createTemporary(NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-test-bootstrap-')),
).path;

NodeTest.after(function() {
    requireSuccessOutcome(Directory.remove(plantedRoot));
});

// What a planted run wrote: its exit code and every line its reporter wrote, read as objects.
interface PlantedRunInterface {
    readonly exitCode: number | null;
    readonly lines: readonly unknown[];
    readonly standardError: string;
}

const plantedImports = [
    "import { Assert } from '@nexus/source/errors/Assert';",
    "import { Test } from '@nexus/source/testing/Test';",
    '',
].join('\n');

// Runs a test file under node:test with the house's reporter, in a run of its own, and reads what it wrote.
function runTestFile(
    name: string,
    file: string,
    variables: Readonly<Record<string, string>> = {},
): Promise<PlantedRunInterface> {
    // The run is a node:test run of its own, not a child of this one, so the variable that marks a child is left out.
    const environment = { ...process.env };
    Reflect.deleteProperty(environment, 'NODE_TEST_CONTEXT');
    /*
     * tsx's disk cache off, so the planted run's seal sees only what the file left open. With the cache on, every tsx
     * process walks the machine's whole cache folder on an unheld immediate to expire old entries, and with tens of
     * thousands of entries and dozens of planted runs starting together, that walk is still in flight when the seal
     * looks, and reads as the file's leak.
     */
    environment.TSX_DISABLE_CACHE = '1';
    for(const [variable, value] of Object.entries(variables)) {
        environment[variable] = value;
    }
    return new Promise(function(resolve) {
        const child = NodeChildProcess.spawn(
            process.execPath,
            [
                '--import',
                'tsx',
                '--test',
                `--test-reporter=${reporterPath}`,
                '--test-reporter-destination=stdout',
                file,
            ],
            { cwd: process.cwd(), env: environment, stdio: ['ignore', 'pipe', 'pipe'] },
        );
        let standardOutput = '';
        let standardError = '';
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', function(chunk: string) {
            standardOutput += chunk;
        });
        child.stderr.on('data', function(chunk: string) {
            standardError += chunk;
        });
        // A run that can't start says so in place of its standard error, so the test reading it fails saying why.
        child.on('error', function(error: Error) {
            resolve({ exitCode: null, lines: [], standardError: `the run couldn't start: ${error.message}` });
        });
        child.on('close', function(exitCode: number | null) {
            const lines: unknown[] = [];
            for(const line of standardOutput.split('\n')) {
                const parsed = decodeJson(line, `a line ${name}'s reporter wrote`);
                if(line.startsWith('{') && parsed.outcome === 'Decoded') {
                    lines.push(parsed.value);
                }
            }
            resolve({ exitCode, lines, standardError });
        });
    });
}

// Runs source as a test file of its own, in a directory of its own, under node:test with the house's reporter, with
// testFiles written to the tests/ folder beside it first.
function runPlanted(
    name: string,
    source: string,
    variables: Readonly<Record<string, string>> = {},
    testFiles: Readonly<Record<string, string>> = {},
): Promise<PlantedRunInterface> {
    const directory = requireSuccessOutcome(Directory.createTemporary(NodePath.join(plantedRoot, `${name}-`))).path;
    for(const [testFileName, text] of Object.entries(testFiles)) {
        requireSuccessOutcome(
            File.write(NodePath.join(directory, 'tests', testFileName), text, { createDirectories: true }),
        );
    }
    const file = NodePath.join(directory, `${name}.ts`);
    requireSuccessOutcome(File.write(file, `${plantedImports}${source}\n`));
    // Loaded as a module, as the tree's own test files are, so a planted file may await at its top level.
    requireSuccessOutcome(File.write(NodePath.join(directory, 'package.json'), '{ "type": "module" }\n'));
    return runTestFile(name, file, variables);
}

// A reported line's field, read without assuming the line's shape.
function fieldOf(line: unknown, name: string): unknown {
    return typeof line === 'object' && line !== null ? Reflect.get(line, name) : undefined;
}

function linesOfType(run: PlantedRunInterface, type: string): unknown[] {
    return run.lines.filter(function(line) {
        return fieldOf(line, 'type') === type;
    });
}

function unitOutcome(run: PlantedRunInterface): unknown {
    return fieldOf(linesOfType(run, 'UnitEnded')[0], 'outcome');
}

function failureMessages(run: PlantedRunInterface): string {
    return linesOfType(run, 'Failure')
        .map(function(line) {
            return String(fieldOf(line, 'message'));
        })
        .join('\n');
}

// Every planted run, started together so the file waits on the slowest one rather than on all of them in turn.
const runs = {
    clean: runPlanted(
        'Clean',
        "Test.group('clean', function() { Test.case('passes', function() { Assert.true(true); }); });",
    ),
    leaksTimer: runPlanted(
        'LeaksTimer',
        // Long enough to still be running when the seal looks, however loaded the machine running every planted file is.
        "Test.case('leaves a timer running', function() { setTimeout(function() {}, 6000); Assert.true(true); });",
    ),
    setsVariable: runPlanted(
        'SetsVariable',
        // Set in a hook, around every case, where the file's seal is what sees it.
        "Test.beforeAll(function() { process.env.NEXUS_PLANTED_SET = 'set'; }); Test.case('passes', function() { Assert.true(true); });",
    ),
    changesVariable: runPlanted(
        'ChangesVariable',
        "Test.beforeAll(function() { process.env.NEXUS_PLANTED_HAD = 'changed'; }); Test.case('passes', function() { Assert.true(true); });",
        { NEXUS_PLANTED_HAD: 'had' },
    ),
    writesBeside: runPlanted(
        'WritesBeside',
        [
            "import * as NodeFileSystem from 'node:fs';",
            "import * as NodePath from 'node:path';",
            "Test.case('writes beside itself', function() {",
            "    NodeFileSystem.writeFileSync(NodePath.join(import.meta.dirname, 'written.txt'), 'leaked');",
            '    Assert.true(true);',
            '});',
        ].join('\n'),
    ),
    // The test it never registers keeps its import of the testing module, which a compiler drops when nothing uses it.
    holdsNoTest: runPlanted(
        'HoldsNoTest',
        "const registers = process.argv.length < 0; if(registers) { Test.case('never', function() { Assert.true(true); }); }",
    ),
    importsNothing: runPlanted('ImportsNothing', 'Assert.true(true);'),
    emptyDescribe: runPlanted(
        'EmptyDescribe',
        "Test.group('empty', function() {}); Test.case('passes', function() { Assert.true(true); });",
    ),
    emptySkip: runPlanted('EmptySkip', "Test.case('skipped', { skip: '' }, function() { Assert.true(true); });"),
    throwsWhileRegistering: runPlanted(
        'ThrowsWhileRegistering',
        [
            "const computed = 'computed';",
            "Test.group('throws', function() { Test.case(computed, function() { Assert.true(true); }); });",
            "Test.group('later', function() { Test.case('still runs', function() { Assert.true(true); }); });",
        ].join('\n'),
    ),
    asynchronousDescribe: runPlanted(
        'AsynchronousDescribe',
        "Test.group('async', async function() { await Promise.resolve(); Test.case('late', function() { Assert.true(true); }); });",
    ),
    closesInAfterAll: runPlanted(
        'ClosesInAfterAll',
        [
            "import * as NodeNet from 'node:net';",
            'const server = NodeNet.createServer();',
            "Test.beforeAll(function() { return new Promise<void>(function(resolve) { server.listen(0, '127.0.0.1', resolve); }); });",
            'Test.afterAll(function() { return new Promise<void>(function(resolve) { server.close(function() { resolve(); }); }); });',
            "Test.case('a server open while tests run', function() { Assert.true(server.listening); });",
        ].join('\n'),
    ),
    contextUndoes: runPlanted(
        'ContextUndoes',
        [
            "import * as NodeFileSystem from 'node:fs';",
            "let made = '';",
            "Test.group('a test context', function() {",
            "    Test.case('makes and changes', function(testContext) {",
            '        made = testContext.temporaryDirectory();',
            "        NodeFileSystem.writeFileSync([made, 'file.txt'].join('/'), 'kept until the test ends');",
            "        testContext.setEnvironmentVariable('NEXUS_PLANTED_HAD', 'changed');",
            "        testContext.setEnvironmentVariable('NEXUS_PLANTED_NEW', 'new');",
            // Run last first: the async one clears what the other set, so the seal finds nothing left.
            "        testContext.afterTest(async function() { await Promise.resolve(); Reflect.deleteProperty(process.env, 'NEXUS_PLANTED_AFTER'); });",
            "        testContext.afterTest(function() { process.env.NEXUS_PLANTED_AFTER = 'set by afterTest'; });",
            '    });',
            "    Test.case('finds it undone', function() {",
            "        Assert.equal(process.env.NEXUS_PLANTED_HAD, 'had');",
            '        Assert.equal(process.env.NEXUS_PLANTED_NEW, undefined);',
            '        Assert.false(NodeFileSystem.existsSync(made));',
            '    });',
            '});',
        ].join('\n'),
        { NEXUS_PLANTED_HAD: 'had' },
    ),
    failsAssertion: runPlanted(
        'FailsAssertion',
        [
            "Test.group('a group', function() {",
            "    Test.case('a failing test', function() { Assert.equal(1 + 1, 3); });",
            '});',
        ].join('\n'),
    ),
    // A file that awaits before its last test registers it while the first runs, which is a registration as it loads.
    awaitsBeforeLastTest: runPlanted(
        'AwaitsBeforeLastTest',
        [
            "Test.case('first', async function() { await new Promise(function(resolve) { setImmediate(resolve); }); Assert.true(true); });",
            'await new Promise(function(resolve) { setImmediate(resolve); });',
            "Test.case('second', function() { Assert.true(true); });",
        ].join('\n'),
    ),
    // The file's afterAll and its seal wait on every test group, however many there are.
    afterAllAfterEveryDescribe: runPlanted(
        'AfterAllAfterEveryDescribe',
        [
            'let closed = false;',
            "Test.group('first', function() { Test.case('runs open', function() { Assert.false(closed); }); });",
            "Test.group('second', function() { Test.case('runs open too', function() { Assert.false(closed); }); });",
            'Test.afterAll(function() { closed = true; });',
        ].join('\n'),
    ),
    // A setup module the file imports registers its teardown as it loads, before the file's own afterAll, which reads
    // what that teardown closes: hooks run last registered first, so the file's own runs while the worker is open.
    teardownUnwindsInReverse: runPlanted(
        'TeardownUnwindsInReverse',
        [
            "import { worker } from './tests/WorkerSetup.ts';",
            "Test.case('uses the worker', function() { Assert.true(worker.open); });",
            "Test.afterAll(function() { if(!worker.open) { throw new Error('no worker under test'); } });",
        ].join('\n'),
        {},
        {
            'WorkerSetup.ts': [
                "import { Test } from '@nexus/source/testing/Test';",
                'export const worker = { open: true };',
                'Test.afterAll(function() { worker.open = false; });',
            ].join('\n'),
        },
    ),
    // A group's afterAll and afterEach hooks, and the file's own afterEach, each run last registered first.
    hooksRunLastRegisteredFirst: runPlanted(
        'HooksRunLastRegisteredFirst',
        [
            'const order: string[] = [];',
            "Test.afterEach(function() { order.push('file each 1'); });",
            "Test.afterEach(function() { order.push('file each 2'); });",
            "Test.group('scope', function() {",
            "    Test.afterEach(function() { order.push('group each 1'); });",
            "    Test.afterEach(function() { order.push('group each 2'); });",
            "    Test.afterAll(function() { order.push('group all 1'); });",
            "    Test.afterAll(function() { order.push('group all 2'); });",
            "    Test.case('first', function() { Assert.true(true); });",
            '});',
            "Test.afterAll(function() { Assert.equal(order, ['group each 2', 'group each 1', 'file each 2', 'file each 1', 'group all 2', 'group all 1']); });",
        ].join('\n'),
    ),
    // A variable set while the file loads, as a module's native binding sets one, is ground the file starts on.
    setsVariableAsItLoads: runPlanted(
        'SetsVariableAsItLoads',
        [
            "process.env.NEXUS_PLANTED_LOADED = 'set as the file loads';",
            "Test.case('passes', function() { Assert.true(true); });",
        ].join('\n'),
    ),
    // A variable set as the file loads may be put back when the file ends, as it was before the file loaded.
    putsBackVariableSetAsItLoads: runPlanted(
        'PutsBackVariableSetAsItLoads',
        [
            "process.env.NEXUS_PLANTED_LOADED = 'set as the file loads';",
            "Test.afterAll(function() { Reflect.deleteProperty(process.env, 'NEXUS_PLANTED_LOADED'); });",
            "Test.case('passes', function() { Assert.true(true); });",
        ].join('\n'),
    ),
    skipsDescribeWithReason: runPlanted(
        'SkipsDescribeWithReason',
        [
            "Test.group('needs the binary', { skip: 'the binary is not built here' }, function() {",
            "    Test.beforeAll(function() { Assert.fail('a skipped test group ran its hook'); });",
            "    Test.case('first', function() { Assert.fail('a skipped test group ran its case'); });",
            "    Test.case('second', function() { Assert.fail('a skipped test group ran its case'); });",
            '});',
        ].join('\n'),
    ),
    // Two tests that each wait on the other can only both pass when they run at once.
    runsDescribeConcurrently: runPlanted(
        'RunsDescribeConcurrently',
        [
            'let release: () => void = function() {};',
            'const bothStarted = new Promise<void>(function(resolve) { release = resolve; });',
            'let started = 0;',
            "Test.group('at once', { concurrent: true }, function() {",
            // A timeout ends a run where they wait on each other one at a time, so the file fails rather than hangs.
            "    Test.case('first', { timeoutInMilliseconds: 2000 }, async function() { started++; if(started === 2) release(); await bothStarted; });",
            "    Test.case('second', { timeoutInMilliseconds: 2000 }, async function() { started++; if(started === 2) release(); await bothStarted; });",
            '});',
        ].join('\n'),
    ),
    // Each assertion's proof, a test file kept beside this one rather than planted, since it is long enough to read.
    assertionVerdicts: runTestFile(
        'AssertionVerdicts',
        NodePath.join(import.meta.dirname, 'tests', 'AssertionVerdicts.ts'),
    ),
    registersInsideTest: runPlanted(
        'RegistersInsideTest',
        "Test.case('outer', function() { Test.case('inner', function() { Assert.true(true); }); });",
    ),
    // A fake whose caller swallows every error: the assertion inside it fails the case all the same, at its own line.
    swallowedByCaller: runPlanted(
        'SwallowedByCaller',
        [
            'function callSwallowing(callback: () => void): void { try { callback(); } catch { return; } }',
            "Test.case('holds inside a callback', function() {",
            '    callSwallowing(function() {',
            '        Assert.equal(1 + 1, 3);',
            '    });',
            '});',
        ].join('\n'),
    ),
    swallowedInCase: runPlanted(
        'SwallowedInCase',
        [
            "Test.case('holds inside its own try', async function() {",
            '    try {',
            '        await Promise.resolve();',
            "        Assert.true(false, 'caught by the case');",
            '    }',
            '    catch {',
            '        return;',
            '    }',
            '});',
        ].join('\n'),
    ),
    judgedByThrows: runPlanted(
        'JudgedByThrows',
        [
            "Test.case('holds an assertion to failing', async function() {",
            "    Assert.throws(function() { Assert.equal(1, 2); }, { name: 'AssertionError' });",
            "    await Assert.rejects(async function() { await Promise.resolve(); Assert.fail('refused'); });",
            '});',
        ].join('\n'),
    ),
    // A fake of an interface called on a method it wasn't given, by code that swallows the throw.
    fakeOfRefusesCaught: runPlanted(
        'FakeOfRefusesCaught',
        [
            'interface ClaudeInterface { ask(prompt: string): string; stream(prompt: string): string; }',
            "function streamSwallowing(claude: ClaudeInterface): string { try { return claude.stream('hi'); } catch { return 'swallowed'; } }",
            "Test.case('streams through a fake without stream', function(testContext) {",
            "    const claude = testContext.fakeOf<ClaudeInterface>('claude', { ask: function(prompt) { return prompt; } });",
            "    Assert.equal(streamSwallowing(claude), 'swallowed');",
            '});',
        ].join('\n'),
    ),
    // A table's rows are each a case, and a failing row is named on the path under the table's own name.
    table: runPlanted(
        'Table',
        [
            "Test.group('doubling', function() {",
            "    Test.table('doubles each number', [{ name: 'one', given: 1, doubled: 2 }, { name: 'two', given: 2, doubled: 5 }], function(testContext, row) {",
            '        Assert.equal(row.given * 2, row.doubled);',
            '    });',
            '});',
        ].join('\n'),
    ),
    tableWithoutRows: runPlanted(
        'TableWithoutRows',
        "Test.table('doubles each number', [], function() { Assert.true(true); });",
    ),
    tableWithRowsNamedAlike: runPlanted(
        'TableWithRowsNamedAlike',
        "Test.table('doubles each number', [{ name: 'one' }, { name: 'one' }], function() { Assert.true(true); });",
    ),
    // A case that changes the environment around setEnvironmentVariable fails, and the next case begins as it did.
    changesEnvironmentInCase: runPlanted(
        'ChangesEnvironmentInCase',
        [
            "Test.group('the environment', function() {",
            "    Test.case('is changed by hand', function() { process.env.NEXUS_PLANTED_BY_HAND = 'set'; });",
            "    Test.case('begins as the case before began', function() { Assert.equal(process.env.NEXUS_PLANTED_BY_HAND, undefined); });",
            '});',
        ].join('\n'),
    ),
    // A failing case that drew from its randomness says how to draw the same again.
    drawsRandom: runPlanted(
        'DrawsRandom',
        "Test.case('draws a word', function(testContext) { Assert.equal(testContext.random.nextWord(), -1); });",
        { NEXUS_TEST_RANDOM_SEED: '42' },
    ),
    drawsRandomAgain: runPlanted(
        'DrawsRandom',
        "Test.case('draws a word', function(testContext) { Assert.equal(testContext.random.nextWord(), -1); });",
        { NEXUS_TEST_RANDOM_SEED: '42' },
    ),
    drawsRandomFromAnotherSeed: runPlanted(
        'DrawsRandom',
        "Test.case('draws a word', function(testContext) { Assert.equal(testContext.random.nextWord(), -1); });",
        { NEXUS_TEST_RANDOM_SEED: '43' },
    ),
    // A group's concurrent cases run together, after its sequential cases have run in order, as Go runs t.Parallel.
    runsConcurrentCasesAfterSequential: runPlanted(
        'RunsConcurrentCasesAfterSequential',
        [
            'const ended: string[] = [];',
            'let release: () => void = function() {};',
            'const bothStarted = new Promise<void>(function(resolve) { release = resolve; });',
            'let started = 0;',
            'async function together(name: string): Promise<void> {',
            "    Assert.equal(ended, ['first', 'second'], name);",
            '    started++;',
            '    if(started === 2) release();',
            '    await bothStarted;',
            '}',
            "Test.group('a mixed group', function() {",
            "    Test.case('first', async function() { await new Promise(function(resolve) { setImmediate(resolve); }); ended.push('first'); });",
            "    Test.case('runs at once', { concurrent: true, timeoutInMilliseconds: 2000 }, async function() { await together('runs at once'); });",
            "    Test.case('second', function() { ended.push('second'); });",
            "    Test.case('runs at once too', { concurrent: true, timeoutInMilliseconds: 2000 }, async function() { await together('runs at once too'); });",
            '});',
        ].join('\n'),
    ),
    concurrentOutsideGroup: runPlanted(
        'ConcurrentOutsideGroup',
        "Test.case('runs at once', { concurrent: true }, function() { Assert.true(true); });",
    ),
    setsVariableWhileConcurrent: runPlanted(
        'SetsVariableWhileConcurrent',
        [
            // Each case is concurrent in a group that isn't, so they run in the group Test.ts adds, which no path names.
            "Test.group('at once', function() {",
            "    Test.case('sets a variable', { concurrent: true }, function(testContext) { testContext.setEnvironmentVariable('NEXUS_PLANTED_AT_ONCE', 'set'); });",
            "    Test.case('fails on its own', { concurrent: true }, function() { Assert.equal(1, 2); });",
            '});',
        ].join('\n'),
    ),
    // A name computed as the file runs can't be found without running it.
    namedByValue: runPlanted(
        'NamedByValue',
        [
            "const subject = 'a queue';",
            "Test.group('values', function() {",
            `    Test.case(\`holds \${subject}\`, function() { Assert.true(true); });`,
            '});',
        ].join('\n'),
    ),
    // A name written out, on the call's line or the next, quoted or as a template with nothing put in, runs.
    namedByLiteral: runPlanted(
        'NamedByLiteral',
        [
            "Test.group('literals', function() {",
            "    Test.case('quoted', function() { Assert.true(true); });",
            '    Test.case(',
            '        `a template with nothing put in`,',
            '        function() { Assert.true(true); },',
            '    );',
            '    Test.case("quoted twice, with a \'quote\' inside", function() { Assert.true(true); });',
            '});',
        ].join('\n'),
    ),
    // A case reads its material from the tests/ folder beside it, and holds a value to a golden file there.
    readsTestFiles: runPlanted(
        'ReadsTestFiles',
        [
            "Test.group('test material', function() {",
            "    Test.case('reads a file from tests', function(testContext) { Assert.equal(testContext.readTestFile('Sample.json'), '{ \"port\": 8080 }'); });",
            "    Test.case('holds a value to its golden file', function(testContext) { testContext.golden('Sample', { port: 8080 }); });",
            "    Test.case('holds a value that differs', function(testContext) { testContext.golden('Sample', { port: 81 }); });",
            "    Test.case('holds a value to a golden file that is missing', function(testContext) { testContext.golden('Missing', 'text'); });",
            "    Test.case('refuses a path', function(testContext) { Assert.throws(function() { testContext.readTestFile('../ReadsTestFiles.ts'); }, { message: /takes a file's name in tests\\/, never a path/u }); });",
            '});',
        ].join('\n'),
        {},
        { 'Sample.json': '{ "port": 8080 }', 'Sample.golden': '{\n    "port": 8080\n}\n' },
    ),
    // An update run writes golden files, and the seal lets them stand.
    updatesGolden: runPlanted(
        'UpdatesGolden',
        "Test.case('writes its golden file', function(testContext) { testContext.golden('Written', { port: 81 }); });",
        { NEXUS_TEST_UPDATE_GOLDEN: '1' },
    ),
    benchmarks: runPlanted(
        'Benchmarks',
        [
            "Test.benchmark('summing a hundred numbers', function(benchmark) { let total = 0; while(benchmark.loop()) { for(let index = 0; index < 100; index++) total += index; } Assert.true(total > 0); });",
            "Test.benchmark('a body that never loops', function() { Assert.true(true); });",
        ].join('\n'),
    ),
    namedShould: runPlanted(
        'NamedShould',
        "Test.group('a queue', function() { Test.case('should hold an item', function() { Assert.true(true); }); });",
    ),
    namedWithPeriod: runPlanted(
        'NamedWithPeriod',
        "Test.group('a queue', function() { Test.case('holds an item.', function() { Assert.true(true); }); });",
    ),
    // A case may open on a name that keeps its case: one marked as code, an acronym, an identifier or a possessive.
    namedWithCapital: runPlanted(
        'NamedWithCapital',
        [
            "Test.group('a record', function() {",
            "    Test.case('`Begin` names the base', function() { Assert.true(true); });",
            "    Test.case('USD is identity', function() { Assert.true(true); });",
            "    Test.case('IndexImagesByContent collapses copies', function() { Assert.true(true); });",
            "    Test.case('COHERE_BINARY names the binary', function() { Assert.true(true); });",
            '    Test.case("Zach\'s refusal reaches the person", function() { Assert.true(true); });',
            '});',
        ].join('\n'),
    ),
    namedWithOrdinaryCapital: runPlanted(
        'NamedWithOrdinaryCapital',
        "Test.group('a queue', function() { Test.case('Holds an item', function() { Assert.true(true); }); });",
    ),
    skipsWithReason: runPlanted(
        'SkipsWithReason',
        "Test.case('waits on the base', { skip: 'the base build lands later' }, function() { Assert.true(true); });",
    ),
};

void NodeTest.describe('the seal', function() {
    void NodeTest.test('passes a file that leaves nothing behind', async function() {
        const run = await runs.clean;
        NodeAssert.equal(run.exitCode, 0, run.standardError);
        NodeAssert.equal(unitOutcome(run), 'Passed');
        NodeAssert.deepEqual(linesOfType(run, 'Failure'), []);
    });

    void NodeTest.test('fails a file that leaves a timer running', async function() {
        const run = await runs.leaksTimer;
        NodeAssert.equal(run.exitCode, 1);
        NodeAssert.equal(unitOutcome(run), 'Failed');
        NodeAssert.match(failureMessages(run), /LeaksTimer\.ts leaked: it left 1 Timeout open/u);
    });

    void NodeTest.test('fails a file that sets an environment variable and leaves it', async function() {
        const run = await runs.setsVariable;
        NodeAssert.equal(unitOutcome(run), 'Failed');
        NodeAssert.match(failureMessages(run), /set the environment variable NEXUS_PLANTED_SET and didn't remove it/u);
    });

    void NodeTest.test('fails a file that changes an environment variable and leaves it', async function() {
        const run = await runs.changesVariable;
        NodeAssert.equal(unitOutcome(run), 'Failed');
        NodeAssert.match(
            failureMessages(run),
            /changed the environment variable NEXUS_PLANTED_HAD and didn't put it back/u,
        );
    });

    void NodeTest.test('fails a file that writes beside itself', async function() {
        const run = await runs.writesBeside;
        NodeAssert.equal(unitOutcome(run), 'Failed');
        NodeAssert.match(failureMessages(run), /wrote written\.txt beside itself/u);
    });

    void NodeTest.test('fails a file that holds no test', async function() {
        const run = await runs.holdsNoTest;
        NodeAssert.equal(run.exitCode, 1);
        NodeAssert.match(failureMessages(run), /the file holds no test/u);
    });

    void NodeTest.test(
        'a file that imports none of the testing module and runs no test fails in the reporter',
        async function() {
            const run = await runs.importsNothing;
            NodeAssert.equal(unitOutcome(run), 'Failed');
            NodeAssert.match(failureMessages(run), /the file holds no test/u);
        },
    );

    void NodeTest.test("runs the file's own afterAll once every test group has ended", async function() {
        const run = await runs.afterAllAfterEveryDescribe;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.deepEqual(
            linesOfType(run, 'UnitEnded').map(function(line) {
                return fieldOf(line, 'outcome');
            }),
            ['Passed'],
        );
    });

    void NodeTest.test("runs a setup module's afterAll after the file's own, the reverse of setup", async function() {
        const run = await runs.teardownUnwindsInReverse;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
    });

    void NodeTest.test(
        'runs afterAll and afterEach hooks last registered first, in a group and at the file',
        async function() {
            const run = await runs.hooksRunLastRegisteredFirst;
            NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        },
    );

    void NodeTest.test(
        'looks from the first registration, so a variable set as the file loads is not a leak',
        async function() {
            const run = await runs.setsVariableAsItLoads;
            NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
            NodeAssert.equal(unitOutcome(run), 'Passed');
        },
    );

    void NodeTest.test('lets a file put back as it ends a variable it set as it loaded', async function() {
        const run = await runs.putsBackVariableSetAsItLoads;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.equal(unitOutcome(run), 'Passed');
    });

    void NodeTest.test("runs the file's own afterAll before it looks for leaks", async function() {
        const run = await runs.closesInAfterAll;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.equal(unitOutcome(run), 'Passed');
    });
});

void NodeTest.describe('registration fails closed', function() {
    void NodeTest.test('a test group that holds no test case fails', async function() {
        const run = await runs.emptyDescribe;
        NodeAssert.equal(unitOutcome(run), 'Failed');
        NodeAssert.match(failureMessages(run), /Test\.group\('empty'\) holds no test case/u);
    });

    void NodeTest.test(
        'a skip with an empty reason fails the file as it loads, and the reporter says why',
        async function() {
            const run = await runs.emptySkip;
            NodeAssert.equal(run.exitCode, 1);
            NodeAssert.equal(unitOutcome(run), 'Failed');
            NodeAssert.match(
                failureMessages(run),
                /^the file failed to run: Error: Test\.case\('skipped'\) is skipped with an empty reason/u,
            );
        },
    );

    void NodeTest.test('an async test group fails the run', async function() {
        const run = await runs.asynchronousDescribe;
        NodeAssert.equal(run.exitCode, 1);
        NodeAssert.equal(unitOutcome(run), 'Failed');
        NodeAssert.match(failureMessages(run), /has an async body/u);
    });

    void NodeTest.test(
        'a test group whose body throws before any case registers fails the run, saying why',
        async function() {
            const run = await runs.throwsWhileRegistering;
            NodeAssert.equal(run.exitCode, 1);
            NodeAssert.equal(unitOutcome(run), 'Failed');
            NodeAssert.match(
                failureMessages(run),
                /Test\.case\('computed'\) is named by a value computed as the file runs/u,
            );
        },
    );

    void NodeTest.test('a test registered as the file loads, after an await, runs', async function() {
        const run = await runs.awaitsBeforeLastTest;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.equal(unitOutcome(run), 'Passed');
    });

    void NodeTest.test('a test registered inside a running test fails it', async function() {
        const run = await runs.registersInsideTest;
        NodeAssert.equal(unitOutcome(run), 'Failed');
        NodeAssert.match(failureMessages(run), /Test\.case\('inner'\) was called inside Test\.case\('outer'\)/u);
    });

    void NodeTest.test('a test group skipped with its reason skips every case it holds', async function() {
        const run = await runs.skipsDescribeWithReason;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.deepEqual(linesOfType(run, 'Failure'), []);
        NodeAssert.deepEqual(
            fieldOf(
                linesOfType(run, 'Count').find(function(line) {
                    return fieldOf(line, 'name') === 'skipped';
                }),
                'value',
            ),
            2,
        );
    });

    void NodeTest.test("a test group's concurrency runs its cases at once", async function() {
        const run = await runs.runsDescribeConcurrently;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.equal(unitOutcome(run), 'Passed');
    });

    void NodeTest.test(
        'a case named by a value computed as the file runs fails the file as it loads',
        async function() {
            const run = await runs.namedByValue;
            NodeAssert.equal(run.exitCode, 1);
            NodeAssert.match(
                failureMessages(run),
                /Test\.case\('holds a queue'\) is named by a value computed as the file runs/u,
            );
        },
    );

    void NodeTest.test('cases named by literals, on one line or several, run', async function() {
        const run = await runs.namedByLiteral;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.equal(unitOutcome(run), 'Passed');
    });

    void NodeTest.test(
        'a case named with "should" fails the file as it loads, saying the present tense',
        async function() {
            const run = await runs.namedShould;
            NodeAssert.equal(run.exitCode, 1);
            NodeAssert.equal(unitOutcome(run), 'Failed');
            NodeAssert.match(
                failureMessages(run),
                /Test\.case\('should hold an item'\)'s name starts with "should"; say what is true, in the present tense/u,
            );
        },
    );

    void NodeTest.test('a case named with a period at its end fails the file as it loads', async function() {
        const run = await runs.namedWithPeriod;
        NodeAssert.equal(run.exitCode, 1);
        NodeAssert.match(failureMessages(run), /Test\.case\('holds an item\.'\)'s name ends with a period/u);
    });

    void NodeTest.test('a case named with an ordinary capitalized word fails the file as it loads', async function() {
        const run = await runs.namedWithOrdinaryCapital;
        NodeAssert.equal(run.exitCode, 1);
        NodeAssert.match(failureMessages(run), /Test\.case\('Holds an item'\)'s name starts with a capital/u);
    });

    void NodeTest.test('a case named from a name that keeps its case runs', async function() {
        const run = await runs.namedWithCapital;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.equal(unitOutcome(run), 'Passed');
    });

    void NodeTest.test("a skip with its reason skips the file's one test", async function() {
        const run = await runs.skipsWithReason;
        NodeAssert.equal(run.exitCode, 0);
        NodeAssert.equal(unitOutcome(run), 'Skipped');
        NodeAssert.deepEqual(
            fieldOf(
                linesOfType(run, 'Count').find(function(line) {
                    return fieldOf(line, 'name') === 'skipped';
                }),
                'value',
            ),
            1,
        );
    });
});

void NodeTest.describe('the sealed case', function() {
    void NodeTest.test(
        'fails a case that changes the environment by hand, and puts it back for the next',
        async function() {
            const run = await runs.changesEnvironmentInCase;
            NodeAssert.equal(run.exitCode, 1);
            const failures = linesOfType(run, 'Failure');
            NodeAssert.equal(failures.length, 1, failureMessages(run));
            NodeAssert.equal(fieldOf(failures[0], 'test'), 'the environment › is changed by hand');
            NodeAssert.match(
                String(fieldOf(failures[0], 'message')),
                /^the case set the environment variable NEXUS_PLANTED_BY_HAND, outside testContext\.setEnvironmentVariable/u,
            );
        },
    );

    void NodeTest.test('says the seed of a failing case that drew, and draws the same from it', async function() {
        const first = await runs.drawsRandom;
        const again = await runs.drawsRandomAgain;
        const other = await runs.drawsRandomFromAnotherSeed;
        NodeAssert.match(
            failureMessages(first),
            /\nrandom: this case drew from its seeded randomness; rerun with NEXUS_TEST_RANDOM_SEED=42/u,
        );
        NodeAssert.equal(failureMessages(again), failureMessages(first));
        NodeAssert.notEqual(failureMessages(other), failureMessages(first));
    });
});

void NodeTest.describe('concurrent cases', function() {
    void NodeTest.test("run together after the group's sequential cases", async function() {
        const run = await runs.runsConcurrentCasesAfterSequential;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.equal(unitOutcome(run), 'Passed');
    });

    void NodeTest.test('outside every group fail the file as it loads', async function() {
        const run = await runs.concurrentOutsideGroup;
        NodeAssert.equal(run.exitCode, 1);
        NodeAssert.match(failureMessages(run), /is concurrent outside every test group/u);
    });

    void NodeTest.test(
        'are refused setEnvironmentVariable, and their failures name the group, not the machinery',
        async function() {
            const run = await runs.setsVariableWhileConcurrent;
            NodeAssert.equal(run.exitCode, 1);
            const failures = linesOfType(run, 'Failure');
            NodeAssert.deepEqual(
                failures.map(function(failure) {
                    return fieldOf(failure, 'test');
                }),
                ['at once › sets a variable', 'at once › fails on its own'],
            );
            NodeAssert.match(
                failureMessages(run),
                /setEnvironmentVariable\('NEXUS_PLANTED_AT_ONCE'\) is refused in a case that runs at once/u,
            );
        },
    );
});

void NodeTest.describe('test material', function() {
    void NodeTest.test('is read from tests/, and golden files hold a value or say how it differs', async function() {
        const run = await runs.readsTestFiles;
        NodeAssert.equal(run.exitCode, 1);
        const failures = linesOfType(run, 'Failure');
        NodeAssert.deepEqual(
            failures.map(function(failure) {
                return fieldOf(failure, 'test');
            }),
            [
                'test material › holds a value that differs',
                'test material › holds a value to a golden file that is missing',
            ],
            failureMessages(run),
        );
        NodeAssert.match(failureMessages(run), /golden\('Sample'\) differs from tests\/Sample\.golden/u);
        NodeAssert.match(failureMessages(run), /golden\('Missing'\) failed: tests\/Missing\.golden doesn't exist/u);
    });

    void NodeTest.test('is written by an update run, which the seal lets stand', async function() {
        const run = await runs.updatesGolden;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.equal(unitOutcome(run), 'Passed');
    });
});

void NodeTest.describe('a benchmark', function() {
    void NodeTest.test('loops once in an ordinary run, and fails when its body never loops', async function() {
        const run = await runs.benchmarks;
        const failures = linesOfType(run, 'Failure');
        NodeAssert.deepEqual(
            failures.map(function(failure) {
                return fieldOf(failure, 'test');
            }),
            ['a body that never loops'],
            failureMessages(run),
        );
        NodeAssert.match(failureMessages(run), /never finished looping/u);
    });
});

void NodeTest.describe('a table', function() {
    void NodeTest.test('runs each row as a case, a failing row named under the table', async function() {
        const run = await runs.table;
        NodeAssert.equal(run.exitCode, 1);
        const failures = linesOfType(run, 'Failure');
        NodeAssert.equal(failures.length, 1);
        NodeAssert.equal(fieldOf(failures[0], 'test'), 'doubling › doubles each number › two');
        NodeAssert.deepEqual(
            linesOfType(run, 'Count').map(function(line) {
                return [fieldOf(line, 'name'), fieldOf(line, 'value')];
            }),
            [
                ['tests', 2],
                ['failed', 1],
                ['skipped', 0],
            ],
        );
    });

    void NodeTest.test('with no row fails the file as it loads', async function() {
        const run = await runs.tableWithoutRows;
        NodeAssert.equal(run.exitCode, 1);
        NodeAssert.match(
            failureMessages(run),
            /Test\.table\('doubles each number'\) has no row, so it judges nothing/u,
        );
    });

    void NodeTest.test('with two rows named alike fails the file as it loads', async function() {
        const run = await runs.tableWithRowsNamedAlike;
        NodeAssert.equal(run.exitCode, 1);
        NodeAssert.match(failureMessages(run), /has two rows named 'one'/u);
    });
});

void NodeTest.describe('a failed assertion', function() {
    void NodeTest.test(
        "fails the case when the code that called it swallows its throw, at the assertion's own line",
        async function() {
            const run = await runs.swallowedByCaller;
            NodeAssert.equal(run.exitCode, 1);
            NodeAssert.equal(unitOutcome(run), 'Failed');
            const failures = linesOfType(run, 'Failure');
            NodeAssert.equal(failures.length, 1);
            NodeAssert.match(
                String(fieldOf(failures[0], 'message')),
                /^Assert\.equal failed: the values differ\nexpected: 3\ncame: {5}2\nThe assertion's throw was caught/u,
            );
            // The planted source's fourth line, the Assert.equal, after the two import lines.
            NodeAssert.equal(fieldOf(failures[0], 'line'), 6);
        },
    );

    void NodeTest.test("fails the case when the case's own catch swallows it", async function() {
        const run = await runs.swallowedInCase;
        NodeAssert.equal(unitOutcome(run), 'Failed');
        NodeAssert.match(
            failureMessages(run),
            /^Assert\.true failed: the condition is false\nreason: caught by the case/u,
        );
    });

    void NodeTest.test(
        'is judged, not swallowed, when Assert.throws or Assert.rejects holds it to failing',
        async function() {
            const run = await runs.judgedByThrows;
            NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
            NodeAssert.equal(unitOutcome(run), 'Passed');
        },
    );
});

void NodeTest.describe('the test context', function() {
    void NodeTest.test('undoes its directory and variables when the test ends', async function() {
        const run = await runs.contextUndoes;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.equal(unitOutcome(run), 'Passed');
    });

    void NodeTest.test(
        "fails the case when a fake's method it wasn't given is called, even when the caller catches it",
        async function() {
            const run = await runs.fakeOfRefusesCaught;
            NodeAssert.equal(run.exitCode, 1);
            NodeAssert.equal(unitOutcome(run), 'Failed');
            NodeAssert.match(
                failureMessages(run),
                /^`claude\.stream` was called, and the fake doesn't have it\nThe assertion's throw was caught/u,
            );
        },
    );
});

void NodeTest.describe('the reporter', function() {
    void NodeTest.test('says where a failed assertion failed, its path of names and how to rerun it', async function() {
        const run = await runs.failsAssertion;
        const failures = linesOfType(run, 'Failure');
        NodeAssert.equal(failures.length, 1);
        const failure = failures[0];
        NodeAssert.equal(fieldOf(failure, 'test'), 'a group › a failing test');
        NodeAssert.match(String(fieldOf(failure, 'file')), /FailsAssertion\.ts$/u);
        // The planted source's second line, after the two import lines.
        NodeAssert.equal(fieldOf(failure, 'line'), 4);
        NodeAssert.match(
            String(fieldOf(failure, 'message')),
            /^Assert\.equal failed: the values differ\nexpected: 3\ncame: {5}2$/u,
        );
        NodeAssert.match(
            String(fieldOf(failure, 'rerun')),
            /^node --import tsx --test --test-name-pattern=a failing test .*FailsAssertion\.ts$/u,
        );
        NodeAssert.deepEqual(
            linesOfType(run, 'Count').map(function(line) {
                return [fieldOf(line, 'name'), fieldOf(line, 'value')];
            }),
            [
                ['tests', 1],
                ['failed', 1],
                ['skipped', 0],
            ],
        );
    });
});

void NodeTest.describe('each assertion', function() {
    void NodeTest.test('fails what it must and passes what it may, in a run of its own', async function() {
        const run = await runs.assertionVerdicts;
        NodeAssert.equal(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        NodeAssert.deepEqual(linesOfType(run, 'Failure'), []);
        NodeAssert.deepEqual(
            linesOfType(run, 'Count').map(function(line) {
                return [fieldOf(line, 'name'), fieldOf(line, 'value')];
            }),
            [
                ['tests', 13],
                ['failed', 0],
                ['skipped', 0],
            ],
        );
    });
});
