/*
 * How Program asks a world for a process: the variables it runs with, its input and output streams as the world takes
 * them, the files its output goes to opened first, and the one way it is stopped. Nothing here knows the world; each
 * piece reads the capabilities in effect (EnvironmentVariables.ts, Process.ts, FileDescriptor.ts, Clock.ts) and the
 * handle the world gave.
 */

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { EnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { bestEffort } from '@nexus/source/errors/Outcome';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import type { ByteStreamReaderInterface, ByteStreamWriterInterface } from '@nexus/source/streams/ByteStream';
import { Process } from '@nexus/source/system/Process';
import type {
    ProgramEnvironmentOptionsInterface,
    ProgramFileOutputInterface,
    ProgramInputType,
    ProgramOutputSinkInterface,
    ProgramOutputType,
    ProgramProcessBlockingSpecificationInterface,
    ProgramProcessInputType,
    ProgramProcessInterface,
    ProgramProcessOutputType,
    ProgramStoppingInterface,
} from '@nexus/source/system/ProgramTypes';
import { ProcessHeldChildren } from '@nexus/source/system/process/ProcessEnding';
import { type ClockTimerInterface, currentClockForWait } from '@nexus/source/time/Clock';

/*
 * The variables the program runs with: `environment`, or the variables in effect (environment/EnvironmentVariables.ts),
 * this process's own outside every run, with `environmentChanges` made over it.
 */
export function programEnvironment(options: ProgramEnvironmentOptionsInterface): DictionaryType<string | undefined> {
    const inherited = options.environment ?? EnvironmentVariables.all();
    if(options.environmentChanges === undefined) {
        return inherited;
    }
    const variables = new Map(Object.entries(inherited));
    for(const [name, value] of Object.entries(options.environmentChanges)) {
        if(value === undefined) variables.delete(name);
        else variables.set(name, value);
    }
    return Object.fromEntries(variables);
}

// Where one output stream goes as Program asks for it: as the world takes it, or a file Program opens first.
type OutputDestinationType = ProgramProcessOutputType | ProgramFileOutputInterface;

// A descriptor a caller lends the program, checked to be one, which is the caller's defect otherwise.
function borrowedDescriptor(descriptor: number): { readonly descriptor: number } {
    if(!Number.isInteger(descriptor) || descriptor < 0 || descriptor > 0x7fffffff) {
        throw new RangeError('a borrowed descriptor must be a nonnegative file descriptor');
    }
    return { descriptor };
}

// Where an output stream goes. Capture and Stream are each read through a pipe, as are a sink and a stream told nothing.
export function outputDestination(
    output: ProgramOutputType | ProgramOutputSinkInterface | 'Stream' | undefined,
): OutputDestinationType {
    switch(output) {
        case 'Inherit':
            return 'Inherit';
        case 'Ignore':
            return 'Ignore';
        case 'Capture':
        case 'Stream':
        case undefined:
            return 'Pipe';
        default:
            if('descriptor' in output) return borrowedDescriptor(output.descriptor);
            return 'write' in output ? 'Pipe' : output;
    }
}

/*
 * Whether both output streams go to one file, each path read from the working directory of the process in effect. One
 * file given once to append and once to empty can't be both, which is the caller's defect.
 */
function isSameFile(standardOutput: OutputDestinationType, standardError: OutputDestinationType): boolean {
    if(typeof standardOutput !== 'object' || typeof standardError !== 'object') {
        return false;
    }
    if(!('file' in standardOutput) || !('file' in standardError)) {
        return false;
    }
    const workingDirectory = Process.workingDirectory();
    if(Path.absolute(standardOutput.file, workingDirectory) !== Path.absolute(standardError.file, workingDirectory)) {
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
 * Opens the file an output stream goes to through FileDescriptor.openForChild, which hands its descriptor to start
 * and closes this process's copy once start returns, the process started holding its own. A stream that goes
 * elsewhere opens nothing.
 */
function withOutputFile<Started>(
    destination: OutputDestinationType,
    start: (output: ProgramProcessOutputType) => FileSystemResultType<{ readonly started: Started }>,
): FileSystemResultType<{ readonly started: Started }> {
    if(typeof destination !== 'object' || !('file' in destination)) {
        return start(destination);
    }
    const opened = FileDescriptor.openForChild(
        destination.file,
        function(descriptor) {
            return start({ descriptor });
        },
        { append: destination.append === true },
    );
    return opened.outcome === 'Success' ? opened.started : opened;
}

/*
 * Starts with both output streams where they go, each file among them opened first and closed here once start
 * returns, or answers why a file couldn't be opened, starting nothing. Both streams given one file share one opening,
 * so neither empties what the other wrote.
 */
export function withOutputs<Started>(
    standardOutput: OutputDestinationType,
    standardError: OutputDestinationType,
    start: (standardOutput: ProgramProcessOutputType, standardError: ProgramProcessOutputType) => Started,
): FileSystemResultType<{ readonly started: Started }> {
    const shared = isSameFile(standardOutput, standardError);
    return withOutputFile(standardOutput, function(openedOutput) {
        if(shared) {
            return { outcome: 'Success', started: start(openedOutput, openedOutput) };
        }
        return withOutputFile(standardError, function(openedError) {
            return { outcome: 'Success', started: start(openedOutput, openedError) };
        });
    });
}

// Where the program's input comes from as the world takes it: written through a pipe when Program writes it.
export function processInput(input: ProgramInputType | 'Written' | undefined): ProgramProcessInputType {
    if(input === undefined) return 'Ignore';
    if(input === 'Inherit') return 'Inherit';
    if(typeof input === 'object' && 'descriptor' in input) return borrowedDescriptor(input.descriptor);
    return 'Pipe';
}

// The bytes written to the program's input, or undefined when nothing is written to it.
export function inputBytes(input: ProgramInputType | undefined): Uint8Array | undefined {
    if(input === undefined || input === 'Inherit' || 'descriptor' in input) {
        return undefined;
    }
    return 'text' in input ? utf8ToBytes(input.text) : input.bytes;
}

// Where a blocking run's input comes from as the world takes it: the bytes written to it, or as the other ways say.
export function blockingInput(
    input: ProgramInputType | undefined,
): ProgramProcessBlockingSpecificationInterface['input'] {
    const bytes = inputBytes(input);
    if(bytes !== undefined) return { bytes };
    if(input === 'Inherit') return 'Inherit';
    if(typeof input === 'object' && 'descriptor' in input) return borrowedDescriptor(input.descriptor);
    return 'Ignore';
}

/*
 * Hands each piece the stream gives to receive, until it ends. A pipe that fails, or one whose reading was stopped,
 * ends its pieces early, and what was read is kept: a program's answer says how the program ended, and a stream that
 * ended early is told by what it holds.
 */
export async function readEach(
    stream: ByteStreamReaderInterface | undefined,
    receive: (bytes: Uint8Array) => void,
): Promise<void> {
    if(stream === undefined) return;
    for await(const piece of stream.pieces()) {
        receive(piece);
    }
}

/*
 * Writes the bytes to a program's input and ends it, letting both answers go: a program that exits without reading
 * all of its input fails the write as ReaderGone, which is no failure of the program's.
 */
export function writeInputAndEnd(input: ByteStreamWriterInterface | undefined, bytes: Uint8Array): void {
    if(input === undefined) return;
    bestEffort(
        input.write(bytes),
        'a write a program never read fails as ReaderGone, and how the program ended is its answer',
    );
    bestEffort(input.end(), 'the end follows the write, and fails only as it did');
}

// Settles once every stream given has closed. An undefined stream was never piped to this process, so there is no wait.
export async function streamsClosed(streams: readonly (ByteStreamReaderInterface | undefined)[]): Promise<void> {
    await Promise.all(
        streams.flatMap(function(stream) {
            return stream === undefined ? [] : [stream.closed];
        }),
    );
}

/*
 * Stops a running process as stopping says: the signal given, or stopping's, or `SIGTERM`, then `SIGKILL` once
 * insistAfterMilliseconds have passed with it still running. Every signal goes through the handle the world gave, to
 * the process its start returned, and only while it runs. The wait to insist is timed on the clock in effect when the
 * stopper is made, as the process starts, since a stop may come from an abort heard anywhere. It ends when the process
 * exits, so it holds nothing open after, and holds this process open while it waits only when holdsProcess is true.
 */
export function processStopper(
    child: ProgramProcessInterface,
    stopping: ProgramStoppingInterface | undefined,
    holdsProcess: boolean,
): (signal?: NodeJS.Signals) => void {
    const clock = currentClockForWait(holdsProcess);
    let insisting: ClockTimerInterface | undefined;
    const stop = function(signal = stopping?.signal ?? 'SIGTERM'): void {
        if(!child.isRunning()) {
            return;
        }
        child.signal(signal);
        if(stopping?.insistAfterMilliseconds !== undefined && insisting === undefined) {
            insisting = clock.schedule(function() {
                child.signal('SIGKILL');
            }, stopping.insistAfterMilliseconds);
        }
    };
    void child.exited.then(function() {
        insisting?.cancel();
    });
    return stop;
}

/*
 * Holds a process that started and ends with this process in this process's ending until it exits (ProcessEnding.ts),
 * so a process that ends through Process.end stops it by stop, and one that doesn't hold this process, holdsProcess
 * false, is stopped by it too as this process exits. Called only once the start is known to have succeeded, since a
 * process that never started never exits, and would be held forever. A process started to outlive this one is never
 * held.
 */
export function holdUntilExit(
    child: ProgramProcessInterface,
    stop: (signal?: NodeJS.Signals) => void,
    holdsProcess: boolean,
): void {
    const release = ProcessHeldChildren.hold(function() {
        stop();
    }, holdsProcess);
    void child.exited.then(function() {
        release();
    });
}
