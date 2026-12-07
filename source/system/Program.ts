/*
 * Running another program and answering how it went, rather than throwing. `execFileSync` throws for a program that
 * isn't there, one that exits with a code other than zero, one that runs past its time and one that writes too much,
 * all ordinary failures of the program, so every caller wrapped it in a catch, and the catch took every other error
 * too. `Program.run` and `Program.runAsync` answer a result in Adamic's host shape, `{ outcome: 'Success', ... }` or
 * `{ outcome: 'Failure', failure, message, ... }`, which Assert.succeeded reads, with what the program wrote either way.
 *
 * Arguments are a list, never a line for a shell, so nothing in them is read as shell syntax.
 */

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { Run } from '@nexus/source/system/Run';

/*
 * Why a program's run failed, as a closed set:
 * - NotFound: no program by that name is on the path, or at that path (`ENOENT`).
 * - NotPermitted: the system refused to start it (`EACCES`, `EPERM`), as for a file that isn't executable.
 * - ExitedWithCode: it ran and exited with a code other than zero.
 * - EndedBySignal: a signal ended it, one this call didn't send.
 * - TimedOut: it ran past timeoutInMilliseconds and was stopped.
 * - OutputTooLarge: it wrote more than maximumOutputBytes to a stream this call captures, and was stopped.
 * - Other: every other code the system gave for starting it, named in the message and in code.
 */
export type ProgramFailureKindType =
    'NotFound' | 'NotPermitted' | 'ExitedWithCode' | 'EndedBySignal' | 'TimedOut' | 'OutputTooLarge' | 'Other';

// What a program's output stream does: captured as text for the answer, written straight to this process's own, or
// thrown away.
export type ProgramOutputType = 'Capture' | 'Inherit' | 'Ignore';

/*
 * What a program reads on its standard input: text written as UTF-8 or bytes as they are, then the input closed so the
 * program meets its end, or `Inherit` for this process's own input, as a program a person answers needs.
 */
export type ProgramInputType = { readonly text: string } | { readonly bytes: Uint8Array } | 'Inherit';

export interface ProgramRunOptionsInterface {
    // Where the program runs. Absent is this process's working directory.
    readonly directory?: string;
    /*
     * Every variable the program runs with. Absent is this process's own environment, as `execFileSync` gives it; a
     * caller that wants the program to inherit nothing passes the few it needs.
     */
    readonly environment?: DictionaryType<string | undefined>;
    // What the program reads on its standard input. Absent, it reads nothing and meets the end at once.
    readonly input?: ProgramInputType;
    // Absent is Capture.
    readonly standardOutput?: ProgramOutputType;
    // Absent is Capture, so what a failing program said is in the answer. `execFileSync` inherits it unless told.
    readonly standardError?: ProgramOutputType;
    // How long the program may run before it is stopped with `SIGTERM` and the answer is TimedOut. Absent is no limit.
    readonly timeoutInMilliseconds?: number;
    // The most bytes each captured stream may hold before the program is stopped and the answer is OutputTooLarge.
    // Absent is 1 MiB, `execFileSync`'s own default.
    readonly maximumOutputBytes?: number;
}

export interface ProgramRunAsyncOptionsInterface extends ProgramRunOptionsInterface {
    // Stops the program when aborted, by `SIGTERM` to the process this call started and nothing else. The answer is
    // then EndedBySignal.
    readonly stop?: AbortSignal;
}

// What the program wrote to each stream this call captured, as UTF-8 text; empty for a stream it didn't capture.
export interface ProgramOutputInterface {
    readonly standardOutput: string;
    readonly standardError: string;
}

export interface ProgramFailureInterface extends ProgramOutputInterface {
    readonly outcome: 'Failure';
    readonly failure: ProgramFailureKindType;
    // Names the program: "git exited with code 128: fatal: not a git repository".
    readonly message: string;
    // The program as the caller named it.
    readonly command: string;
    // The system's name for why it couldn't start (`ENOENT`, `EACCES`), byte for byte as Node gave it; undefined when it
    // started.
    readonly code: string | undefined;
    // The code it exited with, when it exited by itself.
    readonly exitCode: number | undefined;
    // The signal that ended it, when one did, the stop a timeout or an outsized output sent included.
    readonly signal: NodeJS.Signals | undefined;
}

// A run's answer: what the program wrote, when it exited with code zero, or why it failed.
export type ProgramResultType = ({ readonly outcome: 'Success' } & ProgramOutputInterface) | ProgramFailureInterface;

export interface ProgramInterface {
    // Runs the program to its end, blocking this process until it exits.
    readonly run: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramRunOptionsInterface,
    ) => ProgramResultType;
    // Runs the program to its end without blocking. Settles when it has exited and its captured output has ended.
    readonly runAsync: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramRunAsyncOptionsInterface,
    ) => Promise<ProgramResultType>;
}

// `execFileSync`'s own bound on each captured stream.
const defaultMaximumOutputBytes = 1024 * 1024;

/*
 * How long runAsync waits, once the program has exited, for output a program it started still holds open. Past it the
 * answer is given with what was written by then, rather than waiting on a program this call didn't start.
 */
const heldOutputBoundMilliseconds = 2_000;

// The most characters of the program's last line of standard error a failure's message carries.
const messageDetailLength = 300;

// The kind a code from starting the program means.
function startFailureKind(code: string): ProgramFailureKindType {
    switch(code) {
        case 'ENOENT':
            return 'NotFound';
        case 'EACCES':
        case 'EPERM':
            return 'NotPermitted';
        default:
            return 'Other';
    }
}

// The program's last line of standard error that holds anything, cut to a length a message can carry.
function lastErrorLine(standardError: string): string | undefined {
    const lines = standardError.split('\n').map(function(line) {
        return line.trim();
    });
    const last = lines.findLast(function(line) {
        return line.length > 0;
    });
    if(last === undefined) {
        return undefined;
    }
    return last.length > messageDetailLength ? `${last.slice(0, messageDetailLength)}...` : last;
}

// What a failure of each kind says.
function failureMessage(
    failure: ProgramFailureKindType,
    command: string,
    details: { code: string | undefined; exitCode: number | undefined; signal: NodeJS.Signals | undefined },
    options: ProgramRunOptionsInterface,
    standardError: string,
): string {
    switch(failure) {
        case 'NotFound':
            return `cannot run ${command}: no such program`;
        case 'NotPermitted':
            return `cannot run ${command}: permission denied`;
        case 'ExitedWithCode': {
            const detail = lastErrorLine(standardError);
            const exited = `${command} exited with code ${String(details.exitCode)}`;
            return detail === undefined ? exited : `${exited}: ${detail}`;
        }
        case 'EndedBySignal':
            return `${command} was ended by ${String(details.signal)}`;
        case 'TimedOut':
            return `${command} ran past ${String(options.timeoutInMilliseconds)} ms and was stopped`;
        case 'OutputTooLarge':
            return `${command} wrote more than ${String(options.maximumOutputBytes ?? defaultMaximumOutputBytes)} bytes and was stopped`;
        case 'Other':
            return `cannot run ${command}: failed (${String(details.code)})`;
        default: {
            // Every kind has its words, so a kind added without them doesn't compile here.
            const unknownFailure: never = failure;
            return `${command} failed (${String(unknownFailure)})`;
        }
    }
}

// A failure with its message, from what is known of the run.
function programFailure(
    failure: ProgramFailureKindType,
    command: string,
    details: { code: string | undefined; exitCode: number | undefined; signal: NodeJS.Signals | undefined },
    options: ProgramRunOptionsInterface,
    output: ProgramOutputInterface,
): ProgramFailureInterface {
    return {
        outcome: 'Failure',
        failure,
        message: failureMessage(failure, command, details, options, output.standardError),
        command,
        code: details.code,
        exitCode: details.exitCode,
        signal: details.signal,
        standardOutput: output.standardOutput,
        standardError: output.standardError,
    };
}

// What a run's answer is, once it is known how the program ended.
function programResult(
    command: string,
    ending: {
        readonly code: string | undefined;
        readonly exitCode: number | null;
        readonly signal: NodeJS.Signals | null;
        readonly timedOut: boolean;
        readonly outputTooLarge: boolean;
    },
    options: ProgramRunOptionsInterface,
    output: ProgramOutputInterface,
): ProgramResultType {
    const details = {
        code: ending.code,
        exitCode: ending.exitCode ?? undefined,
        signal: ending.signal ?? undefined,
    };
    if(ending.code !== undefined) {
        return programFailure(startFailureKind(ending.code), command, details, options, output);
    }
    if(ending.timedOut) {
        return programFailure('TimedOut', command, details, options, output);
    }
    if(ending.outputTooLarge) {
        return programFailure('OutputTooLarge', command, details, options, output);
    }
    if(ending.signal !== null) {
        return programFailure('EndedBySignal', command, details, options, output);
    }
    if(ending.exitCode !== 0) {
        return programFailure('ExitedWithCode', command, details, options, output);
    }
    return { outcome: 'Success', ...output };
}

// What Node's stdio option is for one output stream.
function outputStdio(output: ProgramOutputType | undefined): 'pipe' | 'inherit' | 'ignore' {
    switch(output) {
        case 'Inherit':
            return 'inherit';
        case 'Ignore':
            return 'ignore';
        case 'Capture':
        case undefined:
            return 'pipe';
    }
}

// What Node's stdio option is for the program's input.
function inputStdio(input: ProgramInputType | undefined): 'pipe' | 'inherit' | 'ignore' {
    if(input === 'Inherit') {
        return 'inherit';
    }
    return input === undefined ? 'ignore' : 'pipe';
}

// The bytes written to the program's input, or undefined when nothing is written to it.
function inputBytes(input: ProgramInputType | undefined): Uint8Array | undefined {
    if(input === undefined || input === 'Inherit') {
        return undefined;
    }
    return 'text' in input ? utf8ToBytes(input.text) : input.bytes;
}

// A captured stream's text: the bytes spawnSync held decoded as UTF-8, empty when the stream wasn't captured.
function capturedText(bytes: Uint8Array | null | undefined): string {
    return bytes === null || bytes === undefined ? '' : bytesToUtf8(bytes);
}

export const Program: ProgramInterface = {
    run: function(
        command: string,
        commandArguments: readonly string[],
        options: ProgramRunOptionsInterface = {},
    ): ProgramResultType {
        const input = inputBytes(options.input);
        const result = NodeChildProcess.spawnSync(command, [...commandArguments], {
            // `NodeJS.ProcessEnv` may be widened by any package in the consuming project, as Run says, so the plain
            // dictionary is narrowed only here, where it crosses into Node's typings.
            env: (options.environment ?? process.env) as NodeJS.ProcessEnv,
            cwd: options.directory,
            stdio: [inputStdio(options.input), outputStdio(options.standardOutput), outputStdio(options.standardError)],
            ...(input === undefined ? {} : { input }),
            ...(options.timeoutInMilliseconds === undefined ? {} : { timeout: options.timeoutInMilliseconds }),
            maxBuffer: options.maximumOutputBytes ?? defaultMaximumOutputBytes,
        });
        // spawnSync answers a failure to start, a timeout and an outsized output as its error, by code, and throws only
        // for arguments it can't take at all, which are the caller's defect.
        const errorCode =
            result.error !== undefined && isErrorNumberException(result.error) ? result.error.code : undefined;
        return programResult(
            command,
            {
                code: errorCode === 'ETIMEDOUT' || errorCode === 'ENOBUFS' ? undefined : errorCode,
                exitCode: result.status,
                signal: result.signal,
                timedOut: errorCode === 'ETIMEDOUT',
                outputTooLarge: errorCode === 'ENOBUFS',
            },
            options,
            { standardOutput: capturedText(result.stdout), standardError: capturedText(result.stderr) },
        );
    },
    runAsync: async function(
        command: string,
        commandArguments: readonly string[],
        options: ProgramRunAsyncOptionsInterface = {},
    ): Promise<ProgramResultType> {
        const maximumOutputBytes = options.maximumOutputBytes ?? defaultMaximumOutputBytes;
        const stopping = new AbortController();
        let timedOut = false;
        let outputTooLarge = false;
        const chunks: { standardOutput: Uint8Array[]; standardError: Uint8Array[] } = {
            standardOutput: [],
            standardError: [],
        };
        const sizes = { standardOutput: 0, standardError: 0 };
        // Keeps a captured stream's bytes, and stops the program the moment one stream holds more than its bound.
        const capture = function(stream: 'standardOutput' | 'standardError', bytes: Uint8Array): void {
            sizes[stream] += bytes.byteLength;
            if(sizes[stream] > maximumOutputBytes) {
                if(!outputTooLarge) {
                    outputTooLarge = true;
                    stopping.abort();
                }
                return;
            }
            chunks[stream].push(bytes);
        };
        const captures = options.standardOutput !== 'Inherit' && options.standardOutput !== 'Ignore';
        const capturesError = options.standardError !== 'Inherit' && options.standardError !== 'Ignore';

        const timer =
            options.timeoutInMilliseconds === undefined
                ? undefined
                : setTimeout(function() {
                      timedOut = true;
                      stopping.abort();
                  }, options.timeoutInMilliseconds);
        const stopByCaller = function(): void {
            stopping.abort();
        };
        options.stop?.addEventListener('abort', stopByCaller, { once: true });
        if(options.stop?.aborted === true) {
            stopping.abort();
        }

        const input = inputBytes(options.input);
        try {
            const ending = await Run.runChild(command, commandArguments, {
                environment: options.environment ?? process.env,
                ...(options.directory === undefined ? {} : { directory: options.directory }),
                standardInput: options.input === 'Inherit' ? 'Inherit' : (input ?? new Uint8Array()),
                // Run hands a stream it isn't given straight to this process, so Ignore and Inherit both come through
                // here and the bytes of an ignored stream are dropped.
                output: {
                    standardOutput: function(bytes) {
                        if(captures) {
                            capture('standardOutput', bytes);
                        }
                        else if(options.standardOutput === 'Inherit') {
                            process.stdout.write(bytes);
                        }
                    },
                    standardError: function(bytes) {
                        if(capturesError) {
                            capture('standardError', bytes);
                        }
                        else if(options.standardError === 'Inherit') {
                            process.stderr.write(bytes);
                        }
                    },
                },
                stop: stopping.signal,
                heldOutputBoundMilliseconds,
            });
            return programResult(
                command,
                { code: undefined, exitCode: ending.code, signal: ending.signal, timedOut, outputTooLarge },
                options,
                {
                    standardOutput: bytesToUtf8(concatenateBytes(chunks.standardOutput)),
                    standardError: bytesToUtf8(concatenateBytes(chunks.standardError)),
                },
            );
        }
        catch(error) {
            // Run.runChild rejects only when the program couldn't be started, with the system's error; anything
            // without a code is a defect.
            if(!isErrorNumberException(error) || typeof error.code !== 'string') {
                throw error;
            }
            return programResult(
                command,
                { code: error.code, exitCode: null, signal: null, timedOut: false, outputTooLarge: false },
                options,
                { standardOutput: '', standardError: '' },
            );
        }
        finally {
            clearTimeout(timer);
            options.stop?.removeEventListener('abort', stopByCaller);
        }
    },
};
