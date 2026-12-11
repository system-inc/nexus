/*
 * This process, the program running as us: ending it, stopping it when asked, becoming another program, the script and
 * the arguments it was started with, whether a module is the program it was started to run, the runtime running it,
 * whether another process is running, its working directory, and its message channel to the process that started it.
 * Its environment variables are a capability of their own (environment/EnvironmentVariables.ts), since a world with no
 * process, as a Cloudflare Worker is, still has variables. The process is a capability, and Process is how code
 * reaches it: Process.end(exitCode), Process.arguments(), Process.workingDirectory() and the rest ask currentProcess(),
 * the process runWithProcess handed the work, or the entered environment's (see environment/Environment.ts),
 * ProcessNativeAdapter (ProcessNativeAdapter.ts) in Node's, this process as Node runs it, outside every run, so a test
 * can run work that would end the process, or ask after one, against a process of its own making.
 *
 * What is the same in every world lives here: the ending (process/ProcessEnding.ts) stops the children the process
 * holds and flushes its output before it exits, the stop signals (process/ProcessStopSignals.ts) run the stop hooks
 * before it ends, and a refusal (process/ProcessRefusal.ts) ends it through the bug boundary
 * (process/ProcessBugBoundary.ts). Only the raw exit is the adapter's. Those files import Process, so its members call
 * into them only when called, never as this module loads, and either side can load first.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import type { EnvironmentVariablesType } from '@nexus/source/environment/EnvironmentVariables';
import { OutcomeFailureError } from '@nexus/source/errors/Outcome';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import { Log } from '@nexus/source/log/Log';
import type {
    ProgramMessageChannelInterface,
    ProgramProcessMessageChannelInterface,
} from '@nexus/source/system/ProgramTypes';
import { StandardOutput } from '@nexus/source/system/StandardOutput';
import { ProcessBugBoundaryInstallation } from '@nexus/source/system/process/ProcessBugBoundary';
import type { ProcessEndingOptionsInterface } from '@nexus/source/system/process/ProcessEnding';
import { endProcess } from '@nexus/source/system/process/ProcessEnding';
import { ProcessRefusalError } from '@nexus/source/system/process/ProcessRefusal';
import type {
    ProcessStopHookType,
    ProcessStopSignalsInstallationInterface,
} from '@nexus/source/system/process/ProcessStopSignals';
import { onProcessStop, processStopping } from '@nexus/source/system/process/ProcessStopSignals';
import { programMessageChannel } from '@nexus/source/system/program/ProgramMessageChannel';

/*
 * Why this process couldn't become another program, which it stays:
 * - Unavailable: the runtime can't replace a process, as Node before 22.15, Node 23 before 23.5, and Node on Windows
 *   can't.
 * - NotFound, AccessDenied, NotPermitted, ArgumentsTooLong, NotExecutable, TooManyOpen: the system refused, in the
 *   shared kinds (SystemFailure.ts).
 * - Other: every other name the system gave.
 */
export type ProcessReplacementFailureKindType =
    | 'Unavailable'
    | 'NotFound'
    | 'AccessDenied'
    | 'NotPermitted'
    | 'ArgumentsTooLong'
    | 'NotExecutable'
    | 'TooManyOpen'
    | 'Other';

// What replacing this process answers, only ever a failure, since a replacement that succeeds never returns.
export interface ProcessReplacementFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: ProcessReplacementFailureKindType;
    // The system's own name for why (`ENOENT`), or undefined where the runtime can't replace a process at all.
    readonly code: string | undefined;
    readonly message: string;
}

export interface ProcessAdapterInterface {
    /*
     * Ends this process with the exit code at once, nothing stopped or flushed first; it does not return. Code ends the
     * process through Process.end, which does both and then calls this.
     */
    readonly exit: (exitCode: number) => never;
    /*
     * Becomes the program at path, in place: the same process id, the same standard streams and working directory, and
     * nothing of this program left, no exit heard and no stop hook run. The program is handed programArguments as
     * given, its own name not among them, since path is that name, as Program.run hands its arguments; and
     * environmentVariables as its whole environment, every variable with a value, one without left out. Returns only
     * when the replacement fails, saying why, and this process goes on as it was.
     */
    readonly replaceWith: (
        path: string,
        programArguments: readonly string[],
        environmentVariables: EnvironmentVariablesType,
    ) => ProcessReplacementFailureInterface;
    /*
     * What this process was started with after its runtime and its script, in the order given: a fresh list each time
     * it is asked. A world with no process, as a Cloudflare Worker or a page is, has no arguments to answer.
     */
    readonly arguments: () => readonly string[];
    // The path of the script this process was started to run, or undefined when it was started with none, as
    // `node --eval` and a REPL are.
    readonly scriptPath: () => string | undefined;
    // Whether the module at moduleUrl (its `import.meta.url`) is the program this process was started to run.
    readonly isEntryPoint: (moduleUrl: string) => boolean;
    // The absolute path of the runtime running this process, which starts this same runtime again.
    readonly runtimePath: () => string;
    /*
     * Whether a process with this id is running on this machine. Only a positive whole number names one process, so
     * any other answers false without asking. A process that is there but belongs to someone else is running.
     */
    readonly isRunning: (processIdentifier: number) => boolean;
    // The absolute directory this process reads a relative path from, which a program it starts begins in.
    readonly workingDirectory: () => string;
    // Moves this process to directory, which every later relative path is read from.
    readonly changeWorkingDirectory: (directory: string) => void;
    /*
     * The message channel to the process that started this one, when it was started with one (Program.startChild's
     * messageChannel), or undefined. A world whose processes are never started with one leaves it out.
     */
    readonly parentMessageChannel?: () => ProgramProcessMessageChannelInterface | undefined;
}

const processes = defineCapability<ProcessAdapterInterface>('Process', function(environment) {
    return environment.process;
});

// The process this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentProcess(): ProcessAdapterInterface {
    return processes.currentAdapter();
}

/*
 * Ends the process in effect with exitCode at once, nothing stopped or flushed first; it does not return. The raw exit
 * is reached here, in the capability's own module, and only the ending (process/ProcessEnding.ts) calls this, once it
 * has stopped the children and flushed the output. Code ends the process through Process.end.
 */
export function exitProcessInEffect(exitCode: number): never {
    return currentProcess().exit(exitCode);
}

// Runs work, and everything it awaits or schedules, as standIn, answering what work answers. Named apart from the
// global `process`, which standIn stands in for.
export function runWithProcess<Result>(standIn: ProcessAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ process: standIn }, work);
}

// Whether stdout and stderr write to the same file or pipe, by the device and inode their descriptors open.
function standardStreamsShareDestination(): boolean {
    const output = FileDescriptor.status(1);
    const error = FileDescriptor.status(2);
    for(const status of [output, error]) {
        // A closed descriptor can't be read, so the two can't be shown to share a place, and the mirror stays.
        if(status.outcome === 'Failure' && status.code === 'EBADF') {
            return false;
        }
        if(status.outcome === 'Failure') {
            throw new OutcomeFailureError(status);
        }
    }
    return (
        output.outcome === 'Success' &&
        error.outcome === 'Success' &&
        output.identity.device === error.identity.device &&
        output.identity.inode === error.identity.inode
    );
}

/**
 * Prints the message to stderr in full, then ends the process with exitCode, 1 unless given: a refusal, never for a
 * recoverable condition. It does not return. It throws a refusal (process/ProcessRefusal.ts), so no code after it runs,
 * and the boundary the refusal reaches ends the process through Process.end, which stops the children it holds and
 * flushes what was written: a command line's own, or the bug boundary, which it holds the process to first, so a
 * script that refuses outside a command line ends the same way. A catch around code that may refuse hands the refusal
 * on (rethrowIfRefusal). In the test environment the refusal is thrown to the test.
 *
 * stderr alone is not enough. People pipe constantly (`| tail`, `| head`, `| grep`), a pipe carries
 * only stdout, and a hard failure then presents as clean green silence, the most reassuring answer a
 * tool can give to a broken command. That cost a real reporter ten minutes hunting the source for a
 * bug in their own arguments. So when stdout is not a terminal, mirror a one-line summary there too.
 * Where stderr already reaches the same place, a terminal or one file or pipe both streams are joined
 * to (`2>&1`, an agent's shell), the mirror would print the line twice, so it is left out.
 */
function exitProcessWithError(message: string, exitCode = 1): never {
    Log.error(message);
    if(!StandardOutput.isTerminal() && !standardStreamsShareDestination()) {
        StandardOutput.writeValues(message.split('\n')[0]);
    }
    ProcessBugBoundaryInstallation.installOnce();
    throw new ProcessRefusalError(message, exitCode);
}

/**
 * What the process in effect was started with after its runtime and its script, where code read
 * `process.argv.slice(2)`, so a test or a simulation can hand in a process started with arguments of its own.
 *
 * @example
 * const read = readCommandArguments(Process.arguments(), declaration);
 */
function processArguments(): readonly string[] {
    return currentProcess().arguments();
}

/**
 * The path of the script the process in effect was started to run, where code read `process.argv[1]`, or undefined
 * when it was started with none. Code that names its own program asks it, as a test file's seal names the file loading
 * and a secret's reader names the script that read it, so a test or a simulation can hand in a script of its own.
 *
 * @example
 * const program = Path.name(Process.scriptPath() ?? 'node');
 */
function processScriptPath(): string | undefined {
    return currentProcess().scriptPath();
}

/**
 * Whether the module at `moduleUrl` (its `import.meta.url`) is the program this process was started to
 * run, rather than a module something else imported. A script runs its work only behind this check, so
 * importing it, to test it or to read what it declares, never posts, writes or reads a secret.
 */
function isProcessEntryPoint(moduleUrl: string): boolean {
    return currentProcess().isEntryPoint(moduleUrl);
}

/**
 * Turns the process in effect into the program at path, where code called `process.execve`: the same process id and
 * standard streams, running programArguments, which leave out the program's own name, with environmentVariables, whose
 * unset values are left out. Never returns when it succeeds; a failure, the runtime unable to replace a process or the
 * system refusing, is answered, and the process goes on. Nothing of this program runs after it, so whatever has to be
 * written or closed is done first.
 *
 * @example
 * const replacement = Process.replaceWith('/bin/bash', ['-c', script], EnvironmentVariables.all());
 * Process.exitWithError(`couldn't hand off to bash: ${replacement.message}`);
 */
function replaceProcessWith(
    path: string,
    programArguments: readonly string[],
    environmentVariables: EnvironmentVariablesType,
): ProcessReplacementFailureInterface {
    return currentProcess().replaceWith(path, programArguments, environmentVariables);
}

/**
 * The absolute path of the runtime running the process in effect, where code read `process.execPath`, so code that
 * starts this same runtime again, a test running a script in a child, asks the process rather than Node.
 *
 * @example
 * Program.run(Process.runtimePath(), ['--import', 'tsx', script]);
 */
function processRuntimePath(): string {
    return currentProcess().runtimePath();
}

/**
 * Whether a process with this id is running on this machine, asked by sending it signal 0, which delivers nothing and
 * only checks that the process is there to receive one. Only a positive whole number names one process; any other
 * answers false without asking (see ProcessNativeAdapter.ts).
 */
function isProcessRunning(processIdentifier: number): boolean {
    return currentProcess().isRunning(processIdentifier);
}

/**
 * The absolute directory the process in effect reads a relative path from, where code read `process.cwd()`, so a test
 * or a simulation can hand in a process that stands somewhere else.
 *
 * @example
 * Path.absolute(argument, Process.workingDirectory());
 */
function processWorkingDirectory(): string {
    return currentProcess().workingDirectory();
}

// Moves the process in effect to directory, where code called `process.chdir`. A program's entry does this once as it
// starts, before anything reads a relative path.
function changeProcessWorkingDirectory(directory: string): void {
    currentProcess().changeWorkingDirectory(directory);
}

// The channel each world's channel is built into, once, so every ask of the parent shares one line of values.
const parentMessageChannels = new WeakMap<ProgramProcessMessageChannelInterface, ProgramMessageChannelInterface>();

/**
 * The message channel to the process that started the process in effect, where code called `process.send` and heard
 * `process.on('message')`, or undefined when it was started without one.
 *
 * @example
 * const parent = Process.parentMessageChannel();
 * if(parent === undefined) Process.exitWithError('this runs only as a child started with a message channel');
 * await parent.send('Ready');
 */
function processParentMessageChannel(): ProgramMessageChannelInterface | undefined {
    const world = currentProcess().parentMessageChannel?.();
    if(world === undefined) return undefined;
    let channel = parentMessageChannels.get(world);
    if(channel === undefined) {
        channel = programMessageChannel(world);
        parentMessageChannels.set(world, channel);
    }
    return channel;
}

/*
 * The process as callers reach it: the process in effect's own members but its raw exit, and the functions above and
 * the ending and stopping built on them. Process is declared with this type because TypeScript narrows after a call
 * that never returns, as Process.exitWithError, only through a name whose type is declared.
 */
export interface ProcessInterface extends Omit<ProcessAdapterInterface, 'exit' | 'parentMessageChannel'> {
    readonly exitWithError: typeof exitProcessWithError;
    readonly parentMessageChannel: () => ProgramMessageChannelInterface | undefined;
    /*
     * Ends the process: stops the children it holds, flushes standard output and standard error, then exits through
     * the process in effect with exitCode. Settles only when options hand an exit of their own that returns.
     */
    readonly end: (exitCode: number, options?: ProcessEndingOptionsInterface) => Promise<void>;
    /*
     * Registers hook to run when the process is asked to stop, by `SIGINT` or `SIGTERM`, before it ends, and answers a
     * function that takes it back. The first registration installs the stop signals, through installation, this
     * process's own unless a test hands its own.
     */
    readonly onStop: (hook: ProcessStopHookType, installation?: ProcessStopSignalsInstallationInterface) => () => void;
    // The stop under way, settling once its hooks have run and it has ended the process, or undefined while none is.
    readonly stopping: () => Promise<void> | undefined;
}

/**
 * The Process capability: Process.end(exitCode), Process.arguments(), Process.workingDirectory(),
 * Process.replaceWith(path, arguments, variables) and the rest, each asking the process in effect.
 *
 * @example
 * const directory = Process.workingDirectory();
 */
export const Process: ProcessInterface = {
    end: function(exitCode, options) {
        return endProcess(exitCode, options);
    },
    onStop: function(hook, installation) {
        return onProcessStop(hook, installation);
    },
    stopping: function() {
        return processStopping();
    },
    replaceWith: replaceProcessWith,
    arguments: processArguments,
    scriptPath: processScriptPath,
    isEntryPoint: isProcessEntryPoint,
    runtimePath: processRuntimePath,
    isRunning: isProcessRunning,
    workingDirectory: processWorkingDirectory,
    changeWorkingDirectory: changeProcessWorkingDirectory,
    parentMessageChannel: processParentMessageChannel,
    exitWithError: exitProcessWithError,
};
