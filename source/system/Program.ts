/*
 * Running another program and answering how it went, rather than throwing. `execFileSync` throws for a program that
 * isn't there, one that exits with a code other than zero, one that runs past its time and one that writes too much,
 * all ordinary failures of the program, so every caller wrapped it in a catch, and the catch took every other error
 * too. `Program.run` and `Program.runAsynchronously` answer a result in Adamic's host shape, `{ outcome: 'Success', ... }` or
 * `{ outcome: 'Failure', failure, message, ... }`, which Assert.succeeded reads, with what the program wrote either way.
 * `Program.runForBytes` and `Program.runForBytesAsynchronously` answer the same with standard output as the bytes it was.
 *
 * `Program.start` answers a handle to a program that goes on running: write to it, read it a line at a time, stop it,
 * wait for its end. `Program.pipeline` runs programs each reading the one before it, as a shell's `|` does, and answers
 * every stage's own result. `Program.findOnPath` answers where a program is, as a shell finds it on `PATH`.
 *
 * Arguments are a list, never a line for a shell, so nothing in them is read as shell syntax. Nothing here signals any
 * process but a child its own spawn started, by the handle that spawn returned.
 */

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodePath from 'node:path';
import type * as NodeStream from 'node:stream';

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import {
    readLines,
    type StreamLineResultType,
    type StreamLinesOptionsInterface,
} from '@nexus/source/streams/StreamLines';
import { Run } from '@nexus/source/system/Run';

/*
 * Why a program's run failed, as a closed set:
 * - NotFound: no program by that name is on the path, or at that path (`ENOENT`).
 * - DirectoryNotFound: the directory it was to run in isn't there, or isn't a directory. The system says this with the
 *   same `ENOENT` it gives for a missing program, so the directory is looked at to tell the two apart.
 * - NotPermitted: the system refused to start it (`EACCES`, `EPERM`), as for a file that isn't executable.
 * - ExitedWithCode: it ran and exited with a code the caller doesn't accept, which is any but zero unless told.
 * - EndedBySignal: a signal ended it, one this call didn't send for a timeout or an outsized output.
 * - TimedOut: it ran past timeoutInMilliseconds and was stopped.
 * - OutputTooLarge: it wrote more than maximumOutputBytes to a stream this call captures, and was stopped.
 * - Other: every other code the system gave for starting it, named in the message and in code.
 */
export type ProgramFailureKindType =
    | 'NotFound'
    | 'DirectoryNotFound'
    | 'NotPermitted'
    | 'ExitedWithCode'
    | 'EndedBySignal'
    | 'TimedOut'
    | 'OutputTooLarge'
    | 'Other';

// What a program's output stream does: captured for the answer, written straight to this process's own, or thrown away.
export type ProgramOutputType = 'Capture' | 'Inherit' | 'Ignore';

/*
 * What a program reads on its standard input: text written as UTF-8 or bytes as they are, then the input closed so the
 * program meets its end, or `Inherit` for this process's own input, as a program a person answers needs.
 */
export type ProgramInputType = { readonly text: string } | { readonly bytes: Uint8Array } | 'Inherit';

// Where a program runs and with what variables, as every way of starting one takes them.
export interface ProgramEnvironmentOptionsInterface {
    // Where the program runs. Absent is this process's working directory.
    readonly directory?: string;
    /*
     * Every variable the program runs with. Absent is this process's own environment, as `execFileSync` gives it; a
     * caller that wants the program to inherit nothing passes the few it needs.
     */
    readonly environment?: DictionaryType<string | undefined>;
    /*
     * Variables set over `environment`, or over this process's own when it is absent: each name to its value, or
     * removed where the value is undefined. A program that needs one variable more than this process has gets it
     * without its caller copying `process.env` by hand, as about seventy callers of `spawnSync` do.
     */
    readonly environmentChanges?: DictionaryType<string | undefined>;
}

export interface ProgramRunOptionsInterface extends ProgramEnvironmentOptionsInterface {
    // What the program reads on its standard input. Absent, it reads nothing and meets the end at once.
    readonly input?: ProgramInputType;
    // Absent is Capture.
    readonly standardOutput?: ProgramOutputType;
    // Absent is Capture, so what a failing program said is in the answer. `execFileSync` inherits it unless told.
    readonly standardError?: ProgramOutputType;
    /*
     * How long the program may run before it is stopped with `SIGTERM` and the answer is TimedOut, a positive whole
     * number. Absent is no limit.
     */
    readonly timeoutInMilliseconds?: number;
    /*
     * The most bytes each captured stream may hold before the program is stopped and the answer is OutputTooLarge, a
     * positive whole number, or `Infinity` for no bound, for a caller that knows the output is as large as it must be.
     * Absent is 1 MiB, `execFileSync`'s own default.
     */
    readonly maximumOutputBytes?: number;
    /*
     * The exit codes that answer Success, each a whole number from 0 to 255, for a program whose code says something
     * other than failure: `git diff --quiet` exits 1 for a difference, `grep` 1 for no match. Absent is zero alone. The
     * success carries the code it exited with.
     */
    readonly acceptedExitCodes?: readonly number[];
}

export interface ProgramRunAsynchronousOptionsInterface extends ProgramRunOptionsInterface {
    // Stops the program when aborted, by `SIGTERM` to the process this call started and nothing else. The answer is
    // then EndedBySignal.
    readonly stop?: AbortSignal;
}

/*
 * What the program wrote to each stream this call captured, empty for a stream it didn't: standard output as text, or
 * as bytes from runForBytes, and standard error as text either way, since it is where a program says, in words, what
 * went wrong.
 */
export interface ProgramOutputInterface<StandardOutputType extends string | Uint8Array = string> {
    readonly standardOutput: StandardOutputType;
    readonly standardError: string;
}

export interface ProgramFailureInterface<
    StandardOutputType extends string | Uint8Array = string,
> extends ProgramOutputInterface<StandardOutputType> {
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

// A run's answer: what the program wrote and the code it exited with, when that code is one the caller accepts, or why
// it failed.
export type ProgramResultType<StandardOutputType extends string | Uint8Array = string> =
    | ({ readonly outcome: 'Success'; readonly exitCode: number } & ProgramOutputInterface<StandardOutputType>)
    | ProgramFailureInterface<StandardOutputType>;

export interface ProgramStartOptionsInterface extends ProgramEnvironmentOptionsInterface {
    /*
     * `Written` is a pipe the caller writes with write and closes with endInput, `Inherit` this process's own input.
     * Absent, the child reads nothing and meets the end at once, so one that reads its input never waits on a pipe its
     * caller forgot.
     */
    readonly input?: 'Written' | 'Inherit';
    /*
     * `Lines`, and absent too, is read by the caller a line at a time with readLines, `Inherit` written straight to this
     * process's own, `Ignore` thrown away.
     */
    readonly standardOutput?: 'Lines' | 'Inherit' | 'Ignore';
    /*
     * Absent is Capture, which for a started child keeps only the last 64 KiB it wrote, from the start of a line: a
     * child that runs for hours may say far more than anyone reads, and the end is where a failing program says why.
     */
    readonly standardError?: ProgramOutputType;
    // As for run, counted from the start.
    readonly timeoutInMilliseconds?: number;
    // As for run.
    readonly acceptedExitCodes?: readonly number[];
}

// Why a write to a started child failed: its input is closed, because it closed it or has exited.
export interface ProgramWriteFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: 'InputClosed';
    // "cannot write to claude: its input is closed".
    readonly message: string;
}

export type ProgramWriteResultType = { readonly outcome: 'Success' } | ProgramWriteFailureInterface;

// A child Program.start started, running until it exits or is stopped, whether or not anyone waits for it.
export interface ProgramChildInterface {
    // The process id its own spawn returned, for a log or a process table. Signal it only through stop.
    readonly processIdentifier: number;
    /*
     * Writes to the child's input, text as UTF-8 and bytes as they are, and answers once the bytes have left this
     * process, so a caller that awaits each write goes no faster than the child reads. A child that has closed its
     * input or exited answers InputClosed. Writing to a child started without `input: 'Written'`, or after endInput,
     * is the caller's defect, so it rejects with a TypeError.
     */
    readonly write: (content: string | Uint8Array) => Promise<ProgramWriteResultType>;
    // Closes the child's input, so it meets the end. Called again it does nothing.
    readonly endInput: () => void;
    /*
     * The child's standard output a line at a time, as StreamLines reads any stream: each line without its newline and
     * read as UTF-8, its last line too when it ends without one, or TooLong past maximumLineBytes. Lines are read as the
     * reader asks for them, so a reader that falls behind leaves the child waiting on its pipe rather than this process
     * holding what it wrote, and a child nobody reads waits once its pipe is full; a caller that won't read starts it
     * with Ignore or Inherit. A reader that leaves early lets the rest go, so the child never waits on it. One reader
     * takes every line, so a second call, or one for a child whose output isn't `Lines`, is the caller's defect and
     * throws a TypeError.
     */
    readonly readLines: (
        options?: StreamLinesOptionsInterface,
    ) => AsyncGenerator<StreamLineResultType, void, undefined>;
    /*
     * Stops the child by sending the signal, `SIGTERM` unless given, to the process its own spawn started and to
     * nothing else. Whatever the child started is never signalled. A child that has exited is sent nothing.
     */
    readonly stop: (signal?: NodeJS.Signals) => void;
    /*
     * Settles when the child has exited and its standard error has ended, with how it ended as a run's answer. Its
     * standard output is empty, since the caller reads it. It never rejects.
     */
    readonly ended: Promise<ProgramResultType>;
}

// A start's answer: the child, or why it couldn't start (NotFound, DirectoryNotFound, NotPermitted or Other).
export type ProgramStartResultType =
    { readonly outcome: 'Success'; readonly child: ProgramChildInterface } | ProgramFailureInterface;

// One program in a pipeline: what to run, and the exit codes it may end with, zero alone unless given.
export interface ProgramStageInterface {
    readonly command: string;
    readonly commandArguments: readonly string[];
    readonly acceptedExitCodes?: readonly number[];
}

export interface ProgramPipelineOptionsInterface extends ProgramEnvironmentOptionsInterface {
    // What the first stage reads, as for run.
    readonly input?: ProgramInputType;
    // What the last stage's standard output does. Absent is Capture.
    readonly standardOutput?: ProgramOutputType;
    // What every stage's standard error does. Absent is Capture, each stage's in its own result.
    readonly standardError?: ProgramOutputType;
    // How long the whole pipeline may run before every stage still running is stopped. Absent is no limit.
    readonly timeoutInMilliseconds?: number;
    // The most bytes each captured stream may hold, as for run. A stream past it stops the whole pipeline.
    readonly maximumOutputBytes?: number;
    // Stops every stage still running when aborted, each by `SIGTERM` to the process this call started.
    readonly stop?: AbortSignal;
}

export interface ProgramPipelineFailureInterface {
    readonly outcome: 'Failure';
    // The failure of the stage that caused the others: a stage ended by `SIGPIPE`, or stopped because another failed,
    // only follows from another's failure, so the cause is the first stage that failed for a reason of its own.
    readonly failure: ProgramFailureKindType;
    // Every failed stage's message, the cause's first: "zstd exited with code 1: ...; tar was ended by SIGPIPE".
    readonly message: string;
    // The last stage's standard output, as far as it got.
    readonly standardOutput: string;
    /*
     * Every stage's own result, in order, each with its own standard error and the last with its standard output. A
     * stage that couldn't start ends the list, since the stages after it were never started.
     */
    readonly stages: readonly ProgramResultType[];
}

export type ProgramPipelineResultType =
    | {
          readonly outcome: 'Success';
          readonly standardOutput: string;
          readonly stages: readonly ProgramResultType[];
      }
    | ProgramPipelineFailureInterface;

export interface ProgramInterface {
    // Runs the program to its end, blocking this process until it exits.
    readonly run: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramRunOptionsInterface,
    ) => ProgramResultType;
    // Runs the program to its end without blocking. Settles when it has exited and its captured output has ended.
    readonly runAsynchronously: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramRunAsynchronousOptionsInterface,
    ) => Promise<ProgramResultType>;
    /**
     * Runs the program as run does, and answers its standard output as the bytes it wrote, for output that isn't text:
     * an archive, an image, a blob.
     *
     * @example
     * const blob = Program.runForBytes('git', ['cat-file', 'blob', objectName], { maximumOutputBytes: Infinity });
     * if(blob.outcome === 'Failure') return blob;
     */
    readonly runForBytes: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramRunOptionsInterface,
    ) => ProgramResultType<Uint8Array>;
    // Runs the program as runAsynchronously does, and answers its standard output as the bytes it wrote.
    readonly runForBytesAsynchronously: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramRunAsynchronousOptionsInterface,
    ) => Promise<ProgramResultType<Uint8Array>>;
    /**
     * Starts the program and answers once it is running, with a handle to it, or why it couldn't start.
     *
     * @example
     * const started = await Program.start('codex', ['app-server'], { input: 'Written' });
     * if(started.outcome === 'Failure') return started;
     * await started.child.write(`${JSON.stringify(request)}\n`);
     * for await(const read of started.child.readLines()) {
     *     if(read.outcome === 'Failure') return read;
     *     handle(read.line);
     * }
     */
    readonly start: (
        command: string,
        commandArguments: readonly string[],
        options?: ProgramStartOptionsInterface,
    ) => Promise<ProgramStartResultType>;
    /**
     * Runs the stages each reading the one before it, joined by pipes this process never reads, and settles when every
     * stage has ended. At least one stage, or it throws a RangeError.
     *
     * @example
     * const archived = await Program.pipeline([
     *     { command: 'tar', commandArguments: ['-cf', '-', '-C', parentDirectory, folderName] },
     *     { command: 'zstd', commandArguments: ['-3', '-T0', '-f', '-o', archivePath] },
     * ]);
     */
    readonly pipeline: (
        stages: readonly ProgramStageInterface[],
        options?: ProgramPipelineOptionsInterface,
    ) => Promise<ProgramPipelineResultType>;
    /**
     * Finds a program as a shell would, the question before running it: a name holding a separator is taken as it is,
     * and any other is looked for in each directory of path, a list as `PATH` holds, in turn, the first file this user
     * may run winning. A directory in the list that is relative is read from the working directory, as a shell reads
     * it, so what is found is an absolute path. Undefined when nothing runnable is found, or path is undefined.
     *
     * @example
     * const git = Program.findOnPath('git', process.env.PATH); // '/usr/bin/git'
     */
    readonly findOnPath: (name: string, path: string | undefined) => string | undefined;
}

// Whether a file this user may run is at path, a link followed to what it points to.
function isRunnable(path: string): boolean {
    if(!File.isExecutable(path)) {
        return false;
    }
    const status = File.status(path);
    return status.outcome === 'Success' && status.type === 'File';
}

// `execFileSync`'s own bound on each captured stream.
const defaultMaximumOutputBytes = 1024 * 1024;

/*
 * How long runAsynchronously, a started child's end and a pipeline wait, once a program has exited, for output a program it
 * started still holds open. Past it the answer is given with what was written by then, rather than waiting on a program
 * this call didn't start.
 */
const heldOutputBoundMilliseconds = 2_000;

// The most characters of the program's last line of standard error a failure's message carries.
const messageDetailLength = 300;

// The most bytes of a started child's standard error kept for its end.
const keptErrorBytes = 64 * 1024;

// The options a run's answer reads: where it ran, its bounds, and the exit codes it accepts.
type ProgramAnswerOptionsType = Pick<
    ProgramRunOptionsInterface,
    'directory' | 'timeoutInMilliseconds' | 'maximumOutputBytes' | 'acceptedExitCodes'
>;

// How a program ended, as each way of running one learns it.
interface ProgramEndingInterface {
    readonly code: string | undefined;
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly timedOut: boolean;
    readonly outputTooLarge: boolean;
}

// Throws a RangeError for a bound, a time or a set of exit codes that is no such thing, which is the caller's defect.
function refuseInvalidOptions(options: ProgramAnswerOptionsType): void {
    if(
        options.maximumOutputBytes !== undefined &&
        options.maximumOutputBytes !== Number.POSITIVE_INFINITY &&
        (!Number.isSafeInteger(options.maximumOutputBytes) || options.maximumOutputBytes < 1)
    ) {
        throw new RangeError(
            `maximumOutputBytes must be a positive whole number or Infinity, not ${String(options.maximumOutputBytes)}`,
        );
    }
    if(
        options.timeoutInMilliseconds !== undefined &&
        (!Number.isSafeInteger(options.timeoutInMilliseconds) || options.timeoutInMilliseconds < 1)
    ) {
        throw new RangeError(
            `timeoutInMilliseconds must be a positive whole number, not ${String(options.timeoutInMilliseconds)}`,
        );
    }
    if(options.acceptedExitCodes?.length === 0) {
        throw new RangeError('acceptedExitCodes must name at least one code, since with none no run could succeed');
    }
    for(const exitCode of options.acceptedExitCodes ?? []) {
        if(!Number.isInteger(exitCode) || exitCode < 0 || exitCode > 255) {
            throw new RangeError(
                `acceptedExitCodes must each be a whole number from 0 to 255, the codes a program can exit with, not ${String(exitCode)}`,
            );
        }
    }
}

// The variables the program runs with: `environment`, or this process's own, with `environmentChanges` made over it.
function programEnvironment(options: ProgramEnvironmentOptionsInterface): DictionaryType<string | undefined> {
    if(options.environmentChanges === undefined) {
        return options.environment ?? process.env;
    }
    return Object.fromEntries(
        Object.entries({ ...(options.environment ?? process.env), ...options.environmentChanges }).filter(
            function(entry) {
                return entry[1] !== undefined;
            },
        ),
    );
}

// Whether a directory is at the path, following a link to one.
function isDirectory(path: string): boolean {
    const status = File.status(path);
    return status.outcome === 'Success' && status.type === 'Directory';
}

// The kind a code from starting the program means.
function startFailureKind(code: string, directory: string | undefined): ProgramFailureKindType {
    // A directory that isn't one fails the start with the code a missing program does, or with `ENOTDIR`.
    if((code === 'ENOENT' || code === 'ENOTDIR') && directory !== undefined && !isDirectory(directory)) {
        return 'DirectoryNotFound';
    }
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
    options: ProgramAnswerOptionsType,
    standardError: string,
): string {
    switch(failure) {
        case 'NotFound':
            return `cannot run ${command}: no such program`;
        case 'DirectoryNotFound':
            return `cannot run ${command} in ${String(options.directory)}: no such directory`;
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
function programFailure<StandardOutputType extends string | Uint8Array>(
    failure: ProgramFailureKindType,
    command: string,
    details: { code: string | undefined; exitCode: number | undefined; signal: NodeJS.Signals | undefined },
    options: ProgramAnswerOptionsType,
    output: ProgramOutputInterface<StandardOutputType>,
): ProgramFailureInterface<StandardOutputType> {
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
function programResult<StandardOutputType extends string | Uint8Array>(
    command: string,
    ending: ProgramEndingInterface,
    options: ProgramAnswerOptionsType,
    output: ProgramOutputInterface<StandardOutputType>,
): ProgramResultType<StandardOutputType> {
    const details = {
        code: ending.code,
        exitCode: ending.exitCode ?? undefined,
        signal: ending.signal ?? undefined,
    };
    if(ending.code !== undefined) {
        return programFailure(startFailureKind(ending.code, options.directory), command, details, options, output);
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
    if(ending.exitCode === null || !(options.acceptedExitCodes ?? [0]).includes(ending.exitCode)) {
        return programFailure('ExitedWithCode', command, details, options, output);
    }
    return { outcome: 'Success', exitCode: ending.exitCode, ...output };
}

// The failure for a program that couldn't start, with the system's code for why.
function startFailure(command: string, code: string, options: ProgramAnswerOptionsType): ProgramFailureInterface {
    return programFailure(
        startFailureKind(code, options.directory),
        command,
        { code, exitCode: undefined, signal: undefined },
        options,
        { standardOutput: '', standardError: '' },
    );
}

// A run's answer with its standard output read as UTF-8 text, as run and runAsynchronously give it.
function withTextOutput(result: ProgramResultType<Uint8Array>): ProgramResultType {
    return { ...result, standardOutput: bytesToUtf8(result.standardOutput) };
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

/*
 * A stream spawnSync captured, as the plain bytes it holds, empty when the stream wasn't captured. spawnSync hands a
 * Buffer, which compares unequal to the same bytes held as a Uint8Array, so it is viewed as one, without a copy.
 */
function capturedBytes(bytes: Uint8Array | null | undefined): Uint8Array {
    if(bytes === null || bytes === undefined) {
        return new Uint8Array();
    }
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

// Runs the program to its end, blocking, with standard output held as bytes.
function runForBytes(
    command: string,
    commandArguments: readonly string[],
    options: ProgramRunOptionsInterface,
): ProgramResultType<Uint8Array> {
    refuseInvalidOptions(options);
    const input = inputBytes(options.input);
    const result = NodeChildProcess.spawnSync(command, [...commandArguments], {
        // `NodeJS.ProcessEnv` may be widened by any package in the consuming project, as Run says, so the plain
        // dictionary is narrowed only here, where it crosses into Node's typings.
        env: programEnvironment(options) as NodeJS.ProcessEnv,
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
        {
            standardOutput: capturedBytes(result.stdout),
            standardError: bytesToUtf8(capturedBytes(result.stderr)),
        },
    );
}

// Runs the program to its end without blocking, with standard output held as bytes.
async function runForBytesAsynchronously(
    command: string,
    commandArguments: readonly string[],
    options: ProgramRunAsynchronousOptionsInterface,
): Promise<ProgramResultType<Uint8Array>> {
    refuseInvalidOptions(options);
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
            environment: programEnvironment(options),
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
                standardOutput: concatenateBytes(chunks.standardOutput),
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
        return { ...startFailure(command, error.code, options), standardOutput: new Uint8Array() };
    }
    finally {
        clearTimeout(timer);
        options.stop?.removeEventListener('abort', stopByCaller);
    }
}

/*
 * Answers once a spawned child has started, or with the system's code for why it couldn't. Node says both as events,
 * a moment after spawn returns, so this listens before anything else can. Every error after the start is heard and
 * let go: Node raises one only for a signal it couldn't send, and an error with no listener would end this process.
 */
function childStarted(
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
function childExited(
    child: NodeChildProcess.ChildProcess,
): Promise<{ readonly exitCode: number | null; readonly signal: NodeJS.Signals | null }> {
    return new Promise(function(resolve) {
        child.once('exit', function(exitCode, signal) {
            resolve({ exitCode, signal });
        });
    });
}

// Settles once the stream has closed, after its last bytes, whether it ended or reading it stopped.
function streamClosed(stream: NodeStream.Readable): Promise<void> {
    return new Promise(function(resolve) {
        stream.once('close', function() {
            resolve();
        });
    });
}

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
    const exit = childExited(child).then(function(ending) {
        exited = true;
        // A child that exited never reads its input again, so the pipe to it is let go.
        child.stdin?.destroy();
        return ending;
    });
    const timer =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : setTimeout(function() {
                  timedOut = true;
                  child.kill('SIGTERM');
              }, options.timeoutInMilliseconds);

    // A child that exits without reading all of its input ends a write with a broken pipe, which that write answers.
    child.stdin?.on('error', function() {
        // Heard so that it does not crash this process; the write it failed answers InputClosed.
    });

    const standardError = child.stderr;
    let keptError: Uint8Array = new Uint8Array();
    standardError?.on('data', function(bytes: Uint8Array) {
        keptError = keptEnd(concatenateBytes([keptError, bytes]));
    });
    const errorEnded = standardError === null ? Promise.resolve() : streamClosed(standardError);

    const standardOutput = child.stdout;
    let reading = false;

    const ended = (async function(): Promise<ProgramResultType> {
        const ending = await exit;
        clearTimeout(timer);
        if(standardError !== null) {
            await Run.awaitOutputEnd(
                errorEnded,
                function() {
                    standardError.destroy();
                },
                heldOutputBoundMilliseconds,
            );
        }
        return programResult(
            command,
            { code: undefined, exitCode: ending.exitCode, signal: ending.signal, timedOut, outputTooLarge: false },
            options,
            { standardOutput: '', standardError: bytesToUtf8(keptError) },
        );
    })();

    return {
        processIdentifier,
        write: async function(content) {
            if(child.stdin === null) {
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
        readLines: function(lineOptions = {}) {
            if(standardOutput === null) {
                throw new TypeError(
                    `${command} was started without standardOutput: 'Lines', so it has no lines to read`,
                );
            }
            if(reading) {
                throw new TypeError(`${command}'s lines are already being read, and one reader takes every line`);
            }
            reading = true;
            return (async function*(): AsyncGenerator<StreamLineResultType, void, undefined> {
                try {
                    // Read on demand, so a reader that falls behind leaves the child's lines waiting in its pipe.
                    yield* readLines(standardOutput.iterator({ destroyOnReturn: false }), lineOptions);
                }
                finally {
                    // A reader that leaves before the end lets the rest go, so the child never waits on a pipe nobody
                    // reads.
                    standardOutput.resume();
                }
            })();
        },
        stop: function(signal = 'SIGTERM') {
            if(!exited) {
                child.kill(signal);
            }
        },
        ended,
    };
}

// Starts the program and answers once it is running, with a handle to it, or why it couldn't start.
async function startProgram(
    command: string,
    commandArguments: readonly string[],
    options: ProgramStartOptionsInterface,
): Promise<ProgramStartResultType> {
    refuseInvalidOptions(options);
    const child = NodeChildProcess.spawn(command, [...commandArguments], {
        // Narrowed only here, where it crosses into Node's typings, as for run.
        env: programEnvironment(options) as NodeJS.ProcessEnv,
        cwd: options.directory,
        stdio: [
            options.input === 'Written' ? 'pipe' : options.input === 'Inherit' ? 'inherit' : 'ignore',
            options.standardOutput === 'Inherit' ? 'inherit' : options.standardOutput === 'Ignore' ? 'ignore' : 'pipe',
            outputStdio(options.standardError),
        ],
        detached: false,
    });
    const started = await childStarted(child);
    if(started.outcome === 'Failure') {
        return startFailure(command, started.code, options);
    }
    return { outcome: 'Success', child: startedChild(command, child, started.processIdentifier, options) };
}

// One stage as a pipeline runs it: its child, what it wrote to the streams the pipeline captures, and how it is ending.
interface PipelineStageRunInterface {
    readonly stage: ProgramStageInterface;
    readonly child: NodeChildProcess.ChildProcess;
    readonly started: ReturnType<typeof childStarted>;
    readonly exit: ReturnType<typeof childExited>;
    readonly captured: { readonly standardOutput: Uint8Array[]; readonly standardError: Uint8Array[] };
    // Settles once every stream the pipeline captures of this stage has closed.
    readonly capturedClosed: Promise<void>;
    exited: boolean;
    timedOut: boolean;
    outputTooLarge: boolean;
    // Stopped by the pipeline because another stage failed, so a signal that ended it only follows from that one's.
    stoppedForAnother: boolean;
}

// What a stage answers: its result, and whether its failure only follows from another stage's.
interface PipelineStageEndingInterface {
    readonly result: ProgramResultType;
    readonly followed: boolean;
}

/*
 * Spawns one stage on the streams given, and keeps what it writes to each the pipeline captures, up to
 * maximumOutputBytes a stream. Past the bound, the stage is marked OutputTooLarge and passedBound is called to stop the
 * pipeline.
 */
function spawnStage(
    stage: ProgramStageInterface,
    stdio: NodeChildProcess.StdioOptions,
    environment: DictionaryType<string | undefined>,
    options: ProgramPipelineOptionsInterface,
    captures: { readonly standardOutput: boolean; readonly standardError: boolean },
    passedBound: () => void,
): PipelineStageRunInterface {
    const child = NodeChildProcess.spawn(stage.command, [...stage.commandArguments], {
        // Narrowed only here, where it crosses into Node's typings, as for run.
        env: environment as NodeJS.ProcessEnv,
        cwd: options.directory,
        stdio,
        detached: false,
    });
    const streams = [
        { name: 'standardOutput', stream: captures.standardOutput ? child.stdout : null },
        { name: 'standardError', stream: captures.standardError ? child.stderr : null },
    ] as const;
    const run: PipelineStageRunInterface = {
        stage,
        child,
        started: childStarted(child),
        exit: childExited(child),
        captured: { standardOutput: [], standardError: [] },
        capturedClosed: Promise.all(
            streams.flatMap(function(entry) {
                return entry.stream === null ? [] : [streamClosed(entry.stream)];
            }),
        ).then(function() {
            // Every captured stream has closed.
        }),
        exited: false,
        timedOut: false,
        outputTooLarge: false,
        stoppedForAnother: false,
    };
    void run.exit.then(function() {
        run.exited = true;
    });
    const maximumOutputBytes = options.maximumOutputBytes ?? defaultMaximumOutputBytes;
    for(const entry of streams) {
        let size = 0;
        entry.stream?.on('data', function(bytes: Uint8Array) {
            size += bytes.byteLength;
            if(size <= maximumOutputBytes) {
                run.captured[entry.name].push(bytes);
                return;
            }
            if(!run.outputTooLarge) {
                run.outputTooLarge = true;
                passedBound();
            }
        });
    }
    return run;
}

// How one stage ended, once it has exited and its captured streams have closed, or once it couldn't start.
async function stageEnding(
    run: PipelineStageRunInterface,
    options: ProgramPipelineOptionsInterface,
): Promise<PipelineStageEndingInterface> {
    const started = await run.started;
    if(started.outcome === 'Failure') {
        return { result: startFailure(run.stage.command, started.code, options), followed: false };
    }
    const ending = await run.exit;
    await Run.awaitOutputEnd(
        run.capturedClosed,
        function() {
            run.child.stdout?.destroy();
            run.child.stderr?.destroy();
        },
        heldOutputBoundMilliseconds,
    );
    const result = programResult(
        run.stage.command,
        {
            code: undefined,
            exitCode: ending.exitCode,
            signal: ending.signal,
            timedOut: run.timedOut,
            outputTooLarge: run.outputTooLarge,
        },
        { ...options, acceptedExitCodes: run.stage.acceptedExitCodes },
        {
            standardOutput: bytesToUtf8(concatenateBytes(run.captured.standardOutput)),
            standardError: bytesToUtf8(concatenateBytes(run.captured.standardError)),
        },
    );
    // A stage the pipeline stopped for another's failure, or one ended writing to a stage that had already gone, only
    // follows from another's failure.
    const followed =
        result.outcome === 'Failure' &&
        result.failure === 'EndedBySignal' &&
        (run.stoppedForAnother || result.signal === 'SIGPIPE');
    return { result, followed };
}

// A pipeline's answer from how each stage ended: Success when every stage succeeded, else the cause first.
function pipelineResult(endings: readonly PipelineStageEndingInterface[]): ProgramPipelineResultType {
    const stages = endings.map(function(ending) {
        return ending.result;
    });
    // cohere-disable-next-line nexus/correctness-require-used-outcome -- the last stage's output is the pipeline's whether that stage succeeded or not, and its outcome is read below with every other stage's
    const standardOutput = stages.at(-1)?.standardOutput ?? '';
    const failures = endings.flatMap(function(ending) {
        return ending.result.outcome === 'Failure' ? [{ failure: ending.result, followed: ending.followed }] : [];
    });
    const cause =
        failures.find(function(entry) {
            return !entry.followed;
        }) ?? failures[0];
    if(cause === undefined) {
        return { outcome: 'Success', standardOutput, stages };
    }
    const messages = [
        cause.failure.message,
        ...failures
            .filter(function(entry) {
                return entry !== cause;
            })
            .map(function(entry) {
                return entry.failure.message;
            }),
    ];
    return { outcome: 'Failure', failure: cause.failure.failure, message: messages.join('; '), standardOutput, stages };
}

// Runs the stages each reading the one before it, and answers every stage's result.
async function runPipeline(
    stages: readonly ProgramStageInterface[],
    options: ProgramPipelineOptionsInterface,
): Promise<ProgramPipelineResultType> {
    if(stages.length === 0) {
        throw new RangeError('a pipeline needs at least one stage');
    }
    refuseInvalidOptions(options);
    for(const stage of stages) {
        refuseInvalidOptions(stage);
    }
    const environment = programEnvironment(options);
    const runs: PipelineStageRunInterface[] = [];

    // Stops every stage still running, by `SIGTERM` to the child each spawn started.
    const stopRunning = function(reason: 'TimedOut' | 'ForAnother' | 'ByCaller'): void {
        for(const run of runs) {
            /*
             * A stage that never started has no process to stop, and is never signalled: until Node says why it
             * couldn't start, its kill sends to process 0, which is this process's whole group.
             */
            if(run.exited || run.child.pid === undefined) {
                continue;
            }
            run.timedOut ||= reason === 'TimedOut';
            run.stoppedForAnother ||= reason === 'ForAnother';
            run.child.kill('SIGTERM');
        }
    };

    /*
     * Every stage is spawned before any is awaited, so no stage can exit and have its output read away before the next
     * is given it. A stage that can't start says so at once, by having no process id, and the stages after it are never
     * spawned, since they would read from nothing.
     */
    let previousOutput: NodeStream.Readable | null = null;
    for(const [index, stage] of stages.entries()) {
        const last = index === stages.length - 1;
        const run = spawnStage(
            stage,
            [
                previousOutput ?? inputStdio(options.input),
                last ? outputStdio(options.standardOutput) : 'pipe',
                outputStdio(options.standardError),
            ],
            environment,
            options,
            {
                standardOutput: last && outputStdio(options.standardOutput) === 'pipe',
                standardError: outputStdio(options.standardError) === 'pipe',
            },
            function() {
                stopRunning('ForAnother');
            },
        );
        /*
         * The stage now holds its own copy of the pipe from the stage before, so this process's copy is let go. Were it
         * kept, a stage whose reader ended would wait on a full pipe forever, rather than meet `SIGPIPE` as it does
         * under a shell.
         */
        previousOutput?.destroy();
        runs.push(run);
        if(run.child.pid === undefined) {
            stopRunning('ForAnother');
            break;
        }
        previousOutput = last ? null : run.child.stdout;
    }

    const input = inputBytes(options.input);
    const firstStandardInput = runs[0]?.child.stdin;
    if(input !== undefined && firstStandardInput !== null && firstStandardInput !== undefined) {
        // A first stage that exits without reading all of its input ends this write with a broken pipe, which is no
        // failure of the stage's.
        firstStandardInput.on('error', function() {
            // Heard so that it does not crash this process, and otherwise let go.
        });
        firstStandardInput.end(input);
    }

    const timer =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : setTimeout(function() {
                  stopRunning('TimedOut');
              }, options.timeoutInMilliseconds);
    const stopByCaller = function(): void {
        stopRunning('ByCaller');
    };
    options.stop?.addEventListener('abort', stopByCaller, { once: true });
    if(options.stop?.aborted === true) {
        stopRunning('ByCaller');
    }

    try {
        return pipelineResult(
            await Promise.all(
                runs.map(function(run) {
                    return stageEnding(run, options);
                }),
            ),
        );
    }
    finally {
        clearTimeout(timer);
        options.stop?.removeEventListener('abort', stopByCaller);
    }
}

export const Program: ProgramInterface = {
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
    runForBytes: function(
        command: string,
        commandArguments: readonly string[],
        options: ProgramRunOptionsInterface = {},
    ): ProgramResultType<Uint8Array> {
        return runForBytes(command, commandArguments, options);
    },
    runForBytesAsynchronously: async function(
        command: string,
        commandArguments: readonly string[],
        options: ProgramRunAsynchronousOptionsInterface = {},
    ): Promise<ProgramResultType<Uint8Array>> {
        return runForBytesAsynchronously(command, commandArguments, options);
    },
    start: async function(
        command: string,
        commandArguments: readonly string[],
        options: ProgramStartOptionsInterface = {},
    ): Promise<ProgramStartResultType> {
        return startProgram(command, commandArguments, options);
    },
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
        // Path names no separator between the directories of a list, so Node's is read: ':' on macOS and Linux.
        for(const directory of (path ?? '').split(NodePath.delimiter)) {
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
