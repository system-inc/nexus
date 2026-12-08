// Open the requested standard streams and observe the lifetime of the child a spawn actually started.

// Dependencies - Node
import type * as NodeChildProcess from 'node:child_process';
import * as NodeNet from 'node:net';
import type * as NodeStream from 'node:stream';

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import type {
    ProgramEnvironmentOptionsInterface,
    ProgramFileOutputInterface,
    ProgramInputType,
    ProgramOutputSinkInterface,
    ProgramOutputType,
    ProgramStoppingInterface,
} from '@nexus/source/system/ProgramTypes';

/*
 * How long runAsynchronously, a started child's end and a pipeline wait, once a program has exited, for output a program it
 * started still holds open. Past it the answer is given with what was written by then, rather than waiting on a program
 * this call didn't start.
 */
export const HeldOutputBoundMilliseconds = 2_000;

// The variables the program runs with: `environment`, or this process's own, with `environmentChanges` made over it.
export function programEnvironment(options: ProgramEnvironmentOptionsInterface): DictionaryType<string | undefined> {
    if(options.environmentChanges === undefined) {
        return options.environment ?? process.env;
    }
    const variables = new Map(Object.entries(options.environment ?? process.env));
    for(const [name, value] of Object.entries(options.environmentChanges)) {
        if(value === undefined) variables.delete(name);
        else variables.set(name, value);
    }
    return Object.fromEntries(variables);
}

// Where one output stream goes as Program spawns it: a pipe to this process, this process's own, nowhere, or a file.
type OutputDestinationType = 'pipe' | 'inherit' | 'ignore' | ProgramFileOutputInterface;

// What Node's stdio option is for one output stream: a pipe, this process's own, nothing, or a file's descriptor.
type OutputStdioType = 'pipe' | 'inherit' | 'ignore' | number;

// Where an output stream goes. Capture and Stream are each read through a pipe, as is a stream told nothing.
export function outputDestination(
    output: ProgramOutputType | ProgramOutputSinkInterface | 'Stream' | undefined,
): OutputDestinationType {
    switch(output) {
        case 'Inherit':
            return 'inherit';
        case 'Ignore':
            return 'ignore';
        case 'Capture':
        case 'Stream':
        case undefined:
            return 'pipe';
        default:
            return 'write' in output ? 'pipe' : output;
    }
}

/*
 * Whether both output streams go to one file, each path read from this process's working directory as its opening
 * reads it. One file given once to append and once to empty can't be both, which is the caller's defect.
 */
function isSameFile(standardOutput: OutputDestinationType, standardError: OutputDestinationType): boolean {
    if(typeof standardOutput !== 'object' || typeof standardError !== 'object') {
        return false;
    }
    if(Path.absolute(standardOutput.file, process.cwd()) !== Path.absolute(standardError.file, process.cwd())) {
        return false;
    }
    if((standardOutput.append === true) !== (standardError.append === true)) {
        throw new TypeError(
            `${standardOutput.file} is given to standardOutput and standardError once to append and once to empty, and can't be both`,
        );
    }
    return true;
}

/*
 * Opens the file an output stream goes to through FileDescriptor.openForChild, which hands its descriptor to spawn and closes
 * this process's copy once spawn returns, the child spawned holding its own. A stream that goes elsewhere opens
 * nothing.
 */
function withOutputFile<Spawned>(
    destination: OutputDestinationType,
    spawn: (stdio: OutputStdioType) => FileSystemResultType<{ readonly started: Spawned }>,
): FileSystemResultType<{ readonly started: Spawned }> {
    if(typeof destination !== 'object') {
        return spawn(destination);
    }
    const opened = FileDescriptor.openForChild(destination.file, spawn, { append: destination.append === true });
    return opened.outcome === 'Success' ? opened.started : opened;
}

/*
 * Spawns with both output streams where they go, each file among them opened first and closed here once spawn
 * returns, or answers why a file couldn't be opened, spawning nothing. Both streams given one file share one opening.
 */
export function spawnWithOutputs<Spawned>(
    standardOutput: OutputDestinationType,
    standardError: OutputDestinationType,
    spawn: (standardOutputStdio: OutputStdioType, standardErrorStdio: OutputStdioType) => Spawned,
): FileSystemResultType<{ readonly started: Spawned }> {
    const shared = isSameFile(standardOutput, standardError);
    return withOutputFile(standardOutput, function(standardOutputStdio) {
        if(shared) {
            return { outcome: 'Success', started: spawn(standardOutputStdio, standardOutputStdio) };
        }
        return withOutputFile(standardError, function(standardErrorStdio) {
            return { outcome: 'Success', started: spawn(standardOutputStdio, standardErrorStdio) };
        });
    });
}

// What Node's stdio option is for the program's input.
export function inputStdio(input: ProgramInputType | undefined): 'pipe' | 'inherit' | 'ignore' {
    if(input === 'Inherit') {
        return 'inherit';
    }
    return input === undefined ? 'ignore' : 'pipe';
}

// The bytes written to the program's input, or undefined when nothing is written to it.
export function inputBytes(input: ProgramInputType | undefined): Uint8Array | undefined {
    if(input === undefined || input === 'Inherit') {
        return undefined;
    }
    return 'text' in input ? utf8ToBytes(input.text) : input.bytes;
}

/*
 * Bytes Node handed over, a stream spawnSync captured or a piece of a pipe, as the plain bytes they are, empty for a
 * stream that wasn't captured. Node hands a Buffer, which compares unequal to the same bytes held as a Uint8Array, so
 * it is viewed as one, without a copy.
 */
export function capturedBytes(bytes: Uint8Array | null | undefined): Uint8Array {
    if(bytes === null || bytes === undefined) {
        return new Uint8Array();
    }
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/*
 * Answers once a spawned child has started, or with the system's code for why it couldn't. Node says both as events,
 * a moment after spawn returns, so this listens before anything else can. Every error after the start is heard and
 * let go: Node raises one only for a signal it couldn't send, and an error with no listener would end this process.
 */
export function childStarted(
    child: NodeChildProcess.ChildProcess,
): Promise<
    | { readonly outcome: 'Success'; readonly processIdentifier: number }
    | { readonly outcome: 'Failure'; readonly code: string }
> {
    return new Promise(function(resolve, reject) {
        let started = false;
        child.once('spawn', function() {
            started = true;
            // Node gives the id before it says the child started, so a start without one is Node's defect.
            if(child.pid === undefined) {
                reject(new TypeError('the child started without a process id'));
                return;
            }
            resolve({ outcome: 'Success', processIdentifier: child.pid });
        });
        child.on('error', function(error) {
            if(started) {
                return;
            }
            // Only a failure to start comes before the start, and it always carries the system's code.
            if(!isErrorNumberException(error) || typeof error.code !== 'string') {
                reject(error);
                return;
            }
            resolve({ outcome: 'Failure', code: error.code });
        });
    });
}

// Settles with how a child exited, the code it exited with or the signal that ended it.
export function childExited(
    child: NodeChildProcess.ChildProcess,
): Promise<{ readonly exitCode: number | null; readonly signal: NodeJS.Signals | null }> {
    return new Promise(function(resolve) {
        child.once('exit', function(exitCode, signal) {
            resolve({ exitCode, signal });
        });
    });
}

/*
 * Whether the child is a process that is running: one its spawn started, with the process id that spawn returned, and
 * that hasn't exited. Node sets the code or the signal it exited with before it says so.
 */
export function isRunning(child: NodeChildProcess.ChildProcess): boolean {
    return child.pid !== undefined && child.exitCode === null && child.signalCode === null;
}

/*
 * The one place Program sends a signal: to the process the child's own spawn started, by the handle that spawn
 * returned, and only while it runs. A child with no process id never started, and Node's kill on one signals process
 * 0, which is this process's whole group, so it is sent nothing.
 */
function signalChild(child: NodeChildProcess.ChildProcess, signal: NodeJS.Signals): void {
    if(isRunning(child)) {
        child.kill(signal);
    }
}

/*
 * Stops a running child as stopping says: the signal given, or stopping's, or `SIGTERM`, then `SIGKILL` once
 * insistAfterMilliseconds have passed with it still running. The wait to insist ends when the child exits, so it holds
 * nothing open after, and holds this process open while it waits only when holdsProcess is true.
 */
export function childStopper(
    child: NodeChildProcess.ChildProcess,
    stopping: ProgramStoppingInterface | undefined,
    exit: Promise<unknown>,
    holdsProcess: boolean,
): (signal?: NodeJS.Signals) => void {
    let insisting: ReturnType<typeof setTimeout> | undefined;
    void exit.then(function() {
        clearTimeout(insisting);
    });
    return function(signal = stopping?.signal ?? 'SIGTERM') {
        if(!isRunning(child)) {
            return;
        }
        signalChild(child, signal);
        if(stopping?.insistAfterMilliseconds !== undefined && insisting === undefined) {
            insisting = setTimeout(function() {
                signalChild(child, 'SIGKILL');
            }, stopping.insistAfterMilliseconds);
            if(!holdsProcess) {
                insisting.unref();
            }
        }
    };
}

/*
 * Lets a started child, and every pipe to it, stop holding this process open, so this process ends when its own work
 * does. Each pipe is a socket this process reads or writes; one that is let go still carries what the child writes
 * while this process runs.
 */
export function releaseChild(child: NodeChildProcess.ChildProcess): void {
    child.unref();
    for(const stream of [child.stdin, child.stdout, child.stderr]) {
        if(stream instanceof NodeNet.Socket) {
            stream.unref();
        }
    }
}

// Settles once the stream has closed, after its last bytes, whether it ended or reading it stopped.
function streamClosed(stream: NodeStream.Readable): Promise<void> {
    return new Promise(function(resolve) {
        stream.once('close', function() {
            resolve();
        });
    });
}

// Settles once every stream given has closed. A null stream was never piped to this process, so there is no wait on it.
export async function streamsClosed(streams: readonly (NodeStream.Readable | null)[]): Promise<void> {
    await Promise.all(
        streams.flatMap(function(stream) {
            return stream === null ? [] : [streamClosed(stream)];
        }),
    );
}
