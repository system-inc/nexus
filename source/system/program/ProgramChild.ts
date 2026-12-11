/*
 * Start a child with a handle to its input, output and lifetime, or leave it running in its own session, over the
 * adapter in effect's startProcess. A started child's deadline and the wait before its stop insists are timed on the
 * clock in effect, read when it starts.
 */

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { recordIfBug } from '@nexus/source/errors/Bug';
import { bestEffort } from '@nexus/source/errors/Outcome';
import type { ByteStreamReaderInterface } from '@nexus/source/streams/ByteStream';
import { readLines } from '@nexus/source/streams/StreamLines';
import { waitForChildProcessOutputToClose } from '@nexus/source/system/ChildProcessOutput';
import type { ProgramAdapterInterface } from '@nexus/source/system/Program';
import {
    HeldOutputBoundMilliseconds,
    type ProgramBackgroundOptionsInterface,
    type ProgramBackgroundResultType,
    type ProgramChildInterface,
    type ProgramChildStreamInterface,
    type ProgramOutputSinkInterface,
    type ProgramProcessInterface,
    type ProgramResultType,
    type ProgramStartOptionsInterface,
    type ProgramStartResultType,
    type ProgramWriteFailureInterface,
} from '@nexus/source/system/ProgramTypes';
import { programMessageChannel } from '@nexus/source/system/program/ProgramMessageChannel';
import {
    fileFailure,
    programResult,
    refuseInvalidOptions,
    startFailure,
} from '@nexus/source/system/program/ProgramResult';
import {
    holdUntilExit,
    inputBytes,
    outputDestination,
    processInput,
    processStopper,
    programEnvironment,
    readEach,
    streamsClosed,
    withOutputs,
    writeInputAndEnd,
} from '@nexus/source/system/program/ProgramStart';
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

/*
 * A started child's output stream as its caller reads it, by one reader. The stream is undefined when the child wasn't
 * started with it as `Stream`, and every read of it then throws.
 */
function childStream(
    command: string,
    name: 'standardOutput' | 'standardError',
    stream: ByteStreamReaderInterface | undefined,
): ProgramChildStreamInterface {
    let taken = false;
    // The stream for its one reader. A stream not started as `Stream`, or one already taken, is the caller's defect.
    const take = function(): ByteStreamReaderInterface {
        if(stream === undefined) {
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
            return readLines(take(), options);
        },
        bytes: function() {
            // Taken now, so a second reader is refused as it asks, not at its first read.
            const reader = take();
            return (async function*() {
                yield* reader.pieces();
            })();
        },
    };
}

/*
 * Hands what a stream carries to the sink its caller gave, each piece as it arrives and then its close, after its last
 * piece, and settles once the close is delivered. Both streams of a child may share one sink, which then hears them in
 * the order they arrive.
 */
async function watchOutputSink(
    stream: ByteStreamReaderInterface | undefined,
    destination: ProgramStartOptionsInterface['standardError'],
    deliver: (action: () => void) => void,
): Promise<void> {
    if(stream === undefined || typeof destination !== 'object' || !('write' in destination)) return;
    const sink: ProgramOutputSinkInterface = destination;
    await readEach(stream, function(bytes) {
        deliver(function() {
            sink.write(bytes);
        });
    });
    await stream.closed;
    deliver(function() {
        sink.closed?.();
    });
}

// The handle to a child that has started, its streams read and its end watched from here on.
function startedChild(
    command: string,
    child: ProgramProcessInterface,
    processIdentifier: number,
    options: ProgramStartOptionsInterface,
): ProgramChildInterface {
    let exited = false;
    let inputEnded = false;
    let timedOut = false;
    let stopped = false;
    const exit = child.exited.then(function(ending) {
        exited = true;
        // A child that exited never reads its input again, so the pipe to it is ended and let go.
        if(child.input !== undefined) {
            bestEffort(
                child.input.end(),
                "the child has exited, so no reader is left to hear the end fail, and the child's own end is the answer",
            );
        }
        return ending;
    });
    const holdsProcess = options.holdsProcess !== false;
    const stop = processStopper(child, options.stopping, holdsProcess);
    if(options.endsWithProgram ?? holdsProcess) {
        holdUntilExit(child, stop, holdsProcess);
    }
    // A child that has exited is stopped by nothing, so its end stays its own. Its deadline is timed on the clock in
    // effect, and holds this process open only as the child does.
    const timer =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : Clock.schedule(
                  function() {
                      if(child.isRunning()) {
                          timedOut = true;
                          stop();
                      }
                  },
                  options.timeoutInMilliseconds,
                  { holdsProcess },
              );
    if(!holdsProcess) {
        child.release();
    }

    const suppliedInput = options.input === 'Written' ? undefined : inputBytes(options.input);
    if(suppliedInput !== undefined) writeInputAndEnd(child.input, suppliedInput);

    const stopByCaller = function(): void {
        if(child.isRunning()) {
            stopped = true;
            stop();
        }
    };
    options.stop?.addEventListener('abort', stopByCaller, { once: true });
    if(options.stop?.aborted) stopByCaller();

    function stopReadingOutput(): void {
        child.standardOutput?.stopReading();
        child.standardError?.stopReading();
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
    // The output has closed once both streams have, and each sink has heard its close.
    const sinksClosed = Promise.all([
        watchOutputSink(child.standardOutput, options.standardOutput, deliver),
        watchOutputSink(child.standardError, options.standardError, deliver),
    ]);
    const readingClosed =
        child.standardOutput === undefined && child.standardError === undefined
            ? exit
            : Promise.all([streamsClosed([child.standardOutput, child.standardError]), sinksClosed]);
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
        options.standardError === undefined || options.standardError === 'Capture' ? child.standardError : undefined;
    let keptError: Uint8Array = new Uint8Array();
    void readEach(capturedError, function(bytes) {
        keptError = keptEnd(concatenateBytes([keptError, bytes]));
    });
    const errorEnded = streamsClosed([capturedError]);

    const standardOutputStream = childStream(
        command,
        'standardOutput',
        options.standardOutput === undefined || options.standardOutput === 'Stream' ? child.standardOutput : undefined,
    );

    const ended = (async function(): Promise<ProgramResultType> {
        const ending = await exit;
        timer?.cancel();
        options.stop?.removeEventListener('abort', stopByCaller);
        if(capturedError !== undefined) {
            await waitForChildProcessOutputToClose(
                errorEnded,
                function() {
                    capturedError.stopReading();
                },
                HeldOutputBoundMilliseconds,
            );
        }
        return programResult(
            command,
            {
                error: undefined,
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
            if(options.input !== 'Written' || child.input === undefined) {
                throw new TypeError(`${command} was started without input: 'Written', so nothing can be written to it`);
            }
            if(inputEnded) {
                throw new TypeError(`${command}'s input was ended, so nothing more can be written to it`);
            }
            if(exited) {
                return inputClosed(command);
            }
            const written = await child.input.write(typeof content === 'string' ? utf8ToBytes(content) : content);
            return written.outcome === 'Success' ? written : inputClosed(command);
        },
        endInput: function() {
            if(child.input === undefined) {
                throw new TypeError(`${command} was started without input: 'Written', so it has no input to end`);
            }
            inputEnded = true;
            bestEffort(
                child.input.end(),
                'a child that closed its input or exited says so in its own end, which is the answer',
            );
        },
        standardOutput: standardOutputStream,
        standardError: childStream(
            command,
            'standardError',
            options.standardError === 'Stream' ? child.standardError : undefined,
        ),
        ...(child.messageChannel === undefined ? {} : { messageChannel: programMessageChannel(child.messageChannel) }),
        stop: function(signal) {
            if(child.isRunning()) {
                stopped = true;
                stop(signal);
            }
        },
        ended,
    };
}

// Starts the program and answers once it is running, with a handle to it, or why it couldn't start.
export async function startChild(
    program: ProgramAdapterInterface,
    command: string,
    commandArguments: readonly string[],
    options: ProgramStartOptionsInterface = {},
): Promise<ProgramStartResultType> {
    refuseInvalidOptions({ ...options, maximumOutputBytes: undefined });
    const startedProcess = withOutputs(
        outputDestination(options.standardOutput),
        outputDestination(options.standardError),
        function(standardOutput, standardError) {
            return program.startProcess({
                command,
                commandArguments,
                environment: programEnvironment(options),
                directory: options.directory,
                input: processInput(options.input),
                standardOutput,
                standardError,
                startNewSession: options.startNewSession === true,
                messageChannel: options.messageChannel === true,
            });
        },
    );
    if(startedProcess.outcome === 'Failure') {
        return fileFailure(command, startedProcess);
    }
    const started = await startedProcess.started.started;
    if(started.outcome === 'Failure') {
        return startFailure(command, started, options.directory);
    }
    // A world that started the child without the channel asked for can't give one, which no caller can work around, so
    // the child is stopped by its own handle and the start refused.
    if(options.messageChannel === true && startedProcess.started.messageChannel === undefined) {
        startedProcess.started.signal('SIGKILL');
        throw new TypeError(`${command} started without the message channel asked for: this Program opens none`);
    }
    return {
        outcome: 'Success',
        child: startedChild(command, startedProcess.started, started.processIdentifier, options),
    };
}

// Starts the program in the background, to outlive this process, and answers its process id once it is running.
export async function startInBackground(
    program: ProgramAdapterInterface,
    command: string,
    commandArguments: readonly string[],
    options: ProgramBackgroundOptionsInterface = {},
): Promise<ProgramBackgroundResultType> {
    const startedProcess = withOutputs(
        outputDestination(options.standardOutput ?? 'Ignore'),
        outputDestination(options.standardError ?? 'Ignore'),
        function(standardOutput, standardError) {
            return program.startProcess({
                command,
                commandArguments,
                environment: programEnvironment(options),
                directory: options.directory,
                input: 'Ignore',
                standardOutput,
                standardError,
                // Its own session, so it belongs to no group of this process's, and nothing sent to one reaches it.
                startNewSession: true,
            });
        },
    );
    if(startedProcess.outcome === 'Failure') {
        return fileFailure(command, startedProcess);
    }
    const started = await startedProcess.started.started;
    if(started.outcome === 'Failure') {
        return startFailure(command, started, options.directory);
    }
    // Let go, so this process ends when its own work does, whether the program has ended or not.
    startedProcess.started.release();
    return { outcome: 'Success', processIdentifier: started.processIdentifier };
}
