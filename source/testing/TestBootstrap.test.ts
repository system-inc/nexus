/*
 * The testing module's bootstrap, the one test file written on node:test itself, since it proves the module the other
 * test files stand on. It runs planted files, each a fault the seal must catch or a clean case it must pass, in a
 * node:test run of their own with the house's reporter, and reads what the reporter wrote. It never imports Test.ts
 * itself, since that would arm the seal in its own process, so the assertions are proved the same way, in
 * tests/AssertionVerdicts.ts run as a child.
 */

// Dependencies - Node
import * as NodeTest from 'node:test';

// Dependencies - Nexus
// Enters Node's environment first, as Test.ts does for every other test file, since this one never imports it.
import '@nexus/source/environment/EnterNodeEnvironment';
import { EnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { decodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';

const reporterPath = Path.join(import.meta.dirname, 'test', 'TestReporter.ts');
const plantedRoot = requireSuccessOutcome(Directory.createTemporary('nexus-test-bootstrap-')).path;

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
async function runTestFile(
    name: string,
    file: string,
    variables: Readonly<Record<string, string>> = {},
): Promise<PlantedRunInterface> {
    // The run is a node:test run of its own, not a child of this one, so the variable that marks a child is left out.
    const environment = { ...EnvironmentVariables.all() };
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
    const child = await Program.runAsynchronously(
        Process.runtimePath(),
        ['--import', 'tsx', '--test', `--test-reporter=${reporterPath}`, '--test-reporter-destination=stdout', file],
        { environment, maximumOutputBytes: Infinity },
    );
    if(child.outcome === 'Failure' && child.processIdentifier === undefined) {
        return { exitCode: null, lines: [], standardError: `the run couldn't start: ${child.message}` };
    }
    const lines: unknown[] = [];
    for(const line of child.standardOutput.split('\n')) {
        const parsed = decodeJson(line, `a line ${name}'s reporter wrote`);
        if(line.startsWith('{') && parsed.outcome === 'Decoded') {
            lines.push(parsed.value);
        }
    }
    return { exitCode: child.exitCode ?? null, lines, standardError: child.standardError };
}

// Runs source as a test file of its own, in a directory of its own, under node:test with the house's reporter, with
// testFiles written to the tests/ folder beside it first.
function runPlanted(
    name: string,
    source: string,
    variables: Readonly<Record<string, string>> = {},
    testFiles: Readonly<Record<string, string>> = {},
): Promise<PlantedRunInterface> {
    const directory = requireSuccessOutcome(Directory.createTemporary(Path.join(plantedRoot, `${name}-`))).path;
    for(const [testFileName, text] of Object.entries(testFiles)) {
        requireSuccessOutcome(
            File.write(Path.join(directory, 'tests', testFileName), text, { createDirectories: true }),
        );
    }
    const file = Path.join(directory, `${name}.ts`);
    requireSuccessOutcome(File.write(file, `${plantedImports}${source}\n`));
    // Loaded as a module, as the tree's own test files are, so a planted file may await at its top level.
    requireSuccessOutcome(File.write(Path.join(directory, 'package.json'), '{ "type": "module" }\n'));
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

// A simulated case under ten seeds that fails wherever its world's random draws a 3 of four.
const plantedSimulation = [
    "import { Random } from '@nexus/source/security/Random';",
    "Test.simulate('never draws a three', { seeds: 10 }, function() { Assert.notEqual(Random.integerBelow(4), 3); });",
].join('\n');

// A document saved in place under crashes, which starting again finds torn under some seed, in the program's second
// life.
const plantedSaveInPlace = [
    "import { File } from '@nexus/source/file-system/File';",
    "const path = '/document.txt';",
    'function documentIsWhole(): void {',
    '    const read = File.readText(path);',
    '    Assert.succeeded(read);',
    "    Assert.oneOf(read.text, ['old', 'the new text']);",
    '}',
    'Test.simulate(',
    "    'keeps a document saved in place whole',",
    "    { seeds: 40, files: { [path]: 'old' }, faultRates: { FileSystemCrash: 0.15 }, afterCrash: documentIsWhole },",
    "    function() { Assert.succeeded(File.write(path, 'the new text')); Assert.succeeded(File.flushToDisk(path)); },",
    ');',
].join('\n');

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
            "import { Path } from '@nexus/source/file-system/Path';",
            "Test.case('writes beside itself', function() {",
            "    NodeFileSystem.writeFileSync(Path.join(import.meta.dirname, 'written.txt'), 'leaked');",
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
            "import { Socket, type SocketPortServerInterface } from '@nexus/source/protocols/Socket';",
            'let server: SocketPortServerInterface;',
            'Test.beforeAll(async function() {',
            '    const listening = await Socket.serveOnLoopback(function() {});',
            '    Assert.succeeded(listening);',
            '    server = listening.server;',
            '});',
            'Test.afterAll(async function() { await server?.close(); });',
            "Test.case('a server open while tests run', async function() {",
            "    Assert.true(await Socket.answers({ host: '127.0.0.1', port: server.port }, { timeoutInMilliseconds: 1000 }));",
            '});',
        ].join('\n'),
    ),
    contextUndoes: runPlanted(
        'ContextUndoes',
        [
            // Checking the former case's directory through File.exists could read false from the case seal alone.
            "import { existsSync } from 'node:fs';",
            "import { File } from '@nexus/source/file-system/File';",
            "import { Path } from '@nexus/source/file-system/Path';",
            "let made = '';",
            "Test.group('a test context', function() {",
            "    Test.case('makes and changes', function(testContext) {",
            '        made = testContext.temporaryDirectory();',
            "        Assert.succeeded(File.write(Path.join(made, 'file.txt'), 'kept until the test ends'));",
            "        testContext.setEnvironmentVariable('NEXUS_PLANTED_HAD', 'changed');",
            "        testContext.setEnvironmentVariable('NEXUS_PLANTED_NEW', 'new');",
            // Run last first: the async one clears what the other set, so the seal finds nothing left.
            "        testContext.afterTest(async function() { await Promise.resolve(); Reflect.deleteProperty(process.env, 'NEXUS_PLANTED_AFTER'); });",
            "        testContext.afterTest(function() { process.env.NEXUS_PLANTED_AFTER = 'set by afterTest'; });",
            '    });',
            "    Test.case('finds it undone', function() {",
            "        Assert.equal(process.env.NEXUS_PLANTED_HAD, 'had');",
            '        Assert.equal(process.env.NEXUS_PLANTED_NEW, undefined);',
            '        Assert.false(existsSync(made));',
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
        Path.join(import.meta.dirname, 'tests', 'AssertionVerdicts.ts'),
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
    // A simulated case fails under the first seed whose world draws a 3, seed 3, and says how to run it alone.
    simulates: runPlanted('Simulates', plantedSimulation),
    simulatesOneFailingSeed: runPlanted('Simulates', plantedSimulation, { NEXUS_SIMULATION_SEED: '8' }),
    simulatesOnePassingSeed: runPlanted('Simulates', plantedSimulation, { NEXUS_SIMULATION_SEED: '2' }),
    // A save in place, crashing on the seed's say, judged by starting again; and a crash with nothing to judge it.
    savesInPlace: runPlanted('SavesInPlace', plantedSaveInPlace),
    crashesUnjudged: runPlanted(
        'CrashesUnjudged',
        [
            "import { File } from '@nexus/source/file-system/File';",
            "Test.simulate('writes a file', { seeds: 1, faultRates: { FileSystemCrash: 1 } }, function() { File.write('/a.txt', 'a'); });",
        ].join('\n'),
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
    // Two cases share a name, so a hook can't tell which it runs for, and the one on its manual clock is failed for it.
    sharesNameOnManualClock: runPlanted(
        'SharesNameOnManualClock',
        [
            "Test.group('a clock', function() {",
            '    Test.beforeEach(function() {});',
            "    Test.case('moves', { manualClock: true }, function() { Assert.true(true); });",
            "    Test.case('moves', function() { Assert.true(true); });",
            '});',
        ].join('\n'),
    ),
};

void NodeTest.describe('the seal', function() {
    void NodeTest.test('passes a file that leaves nothing behind', async function() {
        const run = await runs.clean;
        Assert.same(run.exitCode, 0, run.standardError);
        Assert.same(unitOutcome(run), 'Passed');
        Assert.equal(linesOfType(run, 'Failure'), []);
    });

    void NodeTest.test('fails a file that leaves a timer running', async function() {
        const run = await runs.leaksTimer;
        Assert.same(run.exitCode, 1);
        Assert.same(unitOutcome(run), 'Failed');
        Assert.matches(failureMessages(run), /LeaksTimer\.ts leaked: it left 1 Timeout open/u);
    });

    void NodeTest.test('fails a file that sets an environment variable and leaves it', async function() {
        const run = await runs.setsVariable;
        Assert.same(unitOutcome(run), 'Failed');
        Assert.matches(failureMessages(run), /set the environment variable NEXUS_PLANTED_SET and didn't remove it/u);
    });

    void NodeTest.test('fails a file that changes an environment variable and leaves it', async function() {
        const run = await runs.changesVariable;
        Assert.same(unitOutcome(run), 'Failed');
        Assert.matches(
            failureMessages(run),
            /changed the environment variable NEXUS_PLANTED_HAD and didn't put it back/u,
        );
    });

    void NodeTest.test('fails a file that writes beside itself', async function() {
        const run = await runs.writesBeside;
        Assert.same(unitOutcome(run), 'Failed');
        Assert.matches(failureMessages(run), /wrote written\.txt beside itself/u);
    });

    void NodeTest.test('fails a file that holds no test', async function() {
        const run = await runs.holdsNoTest;
        Assert.same(run.exitCode, 1);
        Assert.matches(failureMessages(run), /the file holds no test/u);
    });

    void NodeTest.test(
        'a file that imports none of the testing module and runs no test fails in the reporter',
        async function() {
            const run = await runs.importsNothing;
            Assert.same(unitOutcome(run), 'Failed');
            Assert.matches(failureMessages(run), /the file holds no test/u);
        },
    );

    void NodeTest.test("runs the file's own afterAll once every test group has ended", async function() {
        const run = await runs.afterAllAfterEveryDescribe;
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        Assert.equal(
            linesOfType(run, 'UnitEnded').map(function(line) {
                return fieldOf(line, 'outcome');
            }),
            ['Passed'],
        );
    });

    void NodeTest.test("runs a setup module's afterAll after the file's own, the reverse of setup", async function() {
        const run = await runs.teardownUnwindsInReverse;
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
    });

    void NodeTest.test(
        'runs afterAll and afterEach hooks last registered first, in a group and at the file',
        async function() {
            const run = await runs.hooksRunLastRegisteredFirst;
            Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        },
    );

    void NodeTest.test(
        'looks from the first registration, so a variable set as the file loads is not a leak',
        async function() {
            const run = await runs.setsVariableAsItLoads;
            Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
            Assert.same(unitOutcome(run), 'Passed');
        },
    );

    void NodeTest.test('lets a file put back as it ends a variable it set as it loaded', async function() {
        const run = await runs.putsBackVariableSetAsItLoads;
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        Assert.same(unitOutcome(run), 'Passed');
    });

    void NodeTest.test("runs the file's own afterAll before it looks for leaks", async function() {
        const run = await runs.closesInAfterAll;
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        Assert.same(unitOutcome(run), 'Passed');
    });
});

void NodeTest.describe('registration fails closed', function() {
    void NodeTest.test('a test group that holds no test case fails', async function() {
        const run = await runs.emptyDescribe;
        Assert.same(unitOutcome(run), 'Failed');
        Assert.matches(failureMessages(run), /Test\.group\('empty'\) holds no test case/u);
    });

    void NodeTest.test(
        'a skip with an empty reason fails the file as it loads, and the reporter says why',
        async function() {
            const run = await runs.emptySkip;
            Assert.same(run.exitCode, 1);
            Assert.same(unitOutcome(run), 'Failed');
            Assert.matches(
                failureMessages(run),
                /^the file failed to run: Error: Test\.case\('skipped'\) is skipped with an empty reason/u,
            );
        },
    );

    void NodeTest.test('an async test group fails the run', async function() {
        const run = await runs.asynchronousDescribe;
        Assert.same(run.exitCode, 1);
        Assert.same(unitOutcome(run), 'Failed');
        Assert.matches(failureMessages(run), /has an async body/u);
    });

    void NodeTest.test(
        'a test group whose body throws before any case registers fails the run, saying why',
        async function() {
            const run = await runs.throwsWhileRegistering;
            Assert.same(run.exitCode, 1);
            Assert.same(unitOutcome(run), 'Failed');
            Assert.matches(
                failureMessages(run),
                /Test\.case\('computed'\) is named by a value computed as the file runs/u,
            );
        },
    );

    void NodeTest.test('a test registered as the file loads, after an await, runs', async function() {
        const run = await runs.awaitsBeforeLastTest;
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        Assert.same(unitOutcome(run), 'Passed');
    });

    void NodeTest.test('a test registered inside a running test fails it', async function() {
        const run = await runs.registersInsideTest;
        Assert.same(unitOutcome(run), 'Failed');
        Assert.matches(failureMessages(run), /Test\.case\('inner'\) was called inside Test\.case\('outer'\)/u);
    });

    void NodeTest.test('a test group skipped with its reason skips every case it holds', async function() {
        const run = await runs.skipsDescribeWithReason;
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        Assert.equal(linesOfType(run, 'Failure'), []);
        Assert.equal(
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
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        Assert.same(unitOutcome(run), 'Passed');
    });

    void NodeTest.test(
        'a case named by a value computed as the file runs fails the file as it loads',
        async function() {
            const run = await runs.namedByValue;
            Assert.same(run.exitCode, 1);
            Assert.matches(
                failureMessages(run),
                /Test\.case\('holds a queue'\) is named by a value computed as the file runs/u,
            );
        },
    );

    void NodeTest.test('cases named by literals, on one line or several, run', async function() {
        const run = await runs.namedByLiteral;
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        Assert.same(unitOutcome(run), 'Passed');
    });

    void NodeTest.test(
        'a case named with "should" fails the file as it loads, saying the present tense',
        async function() {
            const run = await runs.namedShould;
            Assert.same(run.exitCode, 1);
            Assert.same(unitOutcome(run), 'Failed');
            Assert.matches(
                failureMessages(run),
                /Test\.case\('should hold an item'\)'s name starts with "should"; say what is true, in the present tense/u,
            );
        },
    );

    void NodeTest.test('a case named with a period at its end fails the file as it loads', async function() {
        const run = await runs.namedWithPeriod;
        Assert.same(run.exitCode, 1);
        Assert.matches(failureMessages(run), /Test\.case\('holds an item\.'\)'s name ends with a period/u);
    });

    void NodeTest.test('a case named with an ordinary capitalized word fails the file as it loads', async function() {
        const run = await runs.namedWithOrdinaryCapital;
        Assert.same(run.exitCode, 1);
        Assert.matches(failureMessages(run), /Test\.case\('Holds an item'\)'s name starts with a capital/u);
    });

    void NodeTest.test('a case named from a name that keeps its case runs', async function() {
        const run = await runs.namedWithCapital;
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        Assert.same(unitOutcome(run), 'Passed');
    });

    void NodeTest.test("a skip with its reason skips the file's one test", async function() {
        const run = await runs.skipsWithReason;
        Assert.same(run.exitCode, 0);
        Assert.same(unitOutcome(run), 'Skipped');
        Assert.equal(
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
            Assert.same(run.exitCode, 1);
            const failures = linesOfType(run, 'Failure');
            Assert.same(failures.length, 1, failureMessages(run));
            Assert.same(fieldOf(failures[0], 'test'), 'the environment › is changed by hand');
            Assert.matches(
                String(fieldOf(failures[0], 'message')),
                /^the case set the environment variable NEXUS_PLANTED_BY_HAND, outside testContext\.setEnvironmentVariable/u,
            );
        },
    );

    void NodeTest.test('says the seed of a failing case that drew, and draws the same from it', async function() {
        const first = await runs.drawsRandom;
        const again = await runs.drawsRandomAgain;
        const other = await runs.drawsRandomFromAnotherSeed;
        Assert.matches(
            failureMessages(first),
            /\nrandom: this case drew from its seeded randomness; rerun with NEXUS_TEST_RANDOM_SEED=42/u,
        );
        Assert.same(failureMessages(again), failureMessages(first));
        Assert.notSame(failureMessages(other), failureMessages(first));
    });

    void NodeTest.test(
        'names the seed a simulated case failed under, and runs just that seed when asked',
        async function() {
            const all = await runs.simulates;
            Assert.same(all.exitCode, 1);
            Assert.matches(
                failureMessages(all),
                /\nsimulation: failed under seed 3, in [^,]+, trace [0-9a-f]{12}; run just this seed with NEXUS_SIMULATION_SEED=3/u,
            );
            const failingSeed = await runs.simulatesOneFailingSeed;
            Assert.same(failingSeed.exitCode, 1);
            Assert.matches(failureMessages(failingSeed), /\nsimulation: failed under seed 8, /u);
            const passingSeed = await runs.simulatesOnePassingSeed;
            Assert.same(passingSeed.exitCode, 0, `${failureMessages(passingSeed)}\n${passingSeed.standardError}`);
        },
    );

    void NodeTest.test('fails a simulated case by what starting again after a crash finds', async function() {
        const savesInPlace = await runs.savesInPlace;
        Assert.same(savesInPlace.exitCode, 1);
        Assert.matches(failureMessages(savesInPlace), /^Assert\.oneOf failed/u);
        Assert.matches(
            failureMessages(savesInPlace),
            /\nsimulation: failed under seed \d+, in the program's life 2, after a crash, in /u,
        );
        const unjudged = await runs.crashesUnjudged;
        Assert.same(unjudged.exitCode, 1);
        Assert.matches(
            failureMessages(unjudged),
            /^the machine crashed, and the case says nothing of what should survive/u,
        );
    });
});

void NodeTest.describe('concurrent cases', function() {
    void NodeTest.test("run together after the group's sequential cases", async function() {
        const run = await runs.runsConcurrentCasesAfterSequential;
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        Assert.same(unitOutcome(run), 'Passed');
    });

    void NodeTest.test('outside every group fail the file as it loads', async function() {
        const run = await runs.concurrentOutsideGroup;
        Assert.same(run.exitCode, 1);
        Assert.matches(failureMessages(run), /is concurrent outside every test group/u);
    });

    void NodeTest.test(
        'are refused setEnvironmentVariable, and their failures name the group, not the machinery',
        async function() {
            const run = await runs.setsVariableWhileConcurrent;
            Assert.same(run.exitCode, 1);
            const failures = linesOfType(run, 'Failure');
            Assert.equal(
                failures.map(function(failure) {
                    return fieldOf(failure, 'test');
                }),
                ['at once › sets a variable', 'at once › fails on its own'],
            );
            Assert.matches(
                failureMessages(run),
                /setEnvironmentVariable\('NEXUS_PLANTED_AT_ONCE'\) is refused in a case that runs at once/u,
            );
        },
    );
});

void NodeTest.describe('test material', function() {
    void NodeTest.test('is read from tests/, and golden files hold a value or say how it differs', async function() {
        const run = await runs.readsTestFiles;
        Assert.same(run.exitCode, 1);
        const failures = linesOfType(run, 'Failure');
        Assert.equal(
            failures.map(function(failure) {
                return fieldOf(failure, 'test');
            }),
            [
                'test material › holds a value that differs',
                'test material › holds a value to a golden file that is missing',
            ],
            failureMessages(run),
        );
        Assert.matches(failureMessages(run), /golden\('Sample'\) differs from tests\/Sample\.golden/u);
        Assert.matches(failureMessages(run), /golden\('Missing'\) failed: tests\/Missing\.golden doesn't exist/u);
    });

    void NodeTest.test('is written by an update run, which the seal lets stand', async function() {
        const run = await runs.updatesGolden;
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        Assert.same(unitOutcome(run), 'Passed');
    });
});

void NodeTest.describe('a benchmark', function() {
    void NodeTest.test('loops once in an ordinary run, and fails when its body never loops', async function() {
        const run = await runs.benchmarks;
        const failures = linesOfType(run, 'Failure');
        Assert.equal(
            failures.map(function(failure) {
                return fieldOf(failure, 'test');
            }),
            ['a body that never loops'],
            failureMessages(run),
        );
        Assert.matches(failureMessages(run), /never finished looping/u);
    });
});

void NodeTest.describe('a table', function() {
    void NodeTest.test('runs each row as a case, a failing row named under the table', async function() {
        const run = await runs.table;
        Assert.same(run.exitCode, 1);
        const failures = linesOfType(run, 'Failure');
        Assert.same(failures.length, 1);
        Assert.same(fieldOf(failures[0], 'test'), 'doubling › doubles each number › two');
        Assert.equal(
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
        Assert.same(run.exitCode, 1);
        Assert.matches(failureMessages(run), /Test\.table\('doubles each number'\) has no row, so it judges nothing/u);
    });

    void NodeTest.test('with two rows named alike fails the file as it loads', async function() {
        const run = await runs.tableWithRowsNamedAlike;
        Assert.same(run.exitCode, 1);
        Assert.matches(failureMessages(run), /has two rows named 'one'/u);
    });
});

void NodeTest.describe('a failed assertion', function() {
    void NodeTest.test(
        "fails the case when the code that called it swallows its throw, at the assertion's own line",
        async function() {
            const run = await runs.swallowedByCaller;
            Assert.same(run.exitCode, 1);
            Assert.same(unitOutcome(run), 'Failed');
            const failures = linesOfType(run, 'Failure');
            Assert.same(failures.length, 1);
            Assert.matches(
                String(fieldOf(failures[0], 'message')),
                /^Assert\.equal failed: the values differ\nexpected: 3\ncame: {5}2\nThe assertion's throw was caught/u,
            );
            // The planted source's fourth line, the Assert.equal, after the two import lines.
            Assert.same(fieldOf(failures[0], 'line'), 6);
        },
    );

    void NodeTest.test("fails the case when the case's own catch swallows it", async function() {
        const run = await runs.swallowedInCase;
        Assert.same(unitOutcome(run), 'Failed');
        Assert.matches(
            failureMessages(run),
            /^Assert\.true failed: the condition is false\nreason: caught by the case/u,
        );
    });

    void NodeTest.test(
        'is judged, not swallowed, when Assert.throws or Assert.rejects holds it to failing',
        async function() {
            const run = await runs.judgedByThrows;
            Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
            Assert.same(unitOutcome(run), 'Passed');
        },
    );
});

void NodeTest.describe('the test context', function() {
    void NodeTest.test('undoes its directory and variables when the test ends', async function() {
        const run = await runs.contextUndoes;
        Assert.same(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
        Assert.same(unitOutcome(run), 'Passed');
    });

    void NodeTest.test(
        "fails the case when a fake's method it wasn't given is called, even when the caller catches it",
        async function() {
            const run = await runs.fakeOfRefusesCaught;
            Assert.same(run.exitCode, 1);
            Assert.same(unitOutcome(run), 'Failed');
            Assert.matches(
                failureMessages(run),
                /^`claude\.stream` was called, and the fake doesn't have it\nThe assertion's throw was caught/u,
            );
        },
    );

    void NodeTest.test('fails a case on its manual clock whose full name another case shares', async function() {
        const run = await runs.sharesNameOnManualClock;
        Assert.same(run.exitCode, 1);
        Assert.same(unitOutcome(run), 'Failed');
        Assert.matches(
            failureMessages(run),
            /Test\.case\('moves'\) runs on its manual clock or seeded random, .* 'a clock > moves', and another case has that name too/u,
        );
    });
});

void NodeTest.describe('the reporter', function() {
    void NodeTest.test('says where a failed assertion failed, its path of names and how to rerun it', async function() {
        const run = await runs.failsAssertion;
        const failures = linesOfType(run, 'Failure');
        Assert.same(failures.length, 1);
        const failure = failures[0];
        Assert.same(fieldOf(failure, 'test'), 'a group › a failing test');
        Assert.matches(String(fieldOf(failure, 'file')), /FailsAssertion\.ts$/u);
        // The planted source's second line, after the two import lines.
        Assert.same(fieldOf(failure, 'line'), 4);
        Assert.matches(
            String(fieldOf(failure, 'message')),
            /^Assert\.equal failed: the values differ\nexpected: 3\ncame: {5}2\nworld: the Test environment, nexus at (?:commit [0-9a-f]{12}|an unknown commit), time zone UTC, seed \d+$/u,
        );
        Assert.matches(
            String(fieldOf(failure, 'rerun')),
            /^node --import tsx --test --test-name-pattern=a failing test .*FailsAssertion\.ts$/u,
        );
        Assert.equal(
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
    // The runner judges the assertion library's own verdicts, so a broken assertion cannot pass itself.
    void NodeTest.test(
        'fails what it must and passes what it may, in a run of its own',
        async function(context: NodeTest.TestContext) {
            const run = await runs.assertionVerdicts;
            context.assert.strictEqual(run.exitCode, 0, `${failureMessages(run)}\n${run.standardError}`);
            context.assert.deepStrictEqual(linesOfType(run, 'Failure'), []);
            context.assert.deepStrictEqual(
                linesOfType(run, 'Count').map(function(line) {
                    return [fieldOf(line, 'name'), fieldOf(line, 'value')];
                }),
                [
                    ['tests', 13],
                    ['failed', 0],
                    ['skipped', 0],
                ],
            );
        },
    );
});
