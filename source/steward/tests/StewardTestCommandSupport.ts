// What the steward's command tests share: a run through an Environment built by hand, its report read back and said in
// a word or two an object, a step and a project built in a line, a fake tool runner, and waits that fail a test rather
// than hang the suite.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import type { StewardCommandContext } from '@nexus/source/steward/commands/StewardCommandContext';
import type { MachineReaderInterface } from '@nexus/source/steward/commands/StewardCommandMachine';
import type {
    ProjectInterface,
    StepInterface,
    StepVerdictType,
} from '@nexus/source/steward/commands/StewardCommandProject';
import { stewardCommandRun } from '@nexus/source/steward/commands/StewardCommandRun';
import type { ToolRunnerInterface } from '@nexus/source/steward/commands/StewardCommandTools';
import type { PhaseType } from '@nexus/source/steward/report/StewardReportObjects';
import type { ReadObjectInterface } from '@nexus/source/steward/report/StewardReportReader';
import { readFile, readLog } from '@nexus/source/steward/report/StewardReportReader';
import type { ReadReportType } from '@nexus/source/steward/tests/StewardTestReportExamples';
import { MemorySynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/MemorySynchronousByteWriter';
import type { ClockAdapterInterface, ClockTimerInterface } from '@nexus/source/time/Clock';
import { ClockManualAdapter } from '@nexus/source/time/clock/ClockManualAdapter';
import { ClockNativeAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';

// How long a test waits on something the skeleton should end on its own, so a skeleton that never ends it fails the
// test rather than hanging the suite.
export const GuardMilliseconds = 5000;

// How one test runs a command: its arguments, the project's root, the variables a runner hands it, whether standard
// output is a terminal, the fakes that run its outside tools and read its machine, none when absent, the directory the
// run makes its scratch in, none when absent, and the clock the run reads and its deadline waits on. A test that times a step or passes a deadline hands its own clock and moves it;
// absent, the run reads a clock that never moves, so every step takes 0 seconds and no deadline passes.
export interface SetupInterface {
    readonly arguments: readonly string[];
    readonly directory: string;
    readonly variables?: ReadonlyMap<string, string>;
    // The arguments node was started with, none when absent.
    readonly executionArguments?: readonly string[];
    readonly terminal?: boolean;
    readonly tools?: ToolRunnerInterface;
    readonly machine?: MachineReaderInterface;
    readonly temporaryDirectory?: string;
    readonly clock?: ClockAdapterInterface;
}

// What one run left: its exit code, both streams as text, and its root.
export interface RanInterface {
    readonly exit: number;
    readonly standardOutput: string;
    readonly standardError: string;
    readonly directory: string;
}

// Runs a project through run with an Environment built by hand, never the real process's.
export async function runCommand(project: ProjectInterface, given: SetupInterface): Promise<RanInterface> {
    const standardOutput = new MemorySynchronousByteWriter();
    const standardError = new MemorySynchronousByteWriter();
    const exit = await stewardCommandRun(project, given.arguments, {
        standardOutput,
        standardError,
        variables: given.variables ?? new Map(),
        ...(given.executionArguments !== undefined ? { executionArguments: given.executionArguments } : {}),
        workingDirectory: given.directory,
        standardOutputIsTerminal: given.terminal ?? false,
        clock: given.clock ?? new ClockManualAdapter(),
        ...(given.tools !== undefined ? { tools: given.tools } : {}),
        ...(given.machine !== undefined ? { machine: given.machine } : {}),
        ...(given.temporaryDirectory !== undefined ? { temporaryDirectory: given.temporaryDirectory } : {}),
    });
    return {
        exit,
        standardOutput: standardOutput.text(),
        standardError: standardError.text(),
        directory: given.directory,
    };
}

// Reads the report framed on a run's standard output, throwing unless it reads whole.
export function readRunLog(ran: RanInterface): ReadReportType {
    const result = readLog(utf8ToBytes(ran.standardOutput), { exit: ran.exit });
    if(result.answer !== 'Read') {
        throw new Error(
            `the report on standard output refused for ${result.refusal.reason}\nstandard output:\n${ran.standardOutput}`,
        );
    }
    return result;
}

// Reads the report a run wrote to a file, throwing unless it reads whole.
export function readRunFile(path: string, exit: number): ReadReportType {
    const result = readFile(requireSuccessOutcome(File.readBytes(path)).bytes, { exit });
    if(result.answer !== 'Read') {
        throw new Error(`the report in ${path} refused for ${result.refusal.reason}`);
    }
    return result;
}

// Says each object in a word or two, so a test compares a whole report at a glance.
export function describeObjects(objects: readonly ReadObjectInterface[]): string[] {
    return objects.map(function(read): string {
        switch(read.object.type) {
            case 'Begin':
                return `Begin ${read.object.command}`;
            case 'StepStarted':
                return `Started ${read.object.name}`;
            case 'StepEnded':
                return `Ended ${read.object.name} ${read.object.outcome}`;
            case 'UnitEnded':
                return `Unit ${read.object.step} ${read.object.name}`;
            case 'Count':
                return `Count ${read.object.name} ${String(read.object.value)}`;
            case 'Finding':
                return `Finding ${read.object.step} ${read.object.file} ${read.object.rule}`;
            case 'Failure':
                return `Failure ${read.object.step}: ${read.object.message}`;
            case 'Metric':
                return `Metric ${read.object.name}`;
            case 'Event':
                return `Event ${read.object.name}`;
            case 'Artifact':
                return `Artifact ${read.object.step} ${read.object.name}`;
            case 'Baseline':
                return `Baseline ${read.object.value}`;
            case 'Landing':
                return `Landing ${read.object.tree}`;
            case 'End':
                return `End ${read.object.outcome}`;
            case 'Declaration':
            case 'Machine':
                break;
        }
        // The objects no test reads closely are said by their type alone.
        return read.object.type;
    });
}

// The report a run framed on its standard output, an object a line.
export function reportOf(ran: RanInterface): string[] {
    return describeObjects(readRunLog(ran).objects);
}

// A step built in a line: it hands its name to note when given one, so a test can keep a journal of the steps that ran, then
// does what it is given, passing when given nothing.
export function stepOf(
    name: string,
    phase: PhaseType,
    does?: (context: StewardCommandContext) => Promise<StepVerdictType | undefined>,
    note?: (name: string) => void,
): StepInterface {
    return {
        name,
        phase,
        run: async function(context: StewardCommandContext): Promise<StepVerdictType | undefined> {
            note?.(name);
            if(does === undefined) {
                return undefined;
            }
            return does(context);
        },
    };
}

// A ToolRunner that finds every program it is asked for under /fake/bin, except those named missing, and runs each
// with run, which a test makes with testContext.fake so it reads each command handed to a tool from the fake's calls.
export function fakeToolRunner(run: ToolRunnerInterface['run'], missing: readonly string[] = []): ToolRunnerInterface {
    return {
        find: function(name: string): string | undefined {
            return missing.includes(name) ? undefined : `/fake/bin/${name}`;
        },
        run,
    };
}

// A project named example that holds one command, verify, with the steps given.
export function verifyProject(...steps: StepInterface[]): ProjectInterface {
    return { name: 'example', verify: { steps } };
}

// Waits for promise, rejecting once GuardMilliseconds pass first, saying what never came.
export async function within<Value>(promise: Promise<Value>, saying: string): Promise<Value> {
    let timer: ClockTimerInterface | undefined;
    const guard = new Promise<never>(function(_, reject) {
        // Real time on purpose: the guard ends a hung test even when the run under it waits on a manual clock.
        timer = ClockNativeAdapter.schedule(function() {
            reject(new Error(`${saying} within ${String(GuardMilliseconds)}ms`));
        }, GuardMilliseconds);
    });
    try {
        return await Promise.race([promise, guard]);
    }
    finally {
        timer?.cancel();
    }
}

// Settles once signal is aborted, or rejects once GuardMilliseconds pass, so a fake that waits on its signal fails
// its test rather than hanging the suite when nothing aborts it.
export function untilAborted(signal: AbortSignal): Promise<void> {
    return new Promise<void>(function(resolve, reject) {
        if(signal.aborted) {
            resolve();
            return;
        }
        // Real time on purpose: the guard ends a hung test even when the run under it waits on a manual clock.
        const timer = ClockNativeAdapter.schedule(function() {
            reject(new Error('the signal was never aborted'));
        }, GuardMilliseconds);
        signal.addEventListener(
            'abort',
            function() {
                timer.cancel();
                resolve();
            },
            { once: true },
        );
    });
}

export function bytesOf(text: string): Uint8Array {
    return utf8ToBytes(text);
}
