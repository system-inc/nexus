/*
 * This process: ending it, whether a module is the program it was started to run, whether another process is running,
 * its environment variables and its working directory. The process is a capability: exitProcessWithError,
 * isProcessEntryPoint, isProcessRunning, processWorkingDirectory and changeProcessWorkingDirectory are doors, each asking currentProcess(), the Process runWithProcess handed the work, or the entered
 * environment's (see environment/Environment.ts), NativeProcess (NativeProcess.ts) in Node's, this process as Node
 * runs it, outside every run, so a test can run work that would
 * end the process, or ask after one, against a process of its own making.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { OutcomeFailureError } from '@nexus/source/errors/Outcome';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import { StandardOutput } from '@nexus/source/system/standard-streams/StandardOutput';

export interface ProcessInterface {
    // Ends this process with the exit code; it does not return.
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

const processes = defineCapability<ProcessInterface>('Process', function(environment) {
    return environment.process;
});

// The process this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentProcess(): ProcessInterface {
    return processes.current();
}

// Runs work, and everything it awaits or schedules, as standIn, answering what work answers. Named apart from the
// global `process`, which standIn stands in for.
export function runWithProcess<Result>(standIn: ProcessInterface, work: () => Result): Result {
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
export function exitProcessWithError(message: string): never {
    console.error(message);
    if(!StandardOutput.isTerminal() && !standardStreamsShareDestination()) {
        console.log(message.split('\n')[0]);
    }
    return currentProcess().exit(1);
}

/**
 * Whether the module at `moduleUrl` (its `import.meta.url`) is the program this process was started to
 * run, rather than a module something else imported. A script runs its work only behind this check, so
 * importing it, to test it or to read what it declares, never posts, writes or reads a secret.
 */
export function isProcessEntryPoint(moduleUrl: string): boolean {
    return currentProcess().isEntryPoint(moduleUrl);
}

/**
 * Whether a process with this id is running on this machine, asked by sending it signal 0, which delivers nothing and
 * only checks that the process is there to receive one. Only a positive whole number names one process; any other
 * answers false without asking (see NativeProcess.ts).
 */
export function isProcessRunning(processIdentifier: number): boolean {
    return currentProcess().isRunning(processIdentifier);
}

/**
 * The absolute directory the process in effect reads a relative path from, where code read `process.cwd()`, so a test
 * or a simulation can hand in a process that stands somewhere else.
 *
 * @example
 * Path.absolute(argument, processWorkingDirectory());
 */
export function processWorkingDirectory(): string {
    return currentProcess().workingDirectory();
}

// Moves the process in effect to directory, where code called `process.chdir`. A program's entry does this once as it
// starts, before anything reads a relative path.
export function changeProcessWorkingDirectory(directory: string): void {
    currentProcess().changeWorkingDirectory(directory);
}
