/*
 * The machine's own programs, through node:child_process: the Program every call in Program.ts builds on outside every
 * run of runWithProgram. This, with the Node pieces it starts children through (NativeProgramSpawn.ts), is the only
 * code that starts a program, and it does only what a machine must: start a process and hand back its handle, or run
 * one while this thread waits. Node's own defects are kept here, behind those two: spawnSync's stall on a large input,
 * the signal a child with no process id would send to this whole group, and the codes spawnSync answers a timeout,
 * an outsized output and a start that never happened with.
 *
 * runBlocking's deadline is spawnSync's own, timed by Node while this thread is blocked, so it stays the platform's.
 */

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import type * as NodeStream from 'node:stream';

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type { ProgramAdapterInterface } from '@nexus/source/system/Program';
import type {
    ProgramProcessBlockingResultType,
    ProgramProcessBlockingSpecificationInterface,
    ProgramProcessInputStreamInterface,
    ProgramProcessInputType,
    ProgramProcessInterface,
    ProgramProcessOutputStreamInterface,
    ProgramProcessStartSpecificationInterface,
} from '@nexus/source/system/ProgramTypes';
import {
    capturedBytes,
    childExited,
    childStarted,
    isRunning,
    type NodeStdioType,
    outputStdio,
    PipedInputBoundBytes,
    processError,
    releaseChild,
    signalChild,
    streamClosed,
    streamPieces,
    withInputFile,
} from '@nexus/source/system/program/NativeProgramSpawn';

// The child behind each handle this adapter gave, so a later start can read a process's output through its own pipe.
const childOfProcess = new WeakMap<ProgramProcessInterface, NodeChildProcess.ChildProcess>();

/*
 * The standard output a process started to read another's comes from: the earlier child's own pipe, handed to the new
 * one. A process this adapter didn't start, or one whose output isn't a pipe, is the caller's defect.
 */
function outputOfProcess(source: ProgramProcessInterface): NodeStream.Readable {
    const child = childOfProcess.get(source);
    if(child === undefined) {
        throw new TypeError('a process can read the output only of a process the same Program started');
    }
    if(child.stdout === null) {
        throw new TypeError("a process can read the output only of a process started with standardOutput: 'Pipe'");
    }
    return child.stdout;
}

// What Node's stdio option is for a started process's input.
function inputStdio(input: ProgramProcessInputType): NodeStdioType | NodeStream.Readable {
    switch(input) {
        case 'Pipe':
            return 'pipe';
        case 'Inherit':
            return 'inherit';
        case 'Ignore':
            return 'ignore';
        default:
            return 'descriptor' in input ? input.descriptor : outputOfProcess(input.outputOf);
    }
}

// The input of a started child, written through its pipe.
function inputStream(standardInput: NodeStream.Writable): ProgramProcessInputStreamInterface {
    // A child that exits without reading all of its input ends a write with a broken pipe, which that write answers.
    standardInput.on('error', function() {
        // Heard so that it does not crash this process; the write it failed answers Closed.
    });
    return {
        write: function(bytes) {
            return new Promise(function(resolve) {
                standardInput.write(bytes, function(error) {
                    resolve(error === null || error === undefined ? 'Written' : 'Closed');
                });
            });
        },
        end: function(bytes) {
            if(bytes === undefined) standardInput.end();
            else standardInput.end(bytes);
        },
        destroy: function() {
            standardInput.destroy();
        },
        isDestroyed: function() {
            return standardInput.destroyed;
        },
    };
}

// An output stream of a started child, its close heard from the start so it is never missed.
function outputStream(stream: NodeStream.Readable): ProgramProcessOutputStreamInterface {
    return {
        pieces: function() {
            return streamPieces(stream);
        },
        closed: streamClosed(stream),
        stopReading: function() {
            stream.destroy();
        },
    };
}

// The handle to a child spawn returned, its start and exit heard at once, before anything else can.
function processHandle(child: NodeChildProcess.ChildProcess): ProgramProcessInterface {
    const handle: ProgramProcessInterface = {
        processIdentifier: child.pid,
        started: childStarted(child),
        exited: childExited(child),
        isRunning: function() {
            return isRunning(child);
        },
        signal: function(signal) {
            signalChild(child, signal);
        },
        input: child.stdin === null ? undefined : inputStream(child.stdin),
        standardOutput: child.stdout === null ? undefined : outputStream(child.stdout),
        standardError: child.stderr === null ? undefined : outputStream(child.stderr),
        release: function() {
            releaseChild(child);
        },
    };
    childOfProcess.set(handle, child);
    return handle;
}

// Starts the process and answers its handle as spawn returns.
function startProcess(specification: ProgramProcessStartSpecificationInterface): ProgramProcessInterface {
    const upstream =
        typeof specification.input === 'object' && 'outputOf' in specification.input
            ? outputOfProcess(specification.input.outputOf)
            : undefined;
    const child = NodeChildProcess.spawn(specification.command, [...specification.commandArguments], {
        // `NodeJS.ProcessEnv` may be widened by any package in the consuming project, so the plain dictionary is
        // narrowed only here, where it crosses into Node's typings.
        env: specification.environment as NodeJS.ProcessEnv,
        cwd: specification.directory,
        stdio: [
            inputStdio(specification.input),
            outputStdio(specification.standardOutput),
            outputStdio(specification.standardError),
        ],
        detached: specification.startNewSession,
    });
    /*
     * The child now holds its own copy of the pipe from the process before it, so this process's copy is let go. Were
     * it kept, a process whose reader ended would wait on a full pipe forever, rather than meet `SIGPIPE` as it does
     * under a shell.
     */
    upstream?.destroy();
    return processHandle(child);
}

// Runs the process to its end, blocking, with each piped stream held as bytes.
function runBlocking(specification: ProgramProcessBlockingSpecificationInterface): ProgramProcessBlockingResultType {
    // Spawns with standard input as Node's stdio names it, and the bytes spawnSync writes to it when it is a pipe.
    const spawnWithInput = function(standardInputStdio: NodeStdioType, pipedInput: Uint8Array | undefined) {
        return NodeChildProcess.spawnSync(specification.command, [...specification.commandArguments], {
            // Narrowed only here, where it crosses into Node's typings, as for startProcess.
            env: specification.environment as NodeJS.ProcessEnv,
            cwd: specification.directory,
            stdio: [
                standardInputStdio,
                outputStdio(specification.standardOutput),
                outputStdio(specification.standardError),
            ],
            ...(pipedInput === undefined ? {} : { input: pipedInput }),
            ...(specification.timeoutInMilliseconds === undefined
                ? {}
                : { timeout: specification.timeoutInMilliseconds }),
            killSignal: specification.stopSignal,
            maxBuffer: specification.maximumOutputBytes,
        });
    };
    /*
     * Node's spawnSync on macOS sometimes never ends an input larger than one socket buffer: the program waits in read
     * for the end and spawnSync waits for the program, forever, about 1 run in 3,000. Measured: 5 of 16,000 stalled at
     * 70 KB and 3 of 32,000 at 70 KB and 2 MiB, none of 16,000 at 64 KiB and below, none of 16,000 through a file. So
     * input past PipedInputBoundBytes goes to the program as a file, and a smaller one, or none, through the pipe.
     */
    let result: ReturnType<typeof spawnWithInput>;
    if(
        typeof specification.input === 'object' &&
        'bytes' in specification.input &&
        specification.input.bytes.byteLength > PipedInputBoundBytes
    ) {
        const handed = withInputFile(specification.input.bytes, function(descriptor) {
            return spawnWithInput(descriptor, undefined);
        });
        if(handed.outcome === 'Failure') {
            return handed;
        }
        result = handed.started;
    }
    else if(typeof specification.input === 'object') {
        result =
            'bytes' in specification.input
                ? spawnWithInput('pipe', specification.input.bytes)
                : spawnWithInput(specification.input.descriptor, undefined);
    }
    else {
        result = spawnWithInput(specification.input === 'Inherit' ? 'inherit' : 'ignore', undefined);
    }
    // spawnSync answers a failure to start, a timeout and an outsized output as its error, by code, and throws only
    // for arguments it can't take at all, which are the caller's defect.
    const errorCode =
        result.error !== undefined && isErrorNumberException(result.error) ? result.error.code : undefined;
    const timedOut = errorCode === 'ETIMEDOUT';
    const outputTooLarge = errorCode === 'ENOBUFS';
    const ending = {
        exitCode: result.status,
        signal: result.signal,
        timedOut,
        outputTooLarge,
        standardOutput: capturedBytes(result.stdout),
        standardError: capturedBytes(result.stderr),
    };
    // A timeout and an outsized output are spawnSync's own stops of a program that ran.
    if(errorCode === undefined || timedOut || outputTooLarge) {
        return { outcome: 'Success', ending: { ...ending, error: undefined, processIdentifier: result.pid } };
    }
    // spawnSync gives a program it never started the process id 0, which no program is.
    return {
        outcome: 'Success',
        ending: {
            ...ending,
            error: processError(errorCode),
            processIdentifier: result.pid === 0 ? undefined : result.pid,
        },
    };
}

export const ProgramNativeAdapter: ProgramAdapterInterface = {
    startProcess,
    runBlocking,
};
