// Start a child with a handle to its input, output and lifetime, or leave it running in its own session.

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import type * as NodeStream from 'node:stream';

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { recordIfBug } from '@nexus/source/errors/Bug';
import { readLines } from '@nexus/source/streams/StreamLines';
import { waitForChildProcessOutputToClose } from '@nexus/source/system/ChildProcessOutput';
import {
    HeldOutputBoundMilliseconds,
    type ProgramBackgroundOptionsInterface,
    type ProgramBackgroundResultType,
    type ProgramChildInterface,
    type ProgramChildStreamInterface,
    type ProgramOutputSinkInterface,
    type ProgramResultType,
    type ProgramStartOptionsInterface,
    type ProgramStartResultType,
    type ProgramWriteFailureInterface,
} from '@nexus/source/system/ProgramTypes';
import {
    capturedBytes,
    childExited,
    childStarted,
    childStopper,
    inputBytes,
    inputStdio,
    isRunning,
    outputDestination,
    programEnvironment,
    releaseChild,
    spawnWithOutputs,
    streamsClosed,
} from '@nexus/source/system/program/NativeProgramSpawn';
import {
    fileFailure,
    programResult,
    refuseInvalidOptions,
    startFailure,
} from '@nexus/source/system/program/ProgramResult';
import { Clock } from '@nexus/source/time/Clock';

// The most bytes of a started child's standard error kept for its end.
const keptErrorBytes = 64 * 1024;

// The end of what a child wrote, at most keptErrorBytes, from the start of a line where one begins within it.
function keptEnd(bytes: Uint8Array): Uint8Array {
    if(bytes.byteLength <= keptErrorBytes) {
        return bytes;
    }
    const end = bytes.subarray(bytes.byteLength - keptErrorBytes);
    const newline = end.indexOf(0x0a);
    return newline < 0 || newline === end.byteLength - 1 ? end : end.subarray(newline + 1);
}

// The answer for a write to a child whose input is closed.
function inputClosed(command: string): ProgramWriteFailureInterface {
    return { outcome: 'Failure', failure: 'InputClosed', message: `cannot write to ${command}: its input is closed` };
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
async function* streamPieces(stream: NodeStream.Readable): AsyncGenerator<Uint8Array, void, undefined> {
    try {
        yield* plainPieces(stream.iterator({ destroyOnReturn: false }));
    }
    finally {
        stream.resume();
    }
}

/*
 * A started child's output stream as its caller reads it, by one reader. The stream is null when the child wasn't
 * started with it as `Stream`, and every read of it then throws.
 */
function childStream(
    command: string,
    name: 'standardOutput' | 'standardError',
    stream: NodeStream.Readable | null,
): ProgramChildStreamInterface {
    let taken = false;
    // The stream for its one reader. A stream not started as `Stream`, or one already taken, is the caller's defect.
    const take = function(): NodeStream.Readable {
        if(stream === null) {
            throw new TypeError(`${command} was started without ${name}: 'Stream', so it has nothing to read`);
        }
        if(taken) {
            throw new TypeError(`${command}'s ${name} is already being read, and one reader takes all of it`);
        }
        taken = true;
        return stream;
    };
    return {
        lines: function(options = {}) {
            return readLines(streamPieces(take()), options);
        },
        bytes: function() {
            return streamPieces(take());
        },
    };
}

// A sink takes its data callback immediately so stdout and stderr can share the same observer.
function watchOutputSink(
    stream: NodeStream.Readable | null,
    destination: ProgramStartOptionsInterface['standardError'],
    deliver: (action: () => void) => void,
): void {
    if(stream === null || typeof destination !== 'object' || !('write' in destination)) return;
    const sink: ProgramOutputSinkInterface = destination;
    stream.on('data', function(bytes: Uint8Array) {
        deliver(function() {
            sink.write(bytes);
        });
    });
    stream.once('close', function() {
        deliver(function() {
            sink.closed?.();
        });
    });
}

// The handle to a child that has started, its streams read and its end watched from here on.
function startedChild(
    command: string,
    child: NodeChildProcess.ChildProcess,
    processIdentifier: number,
    options: ProgramStartOptionsInterface,
): ProgramChildInterface {
    let exited = false;
    let inputEnded = false;
    let timedOut = false;
    let stopped = false;
    const exit = childExited(child).then(function(ending) {
        exited = true;
        // A child that exited never reads its input again, so the pipe to it is let go.
        child.stdin?.destroy();
        return ending;
    });
    const holdsProcess = options.holdsProcess !== false;
    const stop = childStopper(child, options.stopping, exit, holdsProcess, options.endsWithProgram ?? holdsProcess);
    // A child that has exited is stopped by nothing, so its end stays its own. Its deadline is timed on the clock in
    // effect, and holds this process open only as the child does.
    const timer =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : Clock.schedule(
                  function() {
                      if(isRunning(child)) {
                          timedOut = true;
                          stop();
                      }
                  },
                  options.timeoutInMilliseconds,
                  { holdsProcess },
              );
    if(!holdsProcess) {
        releaseChild(child);
    }

    // A child that exits without reading all of its input ends a write with a broken pipe, which that write answers.
    child.stdin?.on('error', function() {
        // Heard so that it does not crash this process; the write it failed answers InputClosed.
    });

    const suppliedInput = options.input === 'Written' ? undefined : inputBytes(options.input);
    if(suppliedInput !== undefined) child.stdin?.end(suppliedInput);

    const stopByCaller = function(): void {
        if(isRunning(child)) {
            stopped = true;
            stop();
        }
    };
    options.stop?.addEventListener('abort', stopByCaller, { once: true });
    if(options.stop?.aborted) stopByCaller();

    function stopReadingOutput(): void {
        child.stdout?.destroy();
        child.stderr?.destroy();
    }
    const completion = Promise.withResolvers<void>();
    let outputFailed = false;
    function failOutput(error: unknown): void {
        outputFailed = true;
        completion.reject(error);
        stopByCaller();
        stopReadingOutput();
    }
    function deliver(action: () => void): void {
        if(outputFailed) return;
        try {
            action();
        }
        catch(error) {
            if(!recordIfBug(error, failOutput)) failOutput(error);
        }
    }
    watchOutputSink(child.stdout, options.standardOutput, deliver);
    watchOutputSink(child.stderr, options.standardError, deliver);
    const readingClosed =
        child.stdout === null && child.stderr === null ? exit : streamsClosed([child.stdout, child.stderr]);
    void readingClosed.then(function() {
        completion.resolve();
    });
    const outputClosed = completion.promise;
    // A handle can wait for exit before asking about output. Remember an early sink failure until then.
    void outputClosed.catch(function() {
        // Its original promise still rejects for the handle's reader.
    });

    // Standard error is kept here only when captured; a stream the caller reads is theirs, and isn't waited on.
    const capturedError =
        options.standardError === undefined || options.standardError === 'Capture' ? child.stderr : null;
    let keptError: Uint8Array = new Uint8Array();
    capturedError?.on('data', function(bytes: Uint8Array) {
        keptError = keptEnd(concatenateBytes([keptError, bytes]));
    });
    const errorEnded = streamsClosed([capturedError]);

    const standardOutputStream = childStream(
        command,
        'standardOutput',
        options.standardOutput === undefined || options.standardOutput === 'Stream' ? child.stdout : null,
    );

    const ended = (async function(): Promise<ProgramResultType> {
        const ending = await exit;
        timer?.cancel();
        options.stop?.removeEventListener('abort', stopByCaller);
        if(capturedError !== null) {
            await waitForChildProcessOutputToClose(
                errorEnded,
                function() {
                    capturedError.destroy();
                },
                HeldOutputBoundMilliseconds,
            );
        }
        return programResult(
            command,
            {
                code: undefined,
                processIdentifier,
                exitCode: ending.exitCode,
                signal: ending.signal,
                timedOut,
                outputTooLarge: false,
                stopped,
            },
            { ...options, maximumOutputBytes: undefined },
            { standardOutput: '', standardError: bytesToUtf8(keptError) },
        );
    })();

    return {
        processIdentifier,
        exited: exit,
        outputClosed,
        stopReadingOutput,
        write: async function(content) {
            if(options.input !== 'Written' || child.stdin === null) {
                throw new TypeError(`${command} was started without input: 'Written', so nothing can be written to it`);
            }
            if(inputEnded) {
                throw new TypeError(`${command}'s input was ended, so nothing more can be written to it`);
            }
            if(exited || child.stdin.destroyed) {
                return inputClosed(command);
            }
            const standardInput = child.stdin;
            return new Promise(function(resolve) {
                standardInput.write(typeof content === 'string' ? utf8ToBytes(content) : content, function(error) {
                    resolve(error === null || error === undefined ? { outcome: 'Success' } : inputClosed(command));
                });
            });
        },
        endInput: function() {
            if(child.stdin === null) {
                throw new TypeError(`${command} was started without input: 'Written', so it has no input to end`);
            }
            inputEnded = true;
            child.stdin.end();
        },
        standardOutput: standardOutputStream,
        standardError: childStream(command, 'standardError', options.standardError === 'Stream' ? child.stderr : null),
        stop: function(signal) {
            if(isRunning(child)) {
                stopped = true;
                stop(signal);
            }
        },
        ended,
    };
}

// Starts the program and answers once it is running, with a handle to it, or why it couldn't start.
export async function startChild(
    command: string,
    commandArguments: readonly string[],
    options: ProgramStartOptionsInterface = {},
): Promise<ProgramStartResultType> {
    refuseInvalidOptions({ ...options, maximumOutputBytes: undefined });
    const spawned = spawnWithOutputs(
        outputDestination(options.standardOutput),
        outputDestination(options.standardError),
        function(standardOutputStdio, standardErrorStdio) {
            return NodeChildProcess.spawn(command, [...commandArguments], {
                // Narrowed only here, where it crosses into Node's typings, as for run.
                env: programEnvironment(options) as NodeJS.ProcessEnv,
                cwd: options.directory,
                stdio: [
                    options.input === 'Written' ? 'pipe' : inputStdio(options.input),
                    standardOutputStdio,
                    standardErrorStdio,
                ],
                detached: options.startNewSession === true,
            });
        },
    );
    if(spawned.outcome === 'Failure') {
        return fileFailure(command, spawned);
    }
    const started = await childStarted(spawned.started);
    if(started.outcome === 'Failure') {
        return startFailure(command, started.code, options.directory);
    }
    return {
        outcome: 'Success',
        child: startedChild(command, spawned.started, started.processIdentifier, options),
    };
}

// Starts the program in the background, to outlive this process, and answers its process id once it is running.
export async function startInBackground(
    command: string,
    commandArguments: readonly string[],
    options: ProgramBackgroundOptionsInterface = {},
): Promise<ProgramBackgroundResultType> {
    const spawned = spawnWithOutputs(
        outputDestination(options.standardOutput ?? 'Ignore'),
        outputDestination(options.standardError ?? 'Ignore'),
        function(standardOutputStdio, standardErrorStdio) {
            return NodeChildProcess.spawn(command, [...commandArguments], {
                // Narrowed only here, where it crosses into Node's typings, as for run.
                env: programEnvironment(options) as NodeJS.ProcessEnv,
                cwd: options.directory,
                stdio: ['ignore', standardOutputStdio, standardErrorStdio],
                // Its own session, so it belongs to no group of this process's, and nothing sent to one reaches it.
                detached: true,
            });
        },
    );
    if(spawned.outcome === 'Failure') {
        return fileFailure(command, spawned);
    }
    const started = await childStarted(spawned.started);
    if(started.outcome === 'Failure') {
        return startFailure(command, started.code, options.directory);
    }
    // Let go, so this process ends when its own work does, whether the program has ended or not.
    spawned.started.unref();
    return { outcome: 'Success', processIdentifier: started.processIdentifier };
}
