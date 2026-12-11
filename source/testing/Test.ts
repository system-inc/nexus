/*
 * The house's way to write a test: `Test`, its groups, cases and four hooks, with node:test as the engine underneath.
 * Every file that imports it is sealed: when the file ends, it fails if it held no test case, or if it left a handle
 * open, an environment variable changed or a file written beside itself (see test/TestSeal.ts).
 *
 * Its file system seal covers only file access through nexus's file-system module (source/file-system/), and only in
 * report mode. Each case and its per-case hooks run against the file system in effect, scoped (see
 * FileSystemScopedAdapter.ts) to a policy that reads in the project (the nearest .git above the test file) and the case's
 * temporary directories, and writes in its temporary directories; a path outside is logged on the case as
 * "would refuse: ...", never failed. A case may run its own work against another file system, as one in memory, with
 * runWithFileSystem. A direct node:fs call, a child process and a native addon are not seen; the nexus files that call
 * node:fs directly are listed in source/file-system/tests/DirectFileSystemUsers.json.
 *
 * A case may ask, with its manualClock and seededRandom options, to run with its per-case hooks on its manual clock and
 * under its seeded random as the clock and the random in effect (see Clock.ts and Random.ts), so every wait the code
 * under test makes moves only when the case advances the clock, and every draw comes out the same again from its seed.
 * A case that asks for neither runs on the machine's clock and the platform's random, as any program does.
 *
 * Test.simulate runs an ordinary body under many seeds, each in a simulated world of its own (see Simulation.ts) whose
 * clock never waits and whose disk fails on the seed's say; a failure names its seed, and NEXUS_SIMULATION_SEED runs
 * that seed alone.
 *
 * It fails closed. A skip carries its reason, a test group that holds no test case fails, and there is no way to run one
 * test case alone from the file itself, since a committed `only` silently stops every other test; the runner's name filter does
 * that instead. Nothing here patches a global: a stand-in reaches the code under test because the test passes it in.
 *
 * Its assertions are here too, as `Assert`, so a test file imports everything it needs from this one module: each a
 * function typed so a comparison that can never hold doesn't compile, each failing with a message that says what was
 * expected and what came, in plain words.
 */

// Dependencies - Node
import * as NodeTest from 'node:test';
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import { AsynchronousContext } from '@nexus/source/coordination/AsynchronousContext';
/*
 * A test file is its own program under `node --test`, and every one imports this, so it enters the test environment,
 * with its time zone pinned, for whichever runner started it, before every module below. A runner that preloads
 * EnterTestEnvironment has entered it already, and entering it again does nothing.
 */
import '@nexus/source/environment/EnterTestEnvironment';
import { enteredEnvironment } from '@nexus/source/environment/Environment';
import { currentEnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { EnvironmentVariablesNativeAdapter } from '@nexus/source/environment/environment-variables/EnvironmentVariablesNativeAdapter';
import { testWorldStamp } from '@nexus/source/environment/environments/TestEnvironment';
import { Assert, AssertionError, collectAssertionFailures } from '@nexus/source/errors/Assert';
import { recordIfBug } from '@nexus/source/errors/Bug';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { currentFileSystem, runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import type { FileSystemPolicyInterface } from '@nexus/source/file-system/FileSystemPolicy';
import { runOutsideFileSystemPolicy } from '@nexus/source/file-system/FileSystemPolicy';
import { fileSystemScopedAdapter } from '@nexus/source/file-system/FileSystemScopedAdapter';
import { Path } from '@nexus/source/file-system/Path';
import { Random, runWithRandom } from '@nexus/source/security/Random';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';
import { hashSeedText } from '@nexus/source/security/random/RandomSeededAdapter';
import { RandomTestAdapter } from '@nexus/source/security/random/RandomTestAdapter';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Machine } from '@nexus/source/system/Machine';
import { Process } from '@nexus/source/system/Process';
import type { SimulationOptionsInterface, SimulationRunType } from '@nexus/source/testing/Simulation';
import { Simulation } from '@nexus/source/testing/Simulation';
import type { TestFakeGivenType, TestFakeOfType, TestFakeType } from '@nexus/source/testing/TestFake';
import { testFake, testFakeOf } from '@nexus/source/testing/TestFake';
import { TestBenchmark } from '@nexus/source/testing/test/TestBenchmark';
import { TestConcurrentCasesName } from '@nexus/source/testing/test/TestReporter';
import { takeTestSealSnapshot, testSealLeaks } from '@nexus/source/testing/test/TestSeal';
import {
    installTestTripwires,
    testTripwiresMode,
    TestTripwiresVariable,
} from '@nexus/source/testing/test/TestTripwires';
import { runWithClock } from '@nexus/source/time/Clock';
import { ClockManualAdapter } from '@nexus/source/time/clock/ClockManualAdapter';

// How a test case may be run differently. Nothing else is offered until a real test needs it.
export interface TestCaseOptionsInterface {
    // Skips the test, saying why. An empty reason is refused, since a skip nobody can explain is never revisited.
    readonly skip?: string;
    // Fails the test when it runs longer than this.
    readonly timeoutInMilliseconds?: number;
    // Runs the case at once with its group's other concurrent cases, after the group's sequential cases have run, as Go
    // runs a t.Parallel test after its siblings that aren't. Only a case in a group may: a group is what runs it beside
    // others. Refused setEnvironmentVariable, as every case that runs at once is.
    readonly concurrent?: boolean;
    // Runs the case, its per-case hooks and its afterTest work under its seeded random, testContext.random, as the random
    // in effect (see Random.ts), so every draw through Random comes out the same again from the case's seed.
    readonly seededRandom?: boolean;
    // Runs the case, its per-case hooks and its afterTest work on its manual clock, testContext.clock, as the clock in
    // effect (see Clock.ts), so every wait and every read of the time through it moves only when the case advances it.
    readonly manualClock?: boolean;
}

/*
 * The runner's own settings, each read from this process's own variables, the ones the runner was started with, never
 * stand-ins a case runs under, which can't change how the run was started.
 */
// The variable a runner sets to replay a run's randomness: every case's seed follows from it and the case's path.
const randomSeedVariable = 'NEXUS_TEST_RANDOM_SEED';
// The variable a runner sets, as its --update, for golden files to be written rather than compared.
const updateGoldenVariable = 'NEXUS_TEST_UPDATE_GOLDEN';
// The variable a runner sets, as its --benchmark, for each benchmark to loop long enough to time.
const benchmarkVariable = 'NEXUS_TEST_BENCHMARK';
// The variable that replays one seed of every Test.simulate, the one a failure named, rather than run them all.
const simulationSeedVariable = 'NEXUS_SIMULATION_SEED';
// The golden files, and the folders holding them, an update run wrote, which the seal lets stand.
const goldenWrites = new Set<string>();

// A test case's own tools, handed to its body. Everything it makes or changes is undone when the test ends, passed or failed.
export class TestContext {
    // What to undo when the test ends, run last first.
    private readonly undoings: (() => void | Promise<void>)[] = [];
    private readonly randomSeed: number;
    // Whether the case runs at once with others, which refuses it what changes the whole process.
    private readonly concurrent: boolean;
    // The test file that registered the case, or undefined when the stack named none.
    private readonly testFile: string | undefined;
    // Records a failure on the case, as a failed assertion is, so the case fails even when the code around it catches it.
    private readonly recordFailure: (failure: AssertionError) => void;
    private readonly messages: string[] = [];
    // The temporary directories the case made, which its file system seal lets it read and write.
    private readonly madeDirectories: string[] = [];
    private clockHeld: ClockManualAdapter | undefined;
    private randomHeld: RandomTestAdapter | undefined;

    constructor(
        randomSeed: number,
        concurrent: boolean,
        testFile: string | undefined,
        recordFailure: (failure: AssertionError) => void,
    ) {
        this.randomSeed = randomSeed;
        this.concurrent = concurrent;
        this.testFile = testFile;
        this.recordFailure = recordFailure;
    }

    // Says something about the case in the run's report, beside its verdict, as Go's t.Log does.
    log(message: string): void {
        this.messages.push(message);
    }

    // What the case said with log, in order.
    logged(): readonly string[] {
        return this.messages;
    }

    // The text of a file in the tests/ folder beside the case's test file, where a module keeps its test material.
    readTestFile(name: string): string {
        return requireSuccessOutcome(File.readText(this.testFilePath(name, 'readTestFile'))).text;
    }

    /*
     * Holds value to the golden file tests/<name>.golden beside the case's test file: text as it is, anything else as
     * JSON indented by four spaces with a newline at its end. A run with NEXUS_TEST_UPDATE_GOLDEN=1 (the runner's
     * --update) writes the file instead, so a change in what the code makes is reviewed as a change to the file.
     */
    golden(name: string, value: unknown): void {
        if(!/^[A-Z][A-Za-z0-9]*$/u.test(name)) {
            throw new Error(
                `golden('${name}') names its file in PascalCase, as the house names files: Sample, not sample`,
            );
        }
        const path = this.testFilePath(`${name}.golden`, 'golden');
        const text = typeof value === 'string' ? value : `${encodeJson(value, undefined, 4)}\n`;
        if(EnvironmentVariablesNativeAdapter.get(updateGoldenVariable) === '1') {
            requireSuccessOutcome(File.write(path, text, { createDirectories: true }));
            goldenWrites.add(requireSuccessOutcome(File.realPath(path)).realPath);
            goldenWrites.add(requireSuccessOutcome(File.realPath(Path.directory(path))).realPath);
            return;
        }
        if(File.missing(path)) {
            Assert.fail(
                `golden('${name}') failed: tests/${name}.golden doesn't exist; run with ${updateGoldenVariable}=1 ` +
                    "(the runner's --update) to write it, then read what it wrote",
            );
        }
        // Compared line by line, so a difference reads as a diff of the file.
        Assert.equal(
            text.split('\n'),
            requireSuccessOutcome(File.readText(path)).text.split('\n'),
            `golden('${name}') differs from tests/${name}.golden; run with ${updateGoldenVariable}=1 (the runner's --update) to take the new value`,
        );
    }

    // The path of a file in the tests/ folder beside the case's test file, its name refused when it would reach past it.
    private testFilePath(name: string, method: string): string {
        if(this.testFile === undefined) {
            throw new Error(`${method}('${name}') can't tell which test file registered this case`);
        }
        if(name === '' || name === '.' || name === '..' || /[/\\]/u.test(name)) {
            throw new Error(`${method}('${name}') takes a file's name in tests/, never a path`);
        }
        return Path.join(Path.directory(this.testFile), 'tests', name);
    }

    /*
     * The case's own clock, virtual: it starts at the Unix epoch, moves only when the case advances it, and runs work
     * scheduled on it as it moves past. Code under test reads it because the case hands it in, as a ClockAdapterInterface, or,
     * in a case registered with manualClock, as the clock in effect; startAt sets the day a case needs before the clock
     * moves.
     */
    get clock(): ClockManualAdapter {
        this.clockHeld ??= new ClockManualAdapter();
        return this.clockHeld;
    }

    // The case's own randomness, seeded, so a failure it led to happens again from the seed the failure names. Code under
    // test draws from it because the case hands it in, or, in a case registered with seededRandom, as the random in effect.
    get random(): RandomTestAdapter {
        this.randomHeld ??= new RandomTestAdapter(this.randomSeed);
        return this.randomHeld;
    }

    // Whether the case drew from its randomness, so its failure says the seed.
    drewRandom(): boolean {
        return this.randomHeld?.hasDrawn() ?? false;
    }

    // A new, empty directory of the test's own under the system's temporary directory, removed with everything in it
    // when the test ends.
    temporaryDirectory(): string {
        // The runner's own work, made outside the case's seal, which judges a case by these directories once they exist.
        const directory = requireSuccessOutcome(
            runOutsideFileSystemPolicy(function() {
                return Directory.createTemporary('nexus-test-');
            }),
        ).path;
        this.madeDirectories.push(directory);
        this.undoings.push(function() {
            requireSuccessOutcome(Directory.remove(directory));
        });
        return directory;
    }

    // The temporary directories the case has made so far, in the order it made them.
    temporaryDirectories(): readonly string[] {
        return this.madeDirectories;
    }

    /*
     * Sets an environment variable for the rest of the test, or removes it when value is undefined, and puts back what
     * was there when the test ends. The change is made to the variables in effect (environment/EnvironmentVariables.ts),
     * this process's own outside every run, and put back on those same ones.
     */
    setEnvironmentVariable(name: string, value: string | undefined): void {
        if(this.concurrent) {
            throw new Error(
                `setEnvironmentVariable('${name}') is refused in a case that runs at once with others, since the ` +
                    'environment is the whole process; run the case on its own, or hand the value to the code under test',
            );
        }
        const variablesInEffect = currentEnvironmentVariables();
        const previous = variablesInEffect.get(name);
        this.undoings.push(function() {
            variablesInEffect.set(name, previous);
        });
        variablesInEffect.set(name, value);
    }

    // Runs work when the test ends, passed or failed, after the test's body and before anything made earlier is
    // undone, so a reader, server or subscription the test opened is closed even when an assertion stops it early.
    afterTest(work: () => void | Promise<void>): void {
        this.undoings.push(work);
    }

    // A function that answers as implementation does and records each call, to pass to the code under test.
    fake<Arguments extends readonly unknown[], Result>(
        implementation: (...values: Arguments) => Result,
    ): TestFakeType<Arguments, Result> {
        return testFake(implementation);
    }

    /*
     * An object to pass where Interface is taken, named name in what it says, made from the members given: each given
     * method a fake recording its calls, read as fake.calls.method. Interface is named at the call, never inferred, so
     * a member it doesn't have is refused as the test compiles. Calling a method that wasn't given fails the case,
     * saying which, even when the code under test catches the throw.
     */
    fakeOf<Interface extends object>(
        name: string,
        given: TestFakeGivenType<NoInfer<Interface>>,
    ): TestFakeOfType<Interface> {
        return testFakeOf<Interface>(name, given, this.recordFailure);
    }

    // Undoes everything the test made or changed, last first, every undoing running even when one before it throws.
    // Answers the first undoing's error, or undefined when every one succeeded.
    async undoAll(): Promise<unknown> {
        let firstError: unknown;
        for(const undoing of this.undoings.reverse()) {
            try {
                await undoing();
            }
            catch(error) {
                // An undoing's bug fails its test as any other error does, so the two are kept alike.
                if(
                    !recordIfBug(error, function(bug) {
                        firstError ??= bug;
                    })
                ) {
                    firstError ??= error;
                }
            }
        }
        this.undoings.length = 0;
        return firstError;
    }
}

// How a test group may be run differently.
export interface TestGroupOptionsInterface {
    // Skips every test case the group holds, saying why. An empty reason is refused, as a test case's is.
    readonly skip?: string;
    // Runs every test case the group holds at once with each other, up to the machine's cores, as Go's t.Parallel does:
    // for cases that share nothing and mostly wait on processes of their own. A case that runs at once with others is
    // refused setEnvironmentVariable, since the environment is the whole process's.
    readonly concurrent?: boolean;
}

export type TestCaseBodyType = (testContext: TestContext) => void | Promise<void>;
export type TestHookType = () => void | Promise<void>;

// How deep in test groups registration is now; 0 is the file's own level.
let groupDepth = 0;
// The names of the test groups registration is inside now, outermost first, so a case knows its whole path.
const groupPath: string[] = [];

// An afterEach hook and the file it was registered in, whose file system seal it runs under.
interface EachHookInterface {
    readonly hook: TestHookType;
    readonly file: string | undefined;
}

// A test group as its body registers: whether its cases run at once, and the concurrent cases of a group that isn't,
// held to run after its sequential ones.
interface GroupFrameInterface {
    readonly concurrent: boolean;
    readonly deferredConcurrentCases: (() => void)[];
    // The group's afterAll and afterEach hooks in the order registered, each run last registered first.
    readonly afterAllHooks: TestHookType[];
    readonly afterEachHooks: EachHookInterface[];
}

const groupFrames: GroupFrameInterface[] = [];

// The most cases that run at once in one group: the machine's cores, as Go's -parallel defaults to.
const concurrentCaseLimit = Machine.processorCount();

// The run's seed: the runner's when it gives one, else drawn once for the process and said with any failure it led to.
function runRandomSeed(): number {
    const given = EnvironmentVariablesNativeAdapter.get(randomSeedVariable);
    if(given === undefined) {
        // From the platform's source, never a random in effect, so no run this module loads inside can fix the seed.
        return Random.integerBelow(0x1_0000_0000, RandomNativeAdapter.fillWords);
    }
    const seed = Number(given);
    if(!/^\d+$/u.test(given) || seed > 0xff_ff_ff_ff) {
        throw new Error(`${randomSeedVariable} is a whole number from 0 to 4294967295, not '${given}'`);
    }
    return seed;
}

const runSeed = runRandomSeed();

// The seed NEXUS_SIMULATION_SEED names for every Test.simulate to run alone, or undefined to run each one's seeds.
function simulationSeedToReplay(): number | undefined {
    const given = EnvironmentVariablesNativeAdapter.get(simulationSeedVariable);
    if(given === undefined) {
        return undefined;
    }
    const seed = Number(given);
    if(!/^\d+$/u.test(given) || seed > 0xff_ff_ff_ff) {
        throw new Error(`${simulationSeedVariable} is a whole number from 0 to 4294967295, not '${given}'`);
    }
    return seed;
}

const replayedSimulationSeed = simulationSeedToReplay();
/*
 * The reason of the skipped test group registration is inside now, or undefined. node:test neither runs a skipped
 * suite's body nor counts it, so the body runs here as any other, and every test case in it is skipped with the reason,
 * counted and said, while none of its hooks is registered, since they set up for cases that won't run.
 */
let groupSkipReason: string | undefined;
// How many tests the process has registered, skipped ones included.
let testsRegistered = 0;
// The test case running now, as its body and everything the body awaits see it.
interface RunningTestInterface {
    readonly name: string;
    // Every assertion that failed in the case and every call its fakes refused, in order, kept so a failure something
    // caught still fails the case.
    readonly failures: AssertionError[];
}

// Holds the running test inside its body and everything the body awaits, so a registration made from inside a test is
// told apart from one a file makes while an earlier test runs, as a file that awaits before its last test does, and so
// a failed assertion is recorded on the case it failed in.
const runningTest = new AsynchronousContext<RunningTestInterface>();

/*
 * The tripwires on Date.now, Math.random, setTimeout and setInterval (test/TestTripwires.ts), laid only when
 * NEXUS_TEST_TRIPWIRES asks for them, Throw or Record, and tripping only inside a running case. Off, no global is
 * touched.
 */
installTestTripwires({
    mode: testTripwiresMode(EnvironmentVariablesNativeAdapter.get(TestTripwiresVariable)),
    runningCase: function() {
        return runningTest.get()?.name;
    },
});

// One run of a case: what its body records failures on, and its tools.
interface CaseRunInterface {
    readonly running: RunningTestInterface;
    readonly testContext: TestContext;
}

/*
 * A registered case, as its per-case hooks find it: the options it asked for, and its run for node:test's context.
 * node:test types a hook's context as a test's or a suite's; a per-case hook's is always the test's own, the one its
 * body is handed.
 */
interface RegisteredCaseInterface {
    readonly options: TestCaseOptionsInterface;
    readonly caseRun: (nodeTestContext: NodeTest.TestContext | NodeTest.SuiteContext) => CaseRunInterface;
}

/*
 * Every registered case by its full name as node:test spells it, its groups' names and its own joined by ' > ', or
 * 'Ambiguous' for a name two cases share. node:test hands a per-case hook only the case's context, made as the case
 * starts, so a hook finds the case it runs for, and the clock and random the case asked for, by that context's name.
 */
const casesByFullName = new Map<string, RegisteredCaseInterface | 'Ambiguous'>();

// Whether a case asked to run on its manual clock or under its seeded random.
function asksForCapabilities(options: TestCaseOptionsInterface): boolean {
    return options.manualClock === true || options.seededRandom === true;
}

// Runs work under what the case's options ask for: its manual clock as the clock in effect, its seeded random as the
// random in effect, or neither.
function runUnderAskedCapabilities<Result>(
    options: TestCaseOptionsInterface,
    testContext: TestContext,
    work: () => Result,
): Result {
    const onClock =
        options.manualClock === true
            ? function(): Result {
                  return runWithClock(testContext.clock, work);
              }
            : work;
    return options.seededRandom === true ? runWithRandom(testContext.random, onClock) : onClock();
}

// Runs a per-case hook's work under what the case it runs for asked for, found by the case's full name. A hook for a
// case whose name another shares runs under neither, and that case fails, saying why, when it asked for either.
function runUnderCaseCapabilities<Result>(
    nodeTestContext: NodeTest.TestContext | NodeTest.SuiteContext,
    work: () => Result,
): Result {
    const registered = casesByFullName.get(nodeTestContext.fullName);
    if(registered === undefined || registered === 'Ambiguous' || !asksForCapabilities(registered.options)) {
        return work();
    }
    return runUnderAskedCapabilities(registered.options, registered.caseRun(nodeTestContext).testContext, work);
}

// Whether a value is a promise or any other thenable, read without assuming its shape.
function isThenable(value: unknown): boolean {
    if((typeof value !== 'object' && typeof value !== 'function') || value === null) {
        return false;
    }
    return typeof Reflect.get(value, 'then') === 'function';
}

// Native inspection honors a thrown object's custom redaction when it appears in a Node test diagnostic.
function thrownAsError(thrown: unknown): Error {
    return thrown instanceof Error
        ? thrown
        : new Error(`threw a value that isn't an Error: ${NodeUtil.inspect(thrown)}`);
}

/*
 * One test file's share of the seal. A file usually has a process of its own, under `node --test`, but the commit gate
 * imports several files into one process, one after another, and node:test runs a root `after` once, when the root
 * goes idle at the end of the file that registered it. So each file registers its own, the first time it registers
 * anything, and that hook runs the file's own afterAll hooks and then looks for what the file left behind.
 */
interface FileSealInterface {
    // The file, as Process.scriptPath names it while the file loads.
    readonly testFile: string | undefined;
    // Its afterAll hooks outside every test group, run before its seal looks for leaks, so a handle a file closes in its
    // last hook counts as closed.
    readonly afterAllHooks: TestHookType[];
    // Its afterEach hooks outside every test group, in the order registered.
    readonly afterEachHooks: EachHookInterface[];
    // The environment before the file loaded, which the file may also put back as it ends.
    readonly environmentBeforeLoad: ReadonlyMap<string, string | undefined>;
    testsRegistered: number;
}

// Every file's seal in the order the files loaded.
const fileSeals: FileSealInterface[] = [];
// The seals already closed, each closed once whichever hook reaches it first.
const closedFileSeals = new Set<FileSealInterface>();
let currentFileSeal: FileSealInterface | undefined;
// What the process held when the last seal looked, so each leak is charged once, to the first file it shows after.
let sealBaseline = takeTestSealSnapshot(Process.scriptPath());

/*
 * Runs hooks last registered first, as a stack of finally blocks unwinds, so what a hook set up after another is torn
 * down before it: a setup module a file imports registers its teardown first, and the file's own hooks that use what
 * it made run before it. Every hook runs even when one throws, and the first thrown is answered.
 */
async function runHooksInReverse(hooks: readonly TestHookType[]): Promise<unknown> {
    let firstError: unknown;
    for(const hook of hooks.toReversed()) {
        try {
            await hook();
        }
        catch(error) {
            // A hook's bug fails its file or group as any other error does, so the two are kept alike.
            if(
                !recordIfBug(error, function(bug) {
                    firstError ??= bug;
                })
            ) {
                firstError ??= error;
            }
        }
    }
    return firstError;
}

// Runs a file's own afterAll hooks, then answers why it fails, or undefined when it held a test and left nothing behind.
async function closeOneFileSeal(seal: FileSealInterface): Promise<string | undefined> {
    closedFileSeals.add(seal);
    const firstError = await runHooksInReverse(seal.afterAllHooks);
    const leaks = await testSealLeaks(sealBaseline, seal.environmentBeforeLoad, goldenWrites);
    sealBaseline = takeTestSealSnapshot(seal.testFile);
    const name = seal.testFile === undefined ? 'the file' : Path.name(seal.testFile);
    if(firstError !== undefined) {
        return `${name}'s afterAll failed: ${thrownAsError(firstError).message}`;
    }
    if(seal.testsRegistered === 0) {
        return `${name} holds no test, so it judged nothing`;
    }
    if(leaks.length === 0) {
        return undefined;
    }
    if(fileSeals.length === 1) {
        return `${name} leaked: it ${leaks.join('; it ')}`;
    }
    // In a process files share, a seal can look while another file's tests run, so a leak is said as one of theirs;
    // run each alone under `node --test` to find which, as the commit gate runs these files.
    const sharing = fileSeals.map(function(fileSealOfProcess) {
        return fileSealOfProcess.testFile === undefined ? 'a file' : Path.name(fileSealOfProcess.testFile);
    });
    return `one of the test files sharing this process (${sharing.join(', ')}) leaked: it ${leaks.join('; it ')}`;
}

// Failures found by a seal while a later file's seal was still to close, said by the last seal to close.
const carriedFailures: string[] = [];

/*
 * Closes a file's seal. node:test stops running a root's `after` hooks at the first that throws, so a seal that fails
 * while a later file's seal is still open carries its failure forward rather than throw, and the last seal to close
 * says every failure at once. Each file's own hook runs its own afterAll hooks, never another's, since in a process the
 * files share a later file may still be running its tests. A failure sets the process's exit code as well, since
 * node:test leaves it at 0 for a failed root hook outside --test.
 */
async function closeFileSeal(seal: FileSealInterface): Promise<void> {
    if(closedFileSeals.has(seal)) {
        return;
    }
    const failure = await closeOneFileSeal(seal);
    if(failure !== undefined) {
        process.exitCode = 1;
        carriedFailures.push(failure);
    }
    const laterSealOpen = fileSeals.some(function(fileSealOfProcess) {
        return !closedFileSeals.has(fileSealOfProcess);
    });
    if(carriedFailures.length > 0 && !laterSealOpen) {
        throw new Error(carriedFailures.splice(0).join('\n'));
    }
}

// The seal of the file loading now, made and hooked the first time the file registers anything.
function fileSeal(): FileSealInterface {
    const testFile = Process.scriptPath();
    if(currentFileSeal !== undefined && currentFileSeal.testFile === testFile) {
        return currentFileSeal;
    }
    const seal: FileSealInterface = {
        testFile,
        afterAllHooks: [],
        afterEachHooks: [],
        environmentBeforeLoad: sealBaseline.environment,
        testsRegistered: 0,
    };
    fileSeals.push(seal);
    /*
     * The seal judges what a file's tests and hooks leave behind, so it looks from the file's first registration, once
     * its imports and top-level code have run: a module that sets an environment variable as it loads, as sharp's
     * native binding sets `VIPSHOME`, has changed the ground the file starts on, not leaked, and a file that set one as
     * it loaded may put it back as it was before. A later file in a shared process watches its own directory from here
     * too.
     */
    sealBaseline = takeTestSealSnapshot(testFile);
    currentFileSeal = seal;
    NodeTest.after(async function() {
        await closeFileSeal(seal);
    });
    return seal;
}

// node:test runs no hook of a file that registers no test, so the check for one waits until the file has loaded, which
// is before the event loop's next turn for any file that registers its tests as it loads, as every file here does.
setImmediate(function() {
    if(testsRegistered === 0) {
        void NodeTest.test('the file holds no test', function() {
            process.exitCode = 1;
            throw new Error('the file holds no test, so it judged nothing');
        });
    }
});

// Every test file's text, read once, for the check on how a registration names what it registers.
const sourceTexts = new Map<string, readonly string[] | undefined>();

function sourceLines(path: string): readonly string[] | undefined {
    if(!sourceTexts.has(path)) {
        const read = File.readText(path);
        sourceTexts.set(path, read.outcome === 'Success' ? read.text.split('\n') : undefined);
    }
    return sourceTexts.get(path);
}

// A registration's name written as a string literal: quoted text, or a template literal with nothing put into it.
const literalNamePattern = /^\s*(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\$]|\\.|\$(?!\{))*`)\s*,/u;

// Where a call into this module came from: the first frame of the stack outside it, as a file, a line and a column
// counted from 1, or undefined when the stack names no file.
interface CallSiteInterface {
    readonly path: string;
    readonly line: number;
    readonly column: number;
}

function callSite(): CallSiteInterface | undefined {
    const stack = new Error().stack ?? '';
    for(const frame of stack.split('\n').slice(1)) {
        const location = /\(?((?:file:\/\/)?\/[^():]+):(\d+):(\d+)\)?\s*$/u.exec(frame);
        const path = location?.[1]?.replace(/^file:\/\//u, '');
        if(path === undefined || path.endsWith('/source/testing/Test.ts')) {
            continue;
        }
        return { path, line: Number(location?.[2]), column: Number(location?.[3]) };
    }
    return undefined;
}

// The project each test file is in, found once per file.
const projectRoots = new Map<string, string>();

// The project a test file is in: the nearest folder above it holding .git, a directory or a worktree's file, or the
// runner's working directory when there is none or the stack named no file.
function projectRootOf(testFile: string | undefined): string {
    if(testFile === undefined) {
        return Process.workingDirectory();
    }
    const known = projectRoots.get(testFile);
    if(known !== undefined) {
        return known;
    }
    const root =
        Directory.findNearestAncestor(Path.directory(testFile), function(directory) {
            return File.exists(Path.join(directory, '.git'));
        }) ?? Process.workingDirectory();
    projectRoots.set(testFile, root);
    return root;
}

/*
 * A case's file system seal, in report mode: it reads in the project and the case's temporary directories, and writes
 * in its temporary directories and, on an update run, the tests/ folder its golden files are written to. The roots are
 * read at every check, so a temporary directory counts from when the case makes it. A path outside is logged on the case.
 */
function caseFileSystemPolicy(
    name: string,
    testFile: string | undefined,
    testContext: TestContext,
): FileSystemPolicyInterface {
    const projectRoot = projectRootOf(testFile);
    const goldenFolders =
        EnvironmentVariablesNativeAdapter.get(updateGoldenVariable) === '1' && testFile !== undefined
            ? [Path.join(Path.directory(testFile), 'tests')]
            : [];
    return {
        caseName: name,
        mode: 'Report',
        get readRoots(): readonly string[] {
            return [projectRoot, ...testContext.temporaryDirectories()];
        },
        get writeRoots(): readonly string[] {
            return [...testContext.temporaryDirectories(), ...goldenFolders];
        },
        record: function(line) {
            testContext.log(line);
        },
    };
}

// A per-case hook's file system seal, in report mode: a hook has no temporary directories of its own, so it reads in
// the project and writes nowhere. A path outside is said beside the case the hook ran for. node:test types a hook's
// context as a test's or a suite's, and only a test's can say a line, which a per-case hook's always is.
function hookFileSystemPolicy(
    nodeTestContext: NodeTest.TestContext | NodeTest.SuiteContext,
    hookFile: string | undefined,
): FileSystemPolicyInterface {
    return {
        caseName: nodeTestContext.name,
        mode: 'Report',
        readRoots: [projectRootOf(hookFile)],
        writeRoots: [],
        record: function(line) {
            if('diagnostic' in nodeTestContext) {
                nodeTestContext.diagnostic(line);
            }
        },
    };
}

/*
 * Refuses a registration whose name isn't a string literal in its source, read at the call the stack names: the
 * compiler finds every case without running the file only when each name is written out (static discovery). A call
 * whose text can't be read where the stack says is let through, since this check can only refuse what it sees; cohere's
 * rule holds the rest. The stack's column for a call like `Test.case(` stands on the member's own name.
 */
function refuseComputedName(registration: string, member: 'group' | 'case' | 'table' | 'benchmark' | 'simulate'): void {
    const site = callSite();
    const lines = site === undefined ? undefined : sourceLines(site.path);
    const lineIndex = (site?.line ?? 0) - 1;
    const column = (site?.column ?? 0) - 1;
    const line = lines?.[lineIndex];
    if(lines === undefined || line === undefined || !line.startsWith(`${member}(`, column)) {
        return;
    }
    // The arguments from the open parenthesis on, across the lines a call can span.
    const rest = [line.slice(column + member.length + 1), ...lines.slice(lineIndex + 1, lineIndex + 8)].join('\n');
    if(!literalNamePattern.test(rest)) {
        throw new Error(
            `${registration} is named by a value computed as the file runs; write the name out as a string literal, ` +
                'so every case can be found without running the file, and give values that vary to Test.table as rows',
        );
    }
}

// Groups test cases under a name. The body registers its cases and hooks as it runs, so it can't be async: an async
// body would register them after the group had already run. A group that registers no test case fails.
function group(name: string, body: () => void): void;
function group(name: string, options: TestGroupOptionsInterface, body: () => void): void;
function group(name: string, optionsOrBody: TestGroupOptionsInterface | (() => void), maybeBody?: () => void): void {
    refuseComputedName(`Test.group('${name}')`, 'group');
    const options = typeof optionsOrBody === 'function' ? {} : optionsOrBody;
    const body = typeof optionsOrBody === 'function' ? optionsOrBody : maybeBody;
    if(body === undefined) {
        throw new Error(`Test.group('${name}') has options but no body`);
    }
    if(options.skip !== undefined && options.skip.trim() === '') {
        throw new Error(`Test.group('${name}') is skipped with an empty reason; say why it is skipped`);
    }
    const insideTest = runningTest.get();
    if(insideTest !== undefined) {
        throw new Error(
            `Test.group('${name}') was called inside Test.case('${insideTest.name}'); register every test case as the file loads`,
        );
    }
    // node:test attaches a hook to the suite it is registered in, so the file's seal is opened here, at the file's own
    // level, before the body runs: opened from a test case inside the body, it would close when this group ends and run
    // the file's afterAll hooks before a later group's cases.
    if(groupDepth === 0) {
        fileSeal();
    }
    const concurrent = options.concurrent === true || (groupFrames.at(-1)?.concurrent ?? false);
    void NodeTest.describe(name, concurrent ? { concurrency: concurrentCaseLimit } : {}, function() {
        const registeredBefore = testsRegistered;
        const skipBefore = groupSkipReason;
        groupSkipReason = options.skip ?? groupSkipReason;
        groupDepth++;
        groupPath.push(name);
        const frame: GroupFrameInterface = {
            concurrent,
            deferredConcurrentCases: [],
            afterAllHooks: [],
            afterEachHooks: [],
        };
        groupFrames.push(frame);
        // Read as unknown, so an async body that was typed as returning nothing is still caught.
        const run: () => unknown = body;
        let returned: unknown;
        // A body that throws while it registers fails the run through a test case of its own, since node:test counts
        // a group's own failure as no failed test and exits 0 when no case of the group had registered yet.
        let registration: { readonly threw: false } | { readonly threw: true; readonly error: unknown } = {
            threw: false,
        };
        try {
            returned = run();
        }
        catch(error) {
            // A body's bug fails its registration as any other error does, so the two are recorded alike.
            if(
                !recordIfBug(error, function(bug) {
                    registration = { threw: true, error: bug };
                })
            ) {
                registration = { threw: true, error };
            }
        }
        finally {
            groupDepth--;
            groupPath.pop();
            groupFrames.pop();
            groupSkipReason = skipBefore;
        }
        // The group's concurrent cases run after its sequential ones, together, in a group of their own that the
        // reporter leaves out of a case's path.
        if(frame.deferredConcurrentCases.length > 0) {
            void NodeTest.describe(TestConcurrentCasesName, { concurrency: concurrentCaseLimit }, function() {
                for(const register of frame.deferredConcurrentCases) {
                    register();
                }
            });
        }
        if(isThenable(returned)) {
            registration = {
                threw: true,
                error: new Error(
                    `Test.group('${name}') has an async body; a test group registers its cases as it runs, so it can't await`,
                ),
            };
        }
        if(registration.threw) {
            const registrationError = registration.error;
            void NodeTest.test(`${name} failed while registering its cases`, function() {
                throw registrationError;
            });
            return;
        }
        if(testsRegistered === registeredBefore) {
            void NodeTest.test(`${name} holds no test case`, function() {
                throw new Error(`Test.group('${name}') holds no test case, so it judged nothing`);
            });
        }
    });
}

/*
 * Why a test case's name isn't a sentence's predicate, or undefined when it is. The group names the thing and the case
 * says what is true of it, so the two read as one sentence: "parseConfiguration reads the sample configuration". A
 * name that starts with "should" says what is wanted rather than what is true, and one that ends with a period ends
 * the sentence the reporter goes on with.
 *
 * A capital first letter is an ordinary word's capital, and refused, unless the first word shows by its shape that it
 * names something and keeps its case: an acronym or identifier with a second capital (USD, BigInt), a digit, an
 * underscore, a dot or a parenthesis (COHERE_BINARY, JSON.stringify, String()), a possessive (Zach's, Keys'), or a word marked
 * as code with backticks (`Begin`). A name that is one capitalized word, a person's or a type's, reads the same as an
 * ordinary word to a rule, so it is marked with backticks or the sentence is turned to open on something else.
 */
function firstWordKeepsItsCase(name: string): boolean {
    if(name.startsWith('`')) {
        return true;
    }
    const firstWord = /^[^\s,:;]+/u.exec(name)?.[0] ?? '';
    return /^.\S*\p{Lu}/u.test(firstWord) || /[\d_.(]/u.test(firstWord) || /(?:['’]s|s['’])$/u.test(firstWord);
}

function testCaseNameProblem(name: string): string | undefined {
    if(name.trim() === '') {
        return 'is empty; say what is true of the thing the group names';
    }
    const should = /^should(?: not)?\b\s*/iu.exec(name);
    if(should !== null) {
        const rest = name.slice(should[0].length);
        const fix = should[0].toLowerCase().startsWith('should not')
            ? `doesn't ${rest}`
            : `the present tense of '${rest}'`;
        return `starts with "should"; say what is true, in the present tense, as ${fix}`;
    }
    if(name.endsWith('.')) {
        return 'ends with a period; drop it, since the reporter reads the name inside a longer line';
    }
    if(/^\p{Lu}/u.test(name) && !firstWordKeepsItsCase(name)) {
        return (
            'starts with a capital; lowercase an ordinary word, or mark a name that keeps its case as code, ' +
            '`Begin`, or open the sentence on something else'
        );
    }
    return undefined;
}

// Refuses a registration made from inside a running test case: every case is registered as its file loads.
function refuseInsideTest(registration: string): void {
    const insideTest = runningTest.get();
    if(insideTest !== undefined) {
        throw new Error(
            `${registration} was called inside Test.case('${insideTest.name}'); register every test case as the file loads`,
        );
    }
}

// Refuses options a test case or table can't run under, saying which registration holds them.
function refuseCaseOptions(registration: string, options: TestCaseOptionsInterface): void {
    if(options.skip !== undefined && options.skip.trim() === '') {
        throw new Error(`${registration} is skipped with an empty reason; say why it is skipped`);
    }
    const timeout = options.timeoutInMilliseconds;
    if(timeout !== undefined && (!Number.isFinite(timeout) || timeout <= 0)) {
        throw new Error(`${registration} has a timeout that isn't a finite number of milliseconds above 0`);
    }
}

// The failure of an assertion whose throw was caught, said as its own with why it still fails the case, at the place
// the assertion failed.
function caughtAssertionFailure(failure: AssertionError): AssertionError {
    const said = new AssertionError(
        `${failure.message}\nThe assertion's throw was caught by the code around it, and the case fails all the same.`,
    );
    const frames = (failure.stack ?? '').split('\n').filter(function(stackLine) {
        return stackLine.startsWith('    at ');
    });
    said.stack = [`${said.name}: ${said.message}`, ...frames].join('\n');
    return said;
}

/*
 * Puts the environment back as it was when a case began, and answers what the case changed, in words. A change made
 * through setEnvironmentVariable is already undone by now, so whatever is left the case changed some other way. It
 * judges and restores this process's own variables, never stand-ins the case ran under, which could talk the seal out
 * of a change.
 */
function putEnvironmentBack(before: ReadonlyMap<string, string | undefined>): string[] {
    const changes: string[] = [];
    const environment = EnvironmentVariablesNativeAdapter.all();
    for(const name of new Set([...Object.keys(environment), ...before.keys()])) {
        const now = environment[name];
        const began = before.get(name);
        if(now === began) {
            continue;
        }
        if(began === undefined) {
            changes.push(`set the environment variable ${name}`);
        }
        else {
            changes.push(`${now === undefined ? 'removed' : 'changed'} the environment variable ${name}`);
        }
        EnvironmentVariablesNativeAdapter.set(name, began);
    }
    return changes;
}

// An error that says one more line after its message, its stack kept, or the error itself when there is no line.
function withLine(error: Error, line: string | undefined): Error {
    if(line === undefined) {
        return error;
    }
    const said =
        error instanceof AssertionError
            ? new AssertionError(`${error.message}\n${line}`)
            : new Error(`${error.message}\n${line}`, { cause: error });
    const frames = (error.stack ?? '').split('\n').filter(function(stackLine) {
        return stackLine.startsWith('    at ');
    });
    said.stack = [`${said.name}: ${said.message}`, ...frames].join('\n');
    return said;
}

// Registers one test case under node:test, its name and options already held to the rules and counted for its file.
function registerCase(
    name: string,
    path: string,
    // The names of the node:test suites the case is in, outermost first, which with its own make its full name there.
    suiteNames: readonly string[],
    options: TestCaseOptionsInterface,
    concurrent: boolean,
    // The test file that registered the case, whose tests/ folder its test files and golden files are in.
    testFile: string | undefined,
    body: TestCaseBodyType,
): void {
    const timeout = options.timeoutInMilliseconds;
    const skip = options.skip ?? groupSkipReason;
    // Each run of the case, made when the case or one of its per-case hooks first needs it, so the two share its tools.
    const caseRuns = new WeakMap<NodeTest.TestContext | NodeTest.SuiteContext, CaseRunInterface>();
    const registered: RegisteredCaseInterface = {
        options,
        caseRun: function(nodeTestContext) {
            const made = caseRuns.get(nodeTestContext);
            if(made !== undefined) {
                return made;
            }
            const running: RunningTestInterface = { name, failures: [] };
            const testContext = new TestContext(
                hashSeedText(`${String(runSeed)}:${path}`),
                concurrent,
                testFile,
                function(failure) {
                    running.failures.push(failure);
                },
            );
            caseRuns.set(nodeTestContext, { running, testContext });
            return { running, testContext };
        },
    };
    const fullName = [...suiteNames, name].join(' > ');
    casesByFullName.set(fullName, casesByFullName.has(fullName) ? 'Ambiguous' : registered);
    void NodeTest.test(
        name,
        {
            ...(skip !== undefined ? { skip } : {}),
            ...(timeout !== undefined ? { timeout } : {}),
        },
        async function(nodeTestContext) {
            if(asksForCapabilities(options) && casesByFullName.get(nodeTestContext.fullName) !== registered) {
                throw new Error(
                    `Test.case('${name}') runs on its manual clock or seeded random, which its per-case hooks find by ` +
                        `its full name, '${nodeTestContext.fullName}', and another case has that name too; name the two apart`,
                );
            }
            const { running, testContext } = registered.caseRun(nodeTestContext);
            // This process's own variables, as putEnvironmentBack judges them.
            const environmentBefore = new Map(Object.entries(EnvironmentVariablesNativeAdapter.all()));
            let bodyFailed = false;
            let bodyError: unknown;
            try {
                await collectAssertionFailures(
                    function(failure) {
                        running.failures.push(failure);
                    },
                    function() {
                        return runningTest.run(running, function() {
                            return runUnderAskedCapabilities(options, testContext, function() {
                                return runWithFileSystem(
                                    fileSystemScopedAdapter(
                                        currentFileSystem(),
                                        caseFileSystemPolicy(name, testFile, testContext),
                                    ),
                                    function() {
                                        return body(testContext);
                                    },
                                );
                            });
                        });
                    },
                );
            }
            catch(error) {
                // A test's own bug is its failure as any other error is, so the two are recorded alike.
                if(
                    !recordIfBug(error, function(bug) {
                        bodyFailed = true;
                        bodyError = bug;
                    })
                ) {
                    bodyFailed = true;
                    bodyError = error;
                }
            }
            const undoError = await runUnderAskedCapabilities(options, testContext, function() {
                return testContext.undoAll();
            });
            for(const message of testContext.logged()) {
                nodeTestContext.diagnostic(message);
            }
            const environmentChanges = putEnvironmentBack(environmentBefore);
            // What a failure says after its own message: the seed when the case drew from it, and the world the run
            // happened in, read only once a case fails.
            const failureLines = function(): string {
                const seedLine = testContext.drewRandom()
                    ? `random: this case drew from its seeded randomness; rerun with ${randomSeedVariable}=${String(runSeed)} to draw the same`
                    : undefined;
                const worldLine = `world: ${testWorldStamp(enteredEnvironment()?.name ?? 'no', runSeed)}`;
                return seedLine === undefined ? worldLine : `${seedLine}\n${worldLine}`;
            };
            // An assertion that failed fails the case even when something caught its throw: the code under test calling a
            // fake inside its own try, or a catch in the case. Its own failure is said, where it failed.
            const caught = running.failures.find(function(failure) {
                return failure !== bodyError && !failure.judged;
            });
            if(caught !== undefined) {
                throw withLine(caughtAssertionFailure(caught), failureLines());
            }
            // A test that failed keeps its own error, the one worth reading; a failed undoing fails a test that passed.
            if(bodyFailed) {
                throw withLine(thrownAsError(bodyError), failureLines());
            }
            if(undoError !== undefined) {
                throw thrownAsError(undoError);
            }
            if(environmentChanges.length > 0) {
                throw new Error(
                    `the case ${environmentChanges.join('; it ')}, outside testContext.setEnvironmentVariable, which puts ` +
                        'back what it changes; the variables are put back as the case began',
                );
            }
        },
    );
}

function testCase(name: string, body: TestCaseBodyType): void;
function testCase(name: string, options: TestCaseOptionsInterface, body: TestCaseBodyType): void;
function testCase(
    name: string,
    optionsOrBody: TestCaseOptionsInterface | TestCaseBodyType,
    maybeBody?: TestCaseBodyType,
): void {
    refuseInsideTest(`Test.case('${name}')`);
    refuseComputedName(`Test.case('${name}')`, 'case');
    const nameProblem = testCaseNameProblem(name);
    if(nameProblem !== undefined) {
        throw new Error(`Test.case('${name}')'s name ${nameProblem}`);
    }
    const options = typeof optionsOrBody === 'function' ? {} : optionsOrBody;
    const body = typeof optionsOrBody === 'function' ? optionsOrBody : maybeBody;
    if(body === undefined) {
        throw new Error(`Test.case('${name}') has options but no body`);
    }
    refuseCaseOptions(`Test.case('${name}')`, options);
    const frame = groupFrames.at(-1);
    if(options.concurrent === true && frame === undefined) {
        throw new Error(
            `Test.case('${name}') is concurrent outside every test group; a group runs its concurrent cases together, so put it in one`,
        );
    }
    if(options.concurrent === true && frame !== undefined && !frame.concurrent) {
        // Held until the group's body ends, with what registration knows now, so it runs after the sequential cases.
        const path = [...groupPath, name].join(' › ');
        // It runs in the group of its own the group's concurrent cases run in.
        const suiteNames = [...groupPath, TestConcurrentCasesName];
        const skip = options.skip ?? groupSkipReason;
        testsRegistered++;
        fileSeal().testsRegistered++;
        const testFile = callSite()?.path;
        frame.deferredConcurrentCases.push(function() {
            registerCase(
                name,
                path,
                suiteNames,
                { ...options, ...(skip !== undefined ? { skip } : {}) },
                true,
                testFile,
                body,
            );
        });
        return;
    }
    testsRegistered++;
    fileSeal().testsRegistered++;
    registerCase(
        name,
        [...groupPath, name].join(' › '),
        [...groupPath],
        options,
        frame?.concurrent ?? false,
        callSite()?.path,
        body,
    );
}

// A table's row: its name says which row it is, as a noun phrase ("empty object"), and the rest is what the row holds.
export interface TestTableRowInterface {
    readonly name: string;
}

export type TestTableBodyType<Row extends TestTableRowInterface> = (
    testContext: TestContext,
    row: Row,
) => void | Promise<void>;

/*
 * Runs one body over every row of a table, each row a test case of its own named by the row, under a group named by
 * the table, so a failure names its row: "parseConfiguration › reads each documented form › empty object". The table's
 * name is a test case's, a predicate; a row's name is a noun phrase, and only needs to be there and differ from every
 * other row's. A table with no row judges nothing, so it is refused, as an empty group is.
 */
function table<Row extends TestTableRowInterface>(
    name: string,
    rows: readonly Row[],
    body: TestTableBodyType<Row>,
): void;
function table<Row extends TestTableRowInterface>(
    name: string,
    options: TestCaseOptionsInterface,
    rows: readonly Row[],
    body: TestTableBodyType<Row>,
): void;
function table<Row extends TestTableRowInterface>(
    name: string,
    optionsOrRows: TestCaseOptionsInterface | readonly Row[],
    rowsOrBody: readonly Row[] | TestTableBodyType<Row>,
    maybeBody?: TestTableBodyType<Row>,
): void {
    refuseInsideTest(`Test.table('${name}')`);
    refuseComputedName(`Test.table('${name}')`, 'table');
    const nameProblem = testCaseNameProblem(name);
    if(nameProblem !== undefined) {
        throw new Error(`Test.table('${name}')'s name ${nameProblem}`);
    }
    // Options are an object with no length, rows an array, and the body the only function, which tells the two forms apart.
    const options = 'length' in optionsOrRows ? {} : optionsOrRows;
    const rows = 'length' in optionsOrRows ? optionsOrRows : typeof rowsOrBody === 'function' ? undefined : rowsOrBody;
    const body = typeof rowsOrBody === 'function' ? rowsOrBody : maybeBody;
    if(rows === undefined || body === undefined) {
        throw new Error(`Test.table('${name}') needs its rows and a body`);
    }
    refuseCaseOptions(`Test.table('${name}')`, options);
    if(rows.length === 0) {
        throw new Error(`Test.table('${name}') has no row, so it judges nothing`);
    }
    const names = new Set<string>();
    for(const row of rows) {
        if(row.name.trim() === '') {
            throw new Error(`Test.table('${name}') has a row with an empty name; name each row by what it holds`);
        }
        if(names.has(row.name)) {
            throw new Error(`Test.table('${name}') has two rows named '${row.name}'; name each row apart`);
        }
        names.add(row.name);
    }
    const rowOptions: TestCaseOptionsInterface = {
        ...(options.skip !== undefined ? { skip: options.skip } : {}),
        ...(options.timeoutInMilliseconds !== undefined
            ? { timeoutInMilliseconds: options.timeoutInMilliseconds }
            : {}),
        ...(options.seededRandom !== undefined ? { seededRandom: options.seededRandom } : {}),
        ...(options.manualClock !== undefined ? { manualClock: options.manualClock } : {}),
    };
    // A concurrent table runs its rows at once with each other, as a concurrent group runs its cases.
    const testFile = callSite()?.path;
    group(name, options.concurrent === true ? { concurrent: true } : {}, function() {
        for(const row of rows) {
            testsRegistered++;
            fileSeal().testsRegistered++;
            registerCase(
                row.name,
                [...groupPath, row.name].join(' › '),
                [...groupPath],
                rowOptions,
                groupFrames.at(-1)?.concurrent ?? false,
                testFile,
                function(testContext) {
                    return body(testContext, row);
                },
            );
        }
    });
}

// How Test.simulate runs its body: under how many seeds, in what world, and the options a case takes.
export interface TestSimulateOptionsInterface
    extends
        Omit<SimulationOptionsInterface, 'afterCrash' | 'setup'>,
        Pick<TestCaseOptionsInterface, 'skip' | 'timeoutInMilliseconds'> {
    // How many seeds the body runs under, each from 0 up to this, unless NEXUS_SIMULATION_SEED names the one to run.
    readonly seeds: number;
    // The program starting again after a crash, handed the case's context as the body is: run as its next life on what
    // the disk kept, it asserts what should have survived. A crash under a case without one fails the case.
    readonly afterCrash?: TestCaseBodyType;
    // Builds what the body runs on, handed the case's context as the body is: run in each seed's world before the
    // body, with every fault off, so the seed's faults fall on the body.
    readonly setup?: TestCaseBodyType;
}

// Why a simulated run of a body fails its case, or undefined when it doesn't: it threw, stalled, ran out of time or
// steps, or crashed with nothing to start it again and judge what survived.
function simulatedRunFailure(run: SimulationRunType<void>, startsAgain: boolean): Error | undefined {
    switch(run.ending) {
        case 'Settled':
            return undefined;
        case 'Crashed':
            return new Error(
                startsAgain
                    ? `the machine crashed in each of the program's ${String(run.lives)} lives, as many as the simulation allows`
                    : 'the machine crashed, and the case says nothing of what should survive one; give Test.simulate an ' +
                          'afterCrash that starts the program again and asserts what the disk kept',
            );
        case 'Threw':
            return thrownAsError(run.error);
        case 'Stalled':
            return new Error(
                'the body still waits with nothing scheduled that could wake it: a promise that never settles, or a ' +
                    'wait outside the simulation, a raw timer or a call into node: directly',
            );
        case 'DeadlineReached':
            return new Error("the body's next scheduled work falls due past the simulation's deadline");
        case 'StepLimitReached':
            return new Error(
                "the body's clock stepped as many times as the simulation allows, as a timer repeating forever makes it",
            );
        default:
            return Assert.impossible(run);
    }
}

/*
 * Runs an ordinary test body as one case under many seeds, each in the simulated world its seed builds (see
 * testing/Simulation.ts and environment/environments/SimulatedEnvironment.ts), its clock never waiting and
 * its faults the options' rates. The seeds run in order, from 0, and the first that fails the body fails the case,
 * naming the seed and how to run it alone: NEXUS_SIMULATION_SEED=<seed>. An assertion that fails under a seed fails the
 * case under that seed, even when the code around it caught it. Where the machine crashes, afterCrash starts the program
 * again on what survived and judges it, and a case that turns crashes on without one fails at the first. A setup builds
 * what the body runs on in each seed's world first, with every fault off.
 */
function simulate(name: string, options: TestSimulateOptionsInterface, body: TestCaseBodyType): void {
    refuseInsideTest(`Test.simulate('${name}')`);
    refuseComputedName(`Test.simulate('${name}')`, 'simulate');
    const nameProblem = testCaseNameProblem(name);
    if(nameProblem !== undefined) {
        throw new Error(`Test.simulate('${name}')'s name ${nameProblem}`);
    }
    refuseCaseOptions(`Test.simulate('${name}')`, options);
    if(!Number.isSafeInteger(options.seeds) || options.seeds < 1) {
        throw new Error(
            `Test.simulate('${name}') runs under a whole number of seeds of at least 1, not ${String(options.seeds)}`,
        );
    }
    const seeds =
        replayedSimulationSeed === undefined
            ? Array.from({ length: options.seeds }, function(unused, index) {
                  return index;
              })
            : [replayedSimulationSeed];
    testsRegistered++;
    fileSeal().testsRegistered++;
    registerCase(
        name,
        [...groupPath, name].join(' › '),
        [...groupPath],
        {
            ...(options.skip !== undefined ? { skip: options.skip } : {}),
            ...(options.timeoutInMilliseconds !== undefined
                ? { timeoutInMilliseconds: options.timeoutInMilliseconds }
                : {}),
        },
        groupFrames.at(-1)?.concurrent ?? false,
        callSite()?.path,
        async function(testContext) {
            const { afterCrash, setup, ...simulationOptions } = options;
            for(const seed of seeds) {
                // Each seed's failed assertions are its own, so a failure caught by the code still names its seed.
                const seedFailures: AssertionError[] = [];
                const run = await collectAssertionFailures(
                    function(failure) {
                        seedFailures.push(failure);
                    },
                    function() {
                        return Simulation.run(
                            seed,
                            function() {
                                return body(testContext);
                            },
                            {
                                ...simulationOptions,
                                ...(afterCrash === undefined
                                    ? {}
                                    : {
                                          afterCrash: function() {
                                              return afterCrash(testContext);
                                          },
                                      }),
                                ...(setup === undefined
                                    ? {}
                                    : {
                                          setup: function() {
                                              return setup(testContext);
                                          },
                                      }),
                            },
                        );
                    },
                );
                const thrown = run.ending === 'Threw' ? run.error : undefined;
                const caught = seedFailures.find(function(failure) {
                    return failure !== thrown && !failure.judged;
                });
                const failure =
                    caught === undefined
                        ? simulatedRunFailure(run, afterCrash !== undefined)
                        : caughtAssertionFailure(caught);
                if(failure !== undefined) {
                    const life = run.lives === 1 ? '' : ` in the program's life ${String(run.lives)}, after a crash,`;
                    throw withLine(
                        failure,
                        `simulation: failed under seed ${String(seed)},${life} in ${run.environment.timeZone}, trace ` +
                            `${run.traceHash.slice(0, 12)}; run just this seed with ${simulationSeedVariable}=${String(seed)}`,
                    );
                }
            }
        },
    );
}

export type TestBenchmarkBodyType = (benchmark: TestBenchmark) => void | Promise<void>;

// Registers a benchmark as a case of its own: named for what it times, a noun phrase, so only an empty name or a period
// at its end is refused. A body that never stops looping, or stops before its first loop, fails the case.
function benchmark(name: string, body: TestBenchmarkBodyType): void {
    refuseInsideTest(`Test.benchmark('${name}')`);
    refuseComputedName(`Test.benchmark('${name}')`, 'benchmark');
    if(name.trim() === '' || name.endsWith('.')) {
        throw new Error(`Test.benchmark('${name}') is named by what it times, not empty and with no period at its end`);
    }
    const timing = EnvironmentVariablesNativeAdapter.get(benchmarkVariable) === '1';
    testsRegistered++;
    fileSeal().testsRegistered++;
    registerCase(
        name,
        [...groupPath, name].join(' › '),
        [...groupPath],
        {},
        false,
        callSite()?.path,
        async function(testContext) {
            const looping = new TestBenchmark(timing);
            await body(looping);
            const said = looping.said();
            if(said === undefined) {
                throw new Error(
                    `Test.benchmark('${name}') never finished looping; its body loops on while(benchmark.loop())`,
                );
            }
            if(timing) {
                testContext.log(said);
            }
        },
    );
}

// Runs before the first test case of the file, or of the test group it is called in.
function beforeAll(hook: TestHookType): void {
    if(groupSkipReason !== undefined) {
        return;
    }
    // node:test runs a file-level before hook as soon as it is registered, so the file's seal looks first, or what the
    // hook sets would read as ground the file began on.
    if(groupDepth === 0) {
        fileSeal();
    }
    NodeTest.before(async function() {
        await hook();
    });
}

// Runs after the last test case of the file, or of the test group it is called in, last registered first. The file's
// own run before the seal looks for leaks.
function afterAll(hook: TestHookType): void {
    if(groupSkipReason !== undefined) {
        return;
    }
    const frame = groupFrames.at(-1);
    if(groupDepth === 0 || frame === undefined) {
        fileSeal().afterAllHooks.push(hook);
        return;
    }
    // One node:test hook runs the group's own list, since node:test runs a suite's hooks in the order registered.
    if(frame.afterAllHooks.length === 0) {
        NodeTest.after(async function() {
            const firstError = await runHooksInReverse(frame.afterAllHooks);
            if(firstError !== undefined) {
                throw thrownAsError(firstError);
            }
        });
    }
    frame.afterAllHooks.push(hook);
}

// Runs before each test case of the file, or of the test group it is called in, under the file system seal, and on the
// manual clock and under the seeded random the case asked for.
function beforeEach(hook: TestHookType): void {
    if(groupSkipReason !== undefined) {
        return;
    }
    const hookFile = callSite()?.path;
    NodeTest.beforeEach(async function(nodeTestContext) {
        await runUnderCaseCapabilities(nodeTestContext, function() {
            return runWithFileSystem(
                fileSystemScopedAdapter(currentFileSystem(), hookFileSystemPolicy(nodeTestContext, hookFile)),
                hook,
            );
        });
    });
}

// Runs after each test case of the file, or of the test group it is called in, last registered first, each under the
// file system seal, and on the manual clock and under the seeded random the case asked for.
function afterEach(hook: TestHookType): void {
    if(groupSkipReason !== undefined) {
        return;
    }
    const frame = groupFrames.at(-1);
    const hooks = groupDepth === 0 || frame === undefined ? fileSeal().afterEachHooks : frame.afterEachHooks;
    // One node:test hook runs the scope's own list, since node:test runs a suite's hooks in the order registered.
    if(hooks.length === 0) {
        NodeTest.afterEach(async function(nodeTestContext) {
            const firstError = await runHooksInReverse(
                hooks.map(function(each) {
                    return () =>
                        runUnderCaseCapabilities(nodeTestContext, function() {
                            return runWithFileSystem(
                                fileSystemScopedAdapter(
                                    currentFileSystem(),
                                    hookFileSystemPolicy(nodeTestContext, each.file),
                                ),
                                each.hook,
                            );
                        });
                }),
            );
            if(firstError !== undefined) {
                throw thrownAsError(firstError);
            }
        });
    }
    hooks.push({ hook, file: callSite()?.path });
}

// A test file's structure, as one object beside `Assert`: its groups, its cases, and the four hooks.
export interface TestInterface {
    readonly group: {
        (name: string, body: () => void): void;
        (name: string, options: TestGroupOptionsInterface, body: () => void): void;
    };
    readonly case: {
        (name: string, body: TestCaseBodyType): void;
        (name: string, options: TestCaseOptionsInterface, body: TestCaseBodyType): void;
    };
    readonly table: {
        <Row extends TestTableRowInterface>(name: string, rows: readonly Row[], body: TestTableBodyType<Row>): void;
        <Row extends TestTableRowInterface>(
            name: string,
            options: TestCaseOptionsInterface,
            rows: readonly Row[],
            body: TestTableBodyType<Row>,
        ): void;
    };
    // A benchmark: its body loops on while(benchmark.loop()). Test.fuzz is to come, once Adamic generates values of a
    // proven type to fuzz with.
    readonly benchmark: (name: string, body: TestBenchmarkBodyType) => void;
    // An ordinary test body run under many seeds, each in a simulated world of its own.
    readonly simulate: (name: string, options: TestSimulateOptionsInterface, body: TestCaseBodyType) => void;
    readonly beforeAll: (hook: TestHookType) => void;
    readonly afterAll: (hook: TestHookType) => void;
    readonly beforeEach: (hook: TestHookType) => void;
    readonly afterEach: (hook: TestHookType) => void;
}

export const Test: TestInterface = {
    group,
    case: testCase,
    table,
    benchmark,
    simulate,
    beforeAll,
    afterAll,
    beforeEach,
    afterEach,
};
