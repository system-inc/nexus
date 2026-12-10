/*
 * This process, the program running as us: ending it, stopping it when asked, whether a module is the program it was
 * started to run, whether another process is running, its environment variables and its working directory. The
 * process is a capability, and Process is how code reaches it: Process.end(exitCode), Process.workingDirectory(),
 * Process.environmentVariable(name), Process.isRunning(id) and the rest ask currentProcess(), the process
 * runWithProcess handed the work, or the entered environment's (see environment/Environment.ts), ProcessNativeAdapter
 * (ProcessNativeAdapter.ts) in Node's, this process as Node runs it, outside every run, so a test can run work that
 * would end the process, or ask after one, against a process of its own making.
 *
 * What is the same in every world lives here: the ending (process/ProcessEnding.ts) stops the children the process
 * holds and flushes its output before it exits, and the stop signals (process/ProcessStopSignals.ts) run the stop hooks
 * before it ends. Only the raw exit is the adapter's. Those two files import Process, so its members call into them
 * only when called, never as this module loads, and either side can load first.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { OutcomeFailureError } from '@nexus/source/errors/Outcome';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import { Log } from '@nexus/source/log/Log';
import type { ProcessEndingOptionsInterface } from '@nexus/source/system/process/ProcessEnding';
import { endProcess } from '@nexus/source/system/process/ProcessEnding';
import type {
    ProcessStopHookType,
    ProcessStopSignalsInstallationInterface,
} from '@nexus/source/system/process/ProcessStopSignals';
import { onProcessStop, processStopping } from '@nexus/source/system/process/ProcessStopSignals';
import { StandardOutput } from '@nexus/source/system/standard-streams/StandardOutput';

export interface ProcessAdapterInterface {
    /*
     * Ends this process with the exit code at once, nothing stopped or flushed first; it does not return. Code ends the
     * process through Process.end, which does both and then calls this.
     */
    readonly exit: (exitCode: number) => never;
    // Whether the module at moduleUrl (its `import.meta.url`) is the program this process was started to run.
    readonly isEntryPoint: (moduleUrl: string) => boolean;
    /*
     * Whether a process with this id is running on this machine. Only a positive whole number names one process, so
     * any other answers false without asking. A process that is there but belongs to someone else is running.
     */
    readonly isRunning: (processIdentifier: number) => boolean;
    // The variables this process runs with, which a program it starts inherits.
    readonly environmentVariables: () => Readonly<DictionaryType<string | undefined>>;
    // Sets one of this process's environment variables, or removes it when value is undefined.
    readonly setEnvironmentVariable: (name: string, value: string | undefined) => void;
    // The absolute directory this process reads a relative path from, which a program it starts begins in.
    readonly workingDirectory: () => string;
    // Moves this process to directory, which every later relative path is read from.
    readonly changeWorkingDirectory: (directory: string) => void;
}

const processes = defineCapability<ProcessAdapterInterface>('Process', function(environment) {
    return environment.process;
});

// The process this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentProcess(): ProcessAdapterInterface {
    return processes.currentAdapter();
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
 * Prints the message to stderr in full, then exits with status 1. Never call this for a recoverable
 * condition; it does not return.
 *
 * stderr alone is not enough. People pipe constantly (`| tail`, `| head`, `| grep`), a pipe carries
 * only stdout, and a hard failure then presents as clean green silence, the most reassuring answer a
 * tool can give to a broken command. That cost a real reporter ten minutes hunting the source for a
 * bug in their own arguments. So when stdout is not a terminal, mirror a one-line summary there too.
 * Where stderr already reaches the same place, a terminal or one file or pipe both streams are joined
 * to (`2>&1`, an agent's shell), the mirror would print the line twice, so it is left out.
 */
function exitProcessWithError(message: string): never {
    Log.error(message);
    if(!StandardOutput.isTerminal() && !standardStreamsShareDestination()) {
        StandardOutput.writeValues(message.split('\n')[0]);
    }
    return currentProcess().exit(1);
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
 * Whether a process with this id is running on this machine, asked by sending it signal 0, which delivers nothing and
 * only checks that the process is there to receive one. Only a positive whole number names one process; any other
 * answers false without asking (see ProcessNativeAdapter.ts).
 */
function isProcessRunning(processIdentifier: number): boolean {
    return currentProcess().isRunning(processIdentifier);
}

/**
 * One environment variable of the process in effect, or undefined when it isn't set, where code read `process.env.NAME`.
 * It reads the variable as it is now, so a value this program set a moment ago is seen. A program that needs a variable
 * to start declares it once at its entry instead (environment/EnvironmentVariables.ts).
 *
 * @example
 * const home = Process.environmentVariable('HOME');
 */
function processEnvironmentVariable(name: string): string | undefined {
    return currentProcess().environmentVariables()[name];
}

// Every environment variable of the process in effect, as it is now, where code read `process.env` whole: to hand a
// program it starts, or to look through. Read-only; copy it to change it.
function processEnvironmentVariables(): Readonly<DictionaryType<string | undefined>> {
    return currentProcess().environmentVariables();
}

// Sets one environment variable of the process in effect, or removes it when value is undefined, where code assigned
// or deleted `process.env.NAME`. A test case sets one through its context instead, which puts it back when the case ends.
function setProcessEnvironmentVariable(name: string, value: string | undefined): void {
    currentProcess().setEnvironmentVariable(name, value);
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

/*
 * The process as callers reach it: the process in effect's own members but its raw exit, and the functions above and
 * the ending and stopping built on them. Process is declared with this type because TypeScript narrows after a call
 * that never returns, as Process.exitWithError, only through a name whose type is declared.
 */
export interface ProcessInterface extends Omit<ProcessAdapterInterface, 'exit'> {
    readonly environmentVariable: typeof processEnvironmentVariable;
    readonly exitWithError: typeof exitProcessWithError;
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
 * The Process capability: Process.end(exitCode), Process.workingDirectory(), Process.environmentVariable('HOME'),
 * Process.isRunning(id) and the rest, each asking the process in effect.
 *
 * @example
 * const home = Process.environmentVariable('HOME');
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
    isEntryPoint: isProcessEntryPoint,
    isRunning: isProcessRunning,
    environmentVariables: processEnvironmentVariables,
    environmentVariable: processEnvironmentVariable,
    setEnvironmentVariable: setProcessEnvironmentVariable,
    workingDirectory: processWorkingDirectory,
    changeWorkingDirectory: changeProcessWorkingDirectory,
    exitWithError: exitProcessWithError,
};
