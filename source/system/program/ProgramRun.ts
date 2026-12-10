/*
 * Running a program to its end, over the adapter in effect: blocking through its runBlocking, or not through its
 * startProcess, and with its lines watched as they arrive. Each deadline nexus times itself, runAsynchronously's and
 * the wait for output a program's own children hold open, is timed on the clock in effect (Clock.ts), read when the
 * program starts. run's and runForBytes's deadline is the world's own, kept while this thread is blocked.
 */

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { reportIfBug } from '@nexus/source/errors/BugReport';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { waitForChildProcessOutputToClose } from '@nexus/source/system/ChildProcessOutput';
import { ChildProcessTranscript } from '@nexus/source/system/ChildProcessTranscript';
import type { ProgramAdapterInterface } from '@nexus/source/system/Program';
import {
    HeldOutputBoundMilliseconds,
    type ProgramLiveOutputOptionsInterface,
    type ProgramLiveOutputResultType,
    type ProgramResultType,
    type ProgramRunAsynchronousOptionsInterface,
    type ProgramRunOptionsInterface,
} from '@nexus/source/system/ProgramTypes';
import { startChild } from '@nexus/source/system/program/ProgramChild';
import {
    DefaultMaximumOutputBytes,
    fileFailure,
    programResult,
    refuseInvalidOptions,
    startFailure,
} from '@nexus/source/system/program/ProgramResult';
import {
    blockingInput,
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
import { StandardError } from '@nexus/source/system/standard-streams/StandardError';
import { Clock } from '@nexus/source/time/Clock';

// Runs the program to its end, blocking, with standard output held as bytes.
export function runForBytes(
    program: ProgramAdapterInterface,
    command: string,
    commandArguments: readonly string[],
    options: ProgramRunOptionsInterface = {},
): ProgramResultType<Uint8Array> {
    refuseInvalidOptions(options);
    if(options.stopping?.insistAfterMilliseconds !== undefined) {
        throw new TypeError(
            `${command} can't be run with stopping.insistAfterMilliseconds: run blocks while it runs, so its one signal is all it can send, and runAsynchronously insists`,
        );
    }
    const ran = withOutputs(
        outputDestination(options.standardOutput),
        outputDestination(options.standardError),
        function(standardOutput, standardError) {
            return program.runBlocking({
                command,
                commandArguments,
                environment: programEnvironment(options),
                directory: options.directory,
                input: blockingInput(options.input),
                standardOutput,
                standardError,
                timeoutInMilliseconds: options.timeoutInMilliseconds,
                stopSignal: options.stopping?.signal ?? 'SIGTERM',
                maximumOutputBytes: options.maximumOutputBytes ?? DefaultMaximumOutputBytes,
            });
        },
    );
    const blocking = ran.outcome === 'Success' ? ran.started : ran;
    if(blocking.outcome === 'Failure') {
        return { ...fileFailure(command, blocking), standardOutput: new Uint8Array() };
    }
    const output = {
        standardOutput: blocking.ending.standardOutput,
        standardError: bytesToUtf8(blocking.ending.standardError),
    };
    const stops = {
        exitCode: blocking.ending.exitCode,
        signal: blocking.ending.signal,
        timedOut: blocking.ending.timedOut,
        outputTooLarge: blocking.ending.outputTooLarge,
        stopped: false,
    };
    if(blocking.ending.error !== undefined) {
        return programResult(
            command,
            { ...stops, error: blocking.ending.error, processIdentifier: blocking.ending.processIdentifier },
            options,
            output,
        );
    }
    if(blocking.ending.processIdentifier === undefined) {
        // A world that ran the program to its end knows the id its start returned, so one without it is the world's defect.
        throw new TypeError(
            `the Program in effect ran ${command} to its end without the process id its start returned`,
        );
    }
    return programResult(
        command,
        { ...stops, error: undefined, processIdentifier: blocking.ending.processIdentifier },
        options,
        output,
    );
}

// Runs the program to its end without blocking, with standard output held as bytes.
export async function runForBytesAsynchronously(
    program: ProgramAdapterInterface,
    command: string,
    commandArguments: readonly string[],
    options: ProgramRunAsynchronousOptionsInterface = {},
): Promise<ProgramResultType<Uint8Array>> {
    refuseInvalidOptions(options);
    const outputCloseTimeout = options.outputCloseTimeoutInMilliseconds ?? HeldOutputBoundMilliseconds;
    if(!Number.isSafeInteger(outputCloseTimeout) || outputCloseTimeout < 0) {
        throw new RangeError('outputCloseTimeoutInMilliseconds must be a nonnegative whole number');
    }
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
                startNewSession: false,
            });
        },
    );
    if(startedProcess.outcome === 'Failure') {
        return { ...fileFailure(command, startedProcess), standardOutput: new Uint8Array() };
    }
    const child = startedProcess.started;
    const stop = processStopper(child, options.stopping, true);

    const input = inputBytes(options.input);
    if(input !== undefined) {
        writeInputAndEnd(child.input, input);
    }

    // Only a stream this call captures is piped to this process, so each one here is kept, up to its bound.
    const maximumOutputBytes = options.maximumOutputBytes ?? DefaultMaximumOutputBytes;
    const chunks: { standardOutput: Uint8Array[]; standardError: Uint8Array[] } = {
        standardOutput: [],
        standardError: [],
    };
    let timedOut = false;
    let outputTooLarge = false;
    let stopped = false;
    for(const name of ['standardOutput', 'standardError'] as const) {
        let size = 0;
        void readEach(child[name], function(bytes) {
            size += bytes.byteLength;
            if(size <= maximumOutputBytes) {
                chunks[name].push(bytes);
                return;
            }
            // Past the bound the program is stopped the moment it passes, and what it wrote after is let go.
            if(!outputTooLarge) {
                outputTooLarge = true;
                stop();
            }
        });
    }
    const outputClosed = streamsClosed([child.standardOutput, child.standardError]);

    const opened = await child.started;
    if(opened.outcome === 'Failure') {
        return { ...startFailure(command, opened, options.directory), standardOutput: new Uint8Array() };
    }
    holdUntilExit(child, stop, true);
    // A program that has exited is stopped by nothing, so its answer stays its own.
    const timer =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : Clock.schedule(function() {
                  if(child.isRunning()) {
                      timedOut = true;
                      stop();
                  }
              }, options.timeoutInMilliseconds);
    const stopByCaller = function(): void {
        if(child.isRunning()) {
            stopped = true;
            stop();
        }
    };
    options.stop?.addEventListener('abort', stopByCaller, { once: true });
    if(options.stop?.aborted === true) {
        stopByCaller();
    }

    try {
        const ending = await child.exited;
        await waitForChildProcessOutputToClose(
            outputClosed,
            function() {
                child.standardOutput?.stopReading();
                child.standardError?.stopReading();
            },
            outputCloseTimeout,
        );
        return programResult(
            command,
            {
                error: undefined,
                processIdentifier: opened.processIdentifier,
                exitCode: ending.exitCode,
                signal: ending.signal,
                timedOut,
                outputTooLarge,
                stopped,
            },
            options,
            {
                standardOutput: concatenateBytes(chunks.standardOutput),
                standardError: bytesToUtf8(concatenateBytes(chunks.standardError)),
            },
        );
    }
    finally {
        timer?.cancel();
        options.stop?.removeEventListener('abort', stopByCaller);
    }
}

/*
 * Snapshot the transcript at process exit. If a descendant still holds a pipe open, complete lines it writes later
 * still reach the observers. A caller that needs to choose when to close such pipes owns the handle from Program.startChild.
 */
export async function runWithLiveOutput(
    program: ProgramAdapterInterface,
    command: string,
    commandArguments: readonly string[],
    options: ProgramLiveOutputOptionsInterface = {},
): Promise<ProgramLiveOutputResultType> {
    const transcript = new ChildProcessTranscript(options);
    const started = await startChild(program, command, commandArguments, {
        directory: options.directory,
        environment: options.environment,
        // A capturing interactive command receives a writable pipe without an implicit EOF.
        input: 'Written',
        standardOutput: transcript.standardOutput,
        standardError: transcript.standardError,
    });
    if(started.outcome === 'Failure') return { ...started, combinedOutput: '' };
    const { child } = started;
    let exit;
    let captured;
    try {
        // A failing observer rejects this call while the child is running. After the transcript has been
        // handed back, only the live stream remains to report the error.
        const output = child.outputClosed.catch(function(error: unknown) {
            if(!transcript.isCapturing) {
                const where = `the output observer for ${command} after process exit`;
                if(!reportIfBug(error, where, StandardError.writeLine)) {
                    StandardError.writeLine(`${where} failed: ${errorMessage(error)}`);
                }
            }
            throw error;
        });
        exit = await Promise.race([child.exited, output.then(() => child.exited)]);
    }
    finally {
        captured = transcript.finish();
    }
    const result = programResult(
        command,
        {
            ...exit,
            error: undefined,
            processIdentifier: child.processIdentifier,
            timedOut: false,
            stopped: false,
            outputTooLarge: false,
        },
        { directory: options.directory },
        { standardOutput: captured.standardOutput, standardError: captured.standardError },
    );
    return { ...result, combinedOutput: captured.combinedOutput };
}
