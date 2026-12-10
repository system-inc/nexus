// Node's side of a started child: its streams as Node's stdio names them, its start and exit heard, and its signals.

// Dependencies - Node
import type * as NodeChildProcess from 'node:child_process';
import * as NodeNet from 'node:net';
import * as NodeOperatingSystem from 'node:os';
import type * as NodeStream from 'node:stream';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import { NativeFile } from '@nexus/source/file-system/native/NativeFile';
import { NativeFileDescriptor } from '@nexus/source/file-system/native/NativeFileDescriptor';
import type {
    ProgramProcessErrorInterface,
    ProgramProcessOutputType,
    ProgramProcessStartFailureKindType,
} from '@nexus/source/system/ProgramTypes';
import { failureKindFromSystemNameAmong } from '@nexus/source/system/SystemFailure';

// What Node's stdio option is for one standard stream: a pipe, this process's own, nothing, or a descriptor.
export type NodeStdioType = 'pipe' | 'inherit' | 'ignore' | number;

// What Node's stdio option is for an output stream as Program asks for it.
export function outputStdio(output: ProgramProcessOutputType): NodeStdioType {
    switch(output) {
        case 'Pipe':
            return 'pipe';
        case 'Inherit':
            return 'inherit';
        case 'Ignore':
            return 'ignore';
        default:
            return output.descriptor;
    }
}

// The shared kinds a start's code may say (SystemFailure.ts); any other reads as Other.
const startFailureKinds = [
    'NotFound',
    'NotDirectory',
    'AccessDenied',
    'NotPermitted',
    'ArgumentsTooLong',
    'NotExecutable',
    'TooManyOpen',
] as const satisfies readonly ProgramProcessStartFailureKindType[];

// The system's name for why a child couldn't start, or for an error met after, with the kind it says.
export function processError(code: string): ProgramProcessErrorInterface {
    return { failure: failureKindFromSystemNameAmong(code, startFailureKinds), code };
}

// The most input runBlocking hands spawnSync to write through its pipe, one socket buffer; more goes as a file
// (withInputFile).
export const PipedInputBoundBytes = 64 * 1024;

// How many input files this process has named, so each it makes has a name of its own.
let inputFileCount = 0;

// Writes all of the bytes to the descriptor, asking again for the rest when a write takes only part of them.
function writeWhole(descriptor: number, bytes: Uint8Array): FileSystemResultType {
    let writtenBytes = 0;
    while(writtenBytes < bytes.byteLength) {
        const written = NativeFileDescriptor.write(descriptor, bytes.subarray(writtenBytes));
        if(written.outcome === 'Failure') {
            return written;
        }
        writtenBytes += written.writtenBytes;
    }
    return { outcome: 'Success' };
}

// Closes a descriptor withInputFile opened to read. Nothing was written through it, so its close has nothing to report,
// and one that fails is this code's defect.
function closeReading(descriptor: number): void {
    Assert.succeeded(NativeFileDescriptor.close(descriptor), 'a descriptor opened only to read closes');
}

/*
 * Writes the input to a new file in the system's temporary directory, opens it to read, removes its name, and hands the
 * descriptor to start, which spawns the program with it as standard input; the descriptor is closed once start returns
 * or throws. The program reads the bytes to their end from its own copy, and nothing is left on disk once both close.
 * Made through the machine's own file system, never the one in effect, since a program needs a real descriptor even
 * when a test runs in memory. Answers why the file couldn't be written, and start is then not called.
 */
export function withInputFile<Started>(
    input: Uint8Array,
    start: (descriptor: number) => Started,
): FileSystemResultType<{ readonly started: Started }> {
    let path: string;
    let created: FileSystemResultType<{ readonly descriptor: number }>;
    // A name another process left behind is passed over for the next.
    do {
        inputFileCount += 1;
        path = Path.join(
            NodeOperatingSystem.tmpdir(),
            `program-input-${String(process.pid)}-${String(inputFileCount)}`,
        );
        created = NativeFileDescriptor.open(path, { access: 'CreateExclusive', permissions: 0o600 });
    } while(created.outcome === 'Failure' && created.failure === 'AlreadyExists');
    if(created.outcome === 'Failure') {
        return created;
    }
    const written = writeWhole(created.descriptor, input);
    const opened = written.outcome === 'Success' ? NativeFileDescriptor.open(path, { access: 'Read' }) : written;
    // The name goes as soon as the file is open to read, or once writing it failed, so neither leaves it behind. Closing
    // what was written reports a write the system deferred and then failed.
    const removed = NativeFile.remove(path);
    const closed = NativeFileDescriptor.close(created.descriptor);
    if(opened.outcome === 'Failure') {
        return opened;
    }
    const unready = removed.outcome === 'Failure' ? removed : closed.outcome === 'Failure' ? closed : undefined;
    if(unready !== undefined) {
        closeReading(opened.descriptor);
        return unready;
    }
    try {
        return { outcome: 'Success', started: start(opened.descriptor) };
    }
    finally {
        closeReading(opened.descriptor);
    }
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
    | ({ readonly outcome: 'Failure' } & ProgramProcessErrorInterface)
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
            resolve({ outcome: 'Failure', ...processError(error.code) });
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
 * The one place Program sends a signal on a machine: to the process the child's own spawn started, by the handle that
 * spawn returned, and only while it runs. A child with no process id never started, and Node's kill on one signals
 * process 0, which is this process's whole group, so it is sent nothing.
 */
export function signalChild(child: NodeChildProcess.ChildProcess, signal: NodeJS.Signals): void {
    if(isRunning(child)) {
        child.kill(signal);
    }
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
export function streamClosed(stream: NodeStream.Readable): Promise<void> {
    return new Promise(function(resolve) {
        stream.once('close', function() {
            resolve();
        });
    });
}

// The pieces of a pipe's bytes as the plain bytes each holds, as Node's Buffers would compare unequal to them.
async function* plainPieces(source: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array, void, undefined> {
    for await(const piece of source) {
        yield capturedBytes(piece);
    }
}

/*
 * What a child writes to a stream, piece by piece, read as the reader asks, so a reader that falls behind leaves the
 * child's output waiting in its pipe. A reader that leaves before the end lets the rest go, so the child never waits on
 * a pipe nobody reads.
 */
export async function* streamPieces(stream: NodeStream.Readable): AsyncGenerator<Uint8Array, void, undefined> {
    try {
        yield* plainPieces(stream.iterator({ destroyOnReturn: false }));
    }
    finally {
        stream.resume();
    }
}
