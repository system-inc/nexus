// The input, output, options and outcomes shared by Program's operations.

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import type { JsonType } from '@nexus/source/serialization/JsonTypes';
import type { ByteStreamReaderInterface, ByteStreamWriterInterface } from '@nexus/source/streams/ByteStream';
import type { StreamLineResultType, StreamLinesOptionsInterface } from '@nexus/source/streams/StreamLines';

/*
 * Why a program's run failed, as a closed set:
 * - NotFound: no program by that name is on the path, or at that path (`ENOENT`).
 * - DirectoryNotFound: the directory it was to run in isn't there, or isn't a directory. The system says this with the
 *   same `ENOENT` it gives for a missing program, so the directory is looked at to tell the two apart.
 * - AccessDenied: the file's permissions don't let this process run it (`EACCES`), as for a file that isn't executable.
 * - NotPermitted: starting it needs privileges this process doesn't hold, or the system's privacy protection refused it
 *   (`EPERM`).
 * - ArgumentsTooLong: its arguments and environment together are larger than the system allows (`E2BIG`).
 * - NotExecutable: the file is not a program the system can run, as a script with no `#!` line (`ENOEXEC`).
 * - TooManyOpen: this process holds as many open files as it may, so the pipes to start it couldn't be made (`EMFILE`).
 * - FileNotOpened: a file one of its streams goes through couldn't be opened or written, so it was never started: a
 *   file its output was to be written to, or the temporary file run hands a large input through; the message says why
 *   in File's words, and code in the system's.
 * - ExitedWithCode: it ran and exited with a code the caller doesn't accept, which is any but zero unless told.
 * - EndedBySignal: a signal nobody in this call sent ended it.
 * - Stopped: the caller stopped it, through stop or a started child's stop.
 * - TimedOut: it ran past timeoutInMilliseconds and was stopped.
 * - OutputTooLarge: it wrote more than maximumOutputBytes to a stream this call captures, and was stopped.
 * - Other: every other code the system gave for starting it, named in the message and in code.
 */
export type ProgramFailureKindType =
    | 'NotFound'
    | 'DirectoryNotFound'
    | 'AccessDenied'
    | 'NotPermitted'
    | 'ArgumentsTooLong'
    | 'NotExecutable'
    | 'TooManyOpen'
    | 'FileNotOpened'
    | 'ExitedWithCode'
    | 'EndedBySignal'
    | 'Stopped'
    | 'TimedOut'
    | 'OutputTooLarge'
    | 'Other';

/*
 * A file a program's output stream is written to, opened by this process before the program starts, emptied first
 * unless append, and closed here once the program holds its own copy. A relative path is read from this process's
 * working directory, since this process opens it. Both streams given one file share one opening, so neither empties
 * what the other wrote, and one file given to both once to append and once to empty is the caller's defect, a
 * TypeError.
 */
export interface ProgramFileOutputInterface {
    readonly file: string;
    readonly append?: boolean;
}

/*
 * What a program's output stream does: captured for the answer, written straight to this process's own, thrown away,
 * or written to a file.
 */
// An already-open standard stream. The child receives a duplicate and the caller retains its descriptor.
export interface ProgramBorrowedDescriptorInterface {
    readonly descriptor: number;
}

export type ProgramOutputType =
    'Capture' | 'Inherit' | 'Ignore' | ProgramFileOutputInterface | ProgramBorrowedDescriptorInterface;

/*
 * What a program reads on its standard input: text written as UTF-8 or bytes as they are, then the input closed so the
 * program meets its end, or `Inherit` for this process's own input, as a program a person answers needs.
 */
export type ProgramInputType =
    { readonly text: string } | { readonly bytes: Uint8Array } | ProgramBorrowedDescriptorInterface | 'Inherit';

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

/*
 * How every stop of a program is sent, whether a timeout, an outsized output or the caller asks for it: the signal
 * first, to the process the call's own spawn started and nothing else, then `SIGKILL` once insistAfterMilliseconds
 * have passed with it still running.
 */
export interface ProgramStoppingInterface {
    // The first signal. Absent is `SIGTERM`.
    readonly signal?: NodeJS.Signals;
    // How long a stopped program may go on running before `SIGKILL` ends it, a positive whole number. Absent, the
    // first signal is the only one, and a program that hears it and carries on runs on.
    readonly insistAfterMilliseconds?: number;
}

export interface ProgramRunOptionsInterface extends ProgramEnvironmentOptionsInterface {
    /*
     * What the program reads on its standard input. Absent, it reads nothing and meets the end at once. For run and
     * runForBytes, text or bytes past 64 KiB reach the program as a temporary file whose name is already removed, not a
     * pipe, since spawnSync on macOS sometimes never ends a larger one (see ProgramNativeAdapter.ts).
     */
    readonly input?: ProgramInputType;
    // Absent is Capture.
    readonly standardOutput?: ProgramOutputType;
    // Absent is Capture, so what a failing program said is in the answer. `execFileSync` inherits it unless told.
    readonly standardError?: ProgramOutputType;
    /*
     * How long the program may run before it is stopped and the answer is TimedOut, a positive whole number. Absent is
     * no limit.
     */
    readonly timeoutInMilliseconds?: number;
    /*
     * The most bytes each captured stream may hold before the program is stopped and the answer is OutputTooLarge, a
     * positive whole number, or `Infinity` for no bound, for a caller that knows the output is as large as it must be.
     * Absent is 1 MiB, `execFileSync`'s own default.
     */
    readonly maximumOutputBytes?: number;
    /*
     * How the program is stopped. run and runForBytes block while it runs, so Node sends their one signal and nothing
     * can wait to send a second: insistAfterMilliseconds given to either is the caller's defect, and throws a
     * TypeError.
     */
    readonly stopping?: ProgramStoppingInterface;
    /*
     * The exit codes that answer Success, each a whole number from 0 to 255, for a program whose code says something
     * other than failure: `git diff --quiet` exits 1 for a difference, `grep` 1 for no match. Absent is zero alone. The
     * success carries the code it exited with.
     */
    readonly acceptedExitCodes?: readonly number[];
}

/*
 * How long runAsynchronously, a started child's end and a pipeline wait, once a program has exited, for output a program it
 * started still holds open. Past it the answer is given with what was written by then, rather than waiting on a program
 * this call didn't start.
 */
export const HeldOutputBoundMilliseconds = 2_000;

export interface ProgramRunAsynchronousOptionsInterface extends ProgramRunOptionsInterface {
    // How long to collect the remaining output after exit before closing our pipes. Absent is HeldOutputBoundMilliseconds.
    readonly outputCloseTimeoutInMilliseconds?: number;
    // Stops the program when aborted, as stopping says, to the process this call started and nothing else. The answer
    // is then Stopped.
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
    // The signal that ended it, when one did, the stop a timeout, an outsized output or the caller sent included.
    readonly signal: NodeJS.Signals | undefined;
    // The process id its spawn returned, for a log; undefined when it never started.
    readonly processIdentifier: number | undefined;
}

/*
 * A run's answer: what the program wrote, the code it exited with, when that code is one the caller accepts, and the
 * process id its spawn returned, or why it failed.
 */
export type ProgramResultType<StandardOutputType extends string | Uint8Array = string> =
    | ({
          readonly outcome: 'Success';
          readonly exitCode: number;
          readonly processIdentifier: number;
      } & ProgramOutputInterface<StandardOutputType>)
    | ProgramFailureInterface<StandardOutputType>;

// Receives bytes in the order Node delivers the two pipes. The close notification follows the stream's last bytes.
export interface ProgramOutputSinkInterface {
    readonly write: (bytes: Uint8Array) => void;
    readonly closed?: () => void;
}

// A child exits with a numeric code or a signal. Its inherited pipes may remain open.
export interface ProgramChildExitInterface {
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
}

export interface ProgramLiveOutputOptionsInterface extends ProgramEnvironmentOptionsInterface {
    // A silent run still captures every byte. A line the callback selects is printed even during a silent run.
    readonly silent?: boolean;
    readonly onOutputLine?: (line: string, stream: 'stdout' | 'stderr') => boolean;
}

// The output fields are snapshots at exit. combinedOutput retains the delivery order across both pipes.
export type ProgramLiveOutputResultType = ProgramResultType & { readonly combinedOutput: string };

export interface ProgramStartOptionsInterface extends ProgramEnvironmentOptionsInterface {
    // On POSIX start the child as a session leader. Its handle still stops only this child.
    readonly startNewSession?: boolean;
    // Abort sends the configured stopping signal to this child alone.
    readonly stop?: AbortSignal;
    /*
     * Text or bytes are sent in full and the pipe is closed. `Written` leaves the pipe for the caller's write and
     * endInput. `Inherit` gives the child this process's input. Absent is immediate end of input.
     */
    readonly input?: ProgramInputType | 'Written';
    /*
     * `Stream`, and absent too, is read by the caller through the child's standardOutput, `Inherit` written straight to
     * this process's own, `Ignore` thrown away, and a file written to it. A sink receives each piece as it arrives.
     */
    readonly standardOutput?:
        | 'Stream'
        | 'Inherit'
        | 'Ignore'
        | ProgramFileOutputInterface
        | ProgramBorrowedDescriptorInterface
        | ProgramOutputSinkInterface;
    /*
     * Absent is Capture, which for a started child keeps only the last 64 KiB it wrote, from the start of a line: a
     * child that runs for hours may say far more than anyone reads, and the end is where a failing program says why.
     * `Stream` is read through the child's standardError. A sink receives each piece directly. In both cases the
     * program result's standardError is empty.
     */
    readonly standardError?:
        | 'Capture'
        | 'Stream'
        | 'Inherit'
        | 'Ignore'
        | ProgramFileOutputInterface
        | ProgramBorrowedDescriptorInterface
        | ProgramOutputSinkInterface;
    // As for run, counted from the start.
    readonly timeoutInMilliseconds?: number;
    // How the child is stopped, by its timeout or its stop, as for runAsynchronously.
    readonly stopping?: ProgramStoppingInterface;
    // As for run.
    readonly acceptedExitCodes?: readonly number[];
    /*
     * Whether the child keeps this process running until it ends. Absent is true, as a child Node starts does; false
     * lets this process end while the child runs when nothing else holds it, its streams, its timeout and its stop's
     * insisting included, for a helper like a proxy that should never be why a command lingers. The handle still
     * stops it, from a cleanup at this process's exit too; a child nobody stops runs on after this process ends.
     */
    readonly holdsProcess?: boolean;
    /*
     * Whether the child ends with this process. Absent is holdsProcess. One that does is entered into the process's
     * held children (process/ProcessEnding.ts): Process.end stops it, holding it arms a command line's stop signals,
     * and one that doesn't hold this process is stopped as the process exits, so a proxy started with holdsProcess
     * false and this true never keeps a command lingering and never runs on after it.
     */
    readonly endsWithProgram?: boolean;
    /*
     * Opens a message channel between this process and the child, as Node's fork does, for a child that is this same
     * runtime running a script: this side talks through the child's messageChannel, and the child through
     * Process.parentMessageChannel. Absent is none.
     */
    readonly messageChannel?: boolean;
}

// Why a write to a started child failed: its input is closed, because it closed it or has exited.
export interface ProgramWriteFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: 'InputClosed';
    // "cannot write to claude: its input is closed".
    readonly message: string;
}

export type ProgramWriteResultType = { readonly outcome: 'Success' } | ProgramWriteFailureInterface;

/*
 * One of a started child's output streams, to read when the child was started with it as `Stream`. One reader takes all
 * of it, by lines or by bytes, so a second read of either kind, or one of a stream not started as `Stream`, is the
 * caller's defect and throws a TypeError. It is read as the reader asks, so a reader that falls behind leaves the child
 * waiting on its pipe rather than this process holding what it wrote, and a child nobody reads waits once its pipe is
 * full; a caller that won't read starts the stream as anything but `Stream`. A reader that leaves early lets the rest
 * go, so the child never waits on it.
 */
export interface ProgramChildStreamInterface {
    /*
     * The stream a line at a time, as StreamLines reads any stream: each line without its newline and read as UTF-8,
     * its last line too when it ends without one, or TooLong past maximumLineBytes.
     */
    readonly lines: (options?: StreamLinesOptionsInterface) => AsyncGenerator<StreamLineResultType, void, undefined>;
    /*
     * The stream as the bytes it carries, each piece as the pipe gave it, for a reader that decodes them itself. A pipe
     * that fails ends the pieces there, as its end does; lines answers it as Interrupted.
     */
    readonly bytes: () => AsyncGenerator<Uint8Array, void, undefined>;
}

// A child returned by Program.startChild, running until it exits or is stopped, whether or not anyone waits for it.
export interface ProgramChildInterface {
    readonly exited: Promise<ProgramChildExitInterface>;
    // Settles after the last observed byte and close callback. Rejects if a supplied output sink threw.
    readonly outputClosed: Promise<void>;
    // Closes this process's read ends, including those a descendant may still hold open for writing.
    readonly stopReadingOutput: () => void;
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
    // The child's standard output, to read when it was started as `Stream`, as it is unless told.
    readonly standardOutput: ProgramChildStreamInterface;
    // The child's standard error, to read when it was started as `Stream`.
    readonly standardError: ProgramChildStreamInterface;
    // The message channel to the child, there when it was started with messageChannel.
    readonly messageChannel?: ProgramMessageChannelInterface;
    /*
     * Stops the child as stopping says, the signal given here sent first in place of stopping's, to the process its
     * own spawn started and to nothing else. Whatever the child started is never signalled. Its end is then Stopped. A
     * child that has exited is sent nothing, and its end stays its own.
     */
    readonly stop: (signal?: NodeJS.Signals) => void;
    /*
     * Settles when the child has exited and its standard error has ended, with how it ended as a run's answer. Its
     * standard output is empty, since the caller reads it. It never rejects.
     */
    readonly ended: Promise<ProgramResultType>;
}

/*
 * A start's answer: the child, or why it couldn't start (NotFound, DirectoryNotFound, AccessDenied, NotPermitted,
 * ArgumentsTooLong, NotExecutable, TooManyOpen, FileNotOpened or Other).
 */
export type ProgramStartResultType =
    { readonly outcome: 'Success'; readonly child: ProgramChildInterface } | ProgramFailureInterface;

/*
 * Why a message channel answered no message:
 * - Closed: the channel is closed, by either side, or because the process at its other end ended.
 * - Stopped: the caller's stop was aborted before a message came.
 */
export type ProgramMessageFailureKindType = 'Closed' | 'Stopped';

export interface ProgramMessageFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: ProgramMessageFailureKindType;
    // "the message channel is closed".
    readonly message: string;
}

// A send's answer: the value has left this process, or the channel is closed.
export type ProgramMessageSendResultType = { readonly outcome: 'Success' } | ProgramMessageFailureInterface;

// A message heard: the value the other side sent, or why none came.
export type ProgramMessageHeardType =
    { readonly outcome: 'Success'; readonly value: JsonType } | ProgramMessageFailureInterface;

/*
 * A message channel between a process and a child it started, as either side holds it: JSON values each way, heard in
 * the order sent. A value that arrives while nobody asks is held until the next ask, so none is lost between asks.
 */
export interface ProgramMessageChannelInterface {
    // Sends the value to the other side, and answers once it has left this process, or Closed.
    readonly send: (value: JsonType) => Promise<ProgramMessageSendResultType>;
    /*
     * The next value from the other side. Once the channel has closed, and every value heard before is taken, it
     * answers Closed; when stop aborts first, Stopped, and the value that comes after waits for the next ask.
     */
    readonly nextMessage: (options?: { readonly stop?: AbortSignal }) => Promise<ProgramMessageHeardType>;
    // Closes the channel from this side, so the other side's nextMessage answers Closed. Called again it does nothing.
    readonly close: () => void;
}

// Where a program started in the background runs, with what variables, and where its output goes.
export interface ProgramBackgroundOptionsInterface extends ProgramEnvironmentOptionsInterface {
    // Absent is Ignore. Nobody stays to read a program in the background, so its output goes to a file or nowhere.
    readonly standardOutput?: 'Ignore' | ProgramFileOutputInterface | ProgramBorrowedDescriptorInterface;
    // As standardOutput.
    readonly standardError?: 'Ignore' | ProgramFileOutputInterface | ProgramBorrowedDescriptorInterface;
}

/*
 * A background start's answer: the process id its spawn returned, or why it couldn't start, as for start. Nothing waits
 * for its end, so it has none.
 */
export type ProgramBackgroundResultType =
    { readonly outcome: 'Success'; readonly processIdentifier: number } | ProgramFailureInterface;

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
    // Stops every stage still running when aborted, each to the process this call started, and each answers Stopped.
    readonly stop?: AbortSignal;
    // How each stage is stopped, whatever stops it, as for runAsynchronously.
    readonly stopping?: ProgramStoppingInterface;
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
     * stage that couldn't start ends the list, since the stages after it were never started, and the list is empty when
     * a file the pipeline writes to couldn't be opened, since no stage was.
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

/*
 * What a world gives Program to start a process with (ProgramAdapterInterface in Program.ts), everything decided
 * before it reaches the world: the whole environment, files already opened, as descriptors.
 */

// Where a process's standard input comes from as a world starts it: a pipe this process writes, this process's own,
// nothing, an open descriptor, or the standard output of another process the same world started, joined by a pipe this
// process never reads, as a pipeline's stages are.
export type ProgramProcessInputType =
    'Pipe' | 'Inherit' | 'Ignore' | ProgramBorrowedDescriptorInterface | { readonly outputOf: ProgramProcessInterface };

// Where one of a process's output streams goes as a world starts it: a pipe this process reads, this process's own,
// nowhere, or an open descriptor, a file Program opened included.
export type ProgramProcessOutputType = 'Pipe' | 'Inherit' | 'Ignore' | ProgramBorrowedDescriptorInterface;

// A process as a world starts it.
export interface ProgramProcessSpecificationInterface {
    readonly command: string;
    readonly commandArguments: readonly string[];
    // Every variable the process runs with, and no other.
    readonly environment: DictionaryType<string | undefined>;
    // Where it runs. Undefined is this process's working directory.
    readonly directory: string | undefined;
    readonly standardOutput: ProgramProcessOutputType;
    readonly standardError: ProgramProcessOutputType;
}

export interface ProgramProcessStartSpecificationInterface extends ProgramProcessSpecificationInterface {
    readonly input: ProgramProcessInputType;
    // On POSIX, starts it as the leader of a session of its own, so a signal to this process's group never reaches it.
    readonly startNewSession: boolean;
    // Opens a message channel to it. Absent is none. A world that can't open one leaves its handle's messageChannel out.
    readonly messageChannel?: boolean;
}

// What a message channel's listener hears: each value as it arrives, and the channel's close.
export interface ProgramMessageListenerInterface {
    readonly heard: (value: JsonType) => void;
    readonly closed: () => void;
}

/*
 * A message channel as a world gives it, to either side: Program builds nextMessage's order, its stop and its holding
 * of values between asks over this (ProgramMessageChannel.ts).
 */
export interface ProgramProcessMessageChannelInterface {
    // Sends the value, and answers once it has left this process, or Failure when the channel is closed.
    readonly send: (value: JsonType) => Promise<{ readonly outcome: 'Success' } | { readonly outcome: 'Failure' }>;
    /*
     * Hands each value that arrives to the listener, and the channel's close, until the function it answers is called.
     * One listener at a time. A value that arrives while nobody listens is held for the next, and a channel already
     * closed says so to the next listener, each on a later turn than the call, never inside it. A world may keep its
     * process open while somebody listens, as a Node child's channel to its parent does.
     */
    readonly listen: (listener: ProgramMessageListenerInterface) => () => void;
    // Closes the channel from this side. Called again it does nothing.
    readonly close: () => void;
}

/*
 * A process a world runs while this thread waits for its end, which is why its deadline, its bound on what it writes
 * and the signal that stops it are the world's to keep: nothing in this process runs until it has ended.
 */
export interface ProgramProcessBlockingSpecificationInterface extends ProgramProcessSpecificationInterface {
    // The bytes written to its input, then the input closed, or its input as the other ways say.
    readonly input: { readonly bytes: Uint8Array } | 'Inherit' | 'Ignore' | ProgramBorrowedDescriptorInterface;
    // How long it may run before the world stops it. Undefined is no limit.
    readonly timeoutInMilliseconds: number | undefined;
    // The signal a timeout or an outsized output stops it with.
    readonly stopSignal: NodeJS.Signals;
    // The most bytes each piped stream may hold before the world stops it, or Infinity for no bound.
    readonly maximumOutputBytes: number;
}

/*
 * Why a world couldn't start a process, in the shared kinds (SystemFailure.ts). NotDirectory is here, though no
 * answer of Program's says it, because it and NotFound are both what a start says when the directory it was to run in
 * isn't one, and Program looks at the directory to tell which.
 */
export type ProgramProcessStartFailureKindType =
    | 'NotFound'
    | 'NotDirectory'
    | 'AccessDenied'
    | 'NotPermitted'
    | 'ArgumentsTooLong'
    | 'NotExecutable'
    | 'TooManyOpen'
    | 'Other';

// A world's reason a process didn't start or didn't finish, as its kind and the world's own name for it (`ENOENT`).
export interface ProgramProcessErrorInterface {
    readonly failure: ProgramProcessStartFailureKindType;
    readonly code: string;
}

// Whether a process a world started is running, with its process id, or why it couldn't start.
export type ProgramProcessStartedType =
    | { readonly outcome: 'Success'; readonly processIdentifier: number }
    | ({ readonly outcome: 'Failure' } & ProgramProcessErrorInterface);

// A process a world started, from the moment its start was asked for.
export interface ProgramProcessInterface {
    /*
     * The process id its start returned, known as start answers, or undefined for a process that couldn't start. Signal
     * it only through signal.
     */
    readonly processIdentifier: number | undefined;
    readonly started: Promise<ProgramProcessStartedType>;
    readonly exited: Promise<ProgramChildExitInterface>;
    // Whether it is a process that started and hasn't exited, known at once, as the world knows it.
    readonly isRunning: () => boolean;
    // Sends the signal to this process and nothing else, while it runs; to a process that isn't running, nothing.
    readonly signal: (signal: NodeJS.Signals) => void;
    /*
     * Its input when it was started as 'Pipe'. A process that exits without reading all of its input fails a write as
     * ReaderGone, which is no failure of the process's.
     */
    readonly input: ByteStreamWriterInterface | undefined;
    // Its output streams, each when it was started as 'Pipe'.
    readonly standardOutput: ByteStreamReaderInterface | undefined;
    readonly standardError: ByteStreamReaderInterface | undefined;
    // Lets it, and every pipe to it, stop holding this process open, so this process ends when its own work does.
    readonly release: () => void;
    // Its message channel, when it was started with one.
    readonly messageChannel?: ProgramProcessMessageChannelInterface;
}

// How a process a world ran while this thread waited ended.
export interface ProgramProcessBlockingEndingInterface {
    // The process id its start returned, or undefined when it couldn't start.
    readonly processIdentifier: number | undefined;
    // Why it couldn't start, or the error the world met after it started, as a broken pipe to its input.
    readonly error: ProgramProcessErrorInterface | undefined;
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
    // The world stopped it at its deadline.
    readonly timedOut: boolean;
    // The world stopped it as a piped stream passed maximumOutputBytes.
    readonly outputTooLarge: boolean;
    // What it wrote to each piped stream, empty for one that wasn't piped.
    readonly standardOutput: Uint8Array;
    readonly standardError: Uint8Array;
}

// A blocking run's answer: how it ended, or why a file the world hands its input through couldn't be made.
export type ProgramProcessBlockingResultType = FileSystemResultType<{
    readonly ending: ProgramProcessBlockingEndingInterface;
}>;
