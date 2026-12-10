/*
 * The machine's own programs, through node:child_process: the Program every call in Program.ts asks outside every run
 * of runWithProgram. This, with the parts it starts children through (NativeChildProcess.ts, NativeProgramPipeline.ts
 * and NativeProgramSpawn.ts), is the only code that starts a program.
 *
 * Each deadline nexus times itself, runAsynchronously's, a started child's, a pipeline's, the wait for output a
 * program's own children hold open and the wait before a stop insists, is timed on the clock in effect (Clock.ts),
 * read when the program starts. run's and runForBytes's deadline is spawnSync's own, timed by Node while this process
 * is blocked, so it stays the platform's.
 */

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { reportIfBug } from '@nexus/source/errors/BugReport';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { waitForChildProcessOutputToClose } from '@nexus/source/system/ChildProcessOutput';
import { ChildProcessTranscript } from '@nexus/source/system/ChildProcessTranscript';
import type { ProgramAdapterInterface } from '@nexus/source/system/Program';
import {
    HeldOutputBoundMilliseconds,
    type ProgramLiveOutputOptionsInterface,
    type ProgramLiveOutputResultType,
    type ProgramPipelineOptionsInterface,
    type ProgramPipelineResultType,
    type ProgramResultType,
    type ProgramRunAsynchronousOptionsInterface,
    type ProgramRunOptionsInterface,
    type ProgramStageInterface,
} from '@nexus/source/system/ProgramTypes';
import { startChild, startInBackground } from '@nexus/source/system/program/NativeChildProcess';
import { runPipeline } from '@nexus/source/system/program/NativeProgramPipeline';
import {
    capturedBytes,
    childExited,
    childStarted,
    childStopper,
    inputBytes,
    inputStdio,
    isRunning,
    outputDestination,
    PipedInputBoundBytes,
    programEnvironment,
    spawnWithOutputs,
    streamsClosed,
    withInputFile,
} from '@nexus/source/system/program/NativeProgramSpawn';
import {
    DefaultMaximumOutputBytes,
    fileFailure,
    programResult,
    refuseInvalidOptions,
    startFailure,
    withTextOutput,
} from '@nexus/source/system/program/ProgramResult';
import { StandardError } from '@nexus/source/system/standard-streams/StandardError';
import { Clock } from '@nexus/source/time/Clock';

// Whether a file this user may run is at path, a link followed to what it points to.
function isRunnable(path: string): boolean {
    if(!File.isExecutable(path)) {
        return false;
    }
    const status = File.status(path);
    return status.outcome === 'Success' && status.type === 'File';
}

// Runs the program to its end, blocking, with standard output held as bytes.
function runForBytes(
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
    const input = inputBytes(options.input);
    // Spawns with standard input as Node's stdio names it, and the bytes spawnSync writes to it when it is a pipe.
    const spawnWithInput = function(
        standardInputStdio: 'pipe' | 'inherit' | 'ignore' | number,
        pipedInput: Uint8Array | undefined,
    ) {
        return spawnWithOutputs(
            outputDestination(options.standardOutput),
            outputDestination(options.standardError),
            function(standardOutputStdio, standardErrorStdio) {
                return NodeChildProcess.spawnSync(command, [...commandArguments], {
                    // `NodeJS.ProcessEnv` may be widened by any package in the consuming project, so the
                    // plain dictionary is narrowed only here, where it crosses into Node's typings.
                    env: programEnvironment(options) as NodeJS.ProcessEnv,
                    cwd: options.directory,
                    stdio: [standardInputStdio, standardOutputStdio, standardErrorStdio],
                    ...(pipedInput === undefined ? {} : { input: pipedInput }),
                    ...(options.timeoutInMilliseconds === undefined ? {} : { timeout: options.timeoutInMilliseconds }),
                    killSignal: options.stopping?.signal ?? 'SIGTERM',
                    maxBuffer: options.maximumOutputBytes ?? DefaultMaximumOutputBytes,
                });
            },
        );
    };
    /*
     * Node's spawnSync on macOS sometimes never ends an input larger than one socket buffer: the program waits in read
     * for the end and spawnSync waits for the program, forever, about 1 run in 3,000. Measured: 5 of 16,000 stalled at
     * 70 KB and 3 of 32,000 at 70 KB and 2 MiB, none of 16,000 at 64 KiB and below, none of 16,000 through a file. So
     * input past PipedInputBoundBytes goes to the program as a file, and a smaller one, or none, through the pipe.
     */
    let spawned: ReturnType<typeof spawnWithInput>;
    if(input !== undefined && input.byteLength > PipedInputBoundBytes) {
        const handed = withInputFile(input, function(descriptor) {
            return spawnWithInput(descriptor, undefined);
        });
        spawned = handed.outcome === 'Success' ? handed.started : handed;
    }
    else {
        spawned = spawnWithInput(inputStdio(options.input), input);
    }
    if(spawned.outcome === 'Failure') {
        return { ...fileFailure(command, spawned), standardOutput: new Uint8Array() };
    }
    const result = spawned.started;
    // spawnSync answers a failure to start, a timeout and an outsized output as its error, by code, and throws only
    // for arguments it can't take at all, which are the caller's defect.
    const errorCode =
        result.error !== undefined && isErrorNumberException(result.error) ? result.error.code : undefined;
    const ending = {
        exitCode: result.status,
        signal: result.signal,
        timedOut: errorCode === 'ETIMEDOUT',
        outputTooLarge: errorCode === 'ENOBUFS',
        stopped: false,
    };
    const output = {
        standardOutput: capturedBytes(result.stdout),
        standardError: bytesToUtf8(capturedBytes(result.stderr)),
    };
    // A timeout and an outsized output are spawnSync's own stops of a program that ran.
    if(errorCode === undefined || ending.timedOut || ending.outputTooLarge) {
        return programResult(command, { ...ending, code: undefined, processIdentifier: result.pid }, options, output);
    }
    // spawnSync gives a program it never started the process id 0, which no program is.
    const processIdentifier = result.pid === 0 ? undefined : result.pid;
    return programResult(command, { ...ending, code: errorCode, processIdentifier }, options, output);
}

// Runs the program to its end without blocking, with standard output held as bytes.
async function runForBytesAsynchronously(
    command: string,
    commandArguments: readonly string[],
    options: ProgramRunAsynchronousOptionsInterface = {},
): Promise<ProgramResultType<Uint8Array>> {
    refuseInvalidOptions(options);
    const outputCloseTimeout = options.outputCloseTimeoutInMilliseconds ?? HeldOutputBoundMilliseconds;
    if(!Number.isSafeInteger(outputCloseTimeout) || outputCloseTimeout < 0) {
        throw new RangeError('outputCloseTimeoutInMilliseconds must be a nonnegative whole number');
    }
    const spawned = spawnWithOutputs(
        outputDestination(options.standardOutput),
        outputDestination(options.standardError),
        function(standardOutputStdio, standardErrorStdio) {
            return NodeChildProcess.spawn(command, [...commandArguments], {
                // Narrowed only here, where it crosses into Node's typings, as for run.
                env: programEnvironment(options) as NodeJS.ProcessEnv,
                cwd: options.directory,
                stdio: [inputStdio(options.input), standardOutputStdio, standardErrorStdio],
                detached: false,
            });
        },
    );
    if(spawned.outcome === 'Failure') {
        return { ...fileFailure(command, spawned), standardOutput: new Uint8Array() };
    }
    const child = spawned.started;
    const started = childStarted(child);
    const exit = childExited(child);
    const stop = childStopper(child, options.stopping, exit, true);

    const input = inputBytes(options.input);
    if(input !== undefined && child.stdin !== null) {
        // A program that exits without reading all of its input ends this write with a broken pipe, which is no
        // failure of the program's.
        child.stdin.on('error', function() {
            // Heard so that it does not crash this process, and otherwise let go.
        });
        child.stdin.end(input);
    }

    // Only a stream this call captures is piped to this process, so each one here is kept, up to its bound.
    const streams = [
        { name: 'standardOutput', stream: child.stdout },
        { name: 'standardError', stream: child.stderr },
    ] as const;
    const maximumOutputBytes = options.maximumOutputBytes ?? DefaultMaximumOutputBytes;
    const chunks: { standardOutput: Uint8Array[]; standardError: Uint8Array[] } = {
        standardOutput: [],
        standardError: [],
    };
    let timedOut = false;
    let outputTooLarge = false;
    let stopped = false;
    for(const entry of streams) {
        let size = 0;
        entry.stream?.on('data', function(bytes: Uint8Array) {
            size += bytes.byteLength;
            if(size <= maximumOutputBytes) {
                chunks[entry.name].push(bytes);
                return;
            }
            // Past the bound the program is stopped the moment it passes, and what it wrote after is let go.
            if(!outputTooLarge) {
                outputTooLarge = true;
                stop();
            }
        });
    }
    const outputClosed = streamsClosed(
        streams.map(function(entry) {
            return entry.stream;
        }),
    );

    const opened = await started;
    if(opened.outcome === 'Failure') {
        return { ...startFailure(command, opened.code, options.directory), standardOutput: new Uint8Array() };
    }
    // A program that has exited is stopped by nothing, so its answer stays its own.
    const timer =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : Clock.schedule(function() {
                  if(isRunning(child)) {
                      timedOut = true;
                      stop();
                  }
              }, options.timeoutInMilliseconds);
    const stopByCaller = function(): void {
        if(isRunning(child)) {
            stopped = true;
            stop();
        }
    };
    options.stop?.addEventListener('abort', stopByCaller, { once: true });
    if(options.stop?.aborted === true) {
        stopByCaller();
    }

    try {
        const ending = await exit;
        await waitForChildProcessOutputToClose(
            outputClosed,
            function() {
                child.stdout?.destroy();
                child.stderr?.destroy();
            },
            outputCloseTimeout,
        );
        return programResult(
            command,
            {
                code: undefined,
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
async function runWithLiveOutput(
    command: string,
    commandArguments: readonly string[],
    options: ProgramLiveOutputOptionsInterface = {},
): Promise<ProgramLiveOutputResultType> {
    const transcript = new ChildProcessTranscript(options);
    const started = await startChild(command, commandArguments, {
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
            code: undefined,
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

export const ProgramNativeAdapter: ProgramAdapterInterface = {
    runWithLiveOutput,
    run: function(
        command: string,
        commandArguments: readonly string[],
        options: ProgramRunOptionsInterface = {},
    ): ProgramResultType {
        return withTextOutput(runForBytes(command, commandArguments, options));
    },
    runAsynchronously: async function(
        command: string,
        commandArguments: readonly string[],
        options: ProgramRunAsynchronousOptionsInterface = {},
    ): Promise<ProgramResultType> {
        return withTextOutput(await runForBytesAsynchronously(command, commandArguments, options));
    },
    runForBytes,
    runForBytesAsynchronously,
    startChild,
    startInBackground,
    pipeline: async function(
        stages: readonly ProgramStageInterface[],
        options: ProgramPipelineOptionsInterface = {},
    ): Promise<ProgramPipelineResultType> {
        return runPipeline(stages, options);
    },
    findOnPath: function(name: string, path: string | undefined): string | undefined {
        if(name.includes(Path.separator)) {
            return isRunnable(name) ? name : undefined;
        }
        // A search path's entries are separated by ':' on macOS and Linux and ';' on Windows.
        for(const directory of (path ?? '').split(Path.listSeparator)) {
            // An empty entry is the working directory to a shell, and no place a program is looked for.
            if(directory === '') {
                continue;
            }
            const candidate = Path.join(Path.absolute(directory, process.cwd()), name);
            if(isRunnable(candidate)) {
                return candidate;
            }
        }
        return undefined;
    },
};
