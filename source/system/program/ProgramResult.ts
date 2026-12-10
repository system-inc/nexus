// Validate a program's options and report the outcome of starting, stopping or running it.

// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import { File } from '@nexus/source/file-system/File';
import type { FileSystemFailureInterface } from '@nexus/source/file-system/FileSystemResult';
import type {
    ProgramFailureInterface,
    ProgramFailureKindType,
    ProgramOutputInterface,
    ProgramResultType,
    ProgramRunOptionsInterface,
} from '@nexus/source/system/ProgramTypes';
import { failureKindFromSystemNameAmong } from '@nexus/source/system/SystemFailure';

// `execFileSync`'s own bound on each captured stream.
export const DefaultMaximumOutputBytes = 1024 * 1024;

// The most characters of the program's last line of standard error a failure's message carries.
const messageDetailLength = 300;

// The kinds of the shared dictionary a start's code may say; any other reads as Other.
const programKindsFromSystem = [
    'NotFound',
    'AccessDenied',
    'NotPermitted',
    'ArgumentsTooLong',
    'NotExecutable',
    'TooManyOpen',
] as const satisfies readonly ProgramFailureKindType[];

// The options every call checks and a run's answer reads: where it ran, its bounds, its stops and its exit codes.
type ProgramAnswerOptionsType = Pick<
    ProgramRunOptionsInterface,
    'directory' | 'timeoutInMilliseconds' | 'maximumOutputBytes' | 'stopping' | 'acceptedExitCodes'
>;

// How a program ended, as each way of running one learns it.
type ProgramEndingType = {
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly timedOut: boolean;
    readonly outputTooLarge: boolean;
    // The caller stopped it while it ran.
    readonly stopped: boolean;
} &
    // It ran, as the process its spawn returned.
    (
        | { readonly code: undefined; readonly processIdentifier: number }
        /*
         * spawnSync's error, by the system's code: one that kept it from starting, with no process id, or one it met after
         * the start, as `EPIPE` for input the program never read.
         */
        | { readonly code: string; readonly processIdentifier: number | undefined }
    );

// What a failure's answer and message are made from.
interface ProgramFailureDetailsInterface {
    readonly code: string | undefined;
    readonly exitCode: number | undefined;
    readonly signal: NodeJS.Signals | undefined;
    readonly processIdentifier: number | undefined;
    // For FileNotOpened, File's message for the file it couldn't open.
    readonly fileMessage?: string;
}

export function refuseInvalidExitCodes(codes: readonly number[] | undefined): void {
    if(codes?.length === 0) {
        throw new RangeError('acceptedExitCodes must name at least one code, since with none no run could succeed');
    }
    for(const exitCode of codes ?? []) {
        if(!Number.isInteger(exitCode) || exitCode < 0 || exitCode > 255) {
            throw new RangeError(
                `acceptedExitCodes must each be a whole number from 0 to 255, the codes a program can exit with, not ${String(exitCode)}`,
            );
        }
    }
}

// Throws a RangeError for a bound, a time or a set of exit codes that is no such thing, which is the caller's defect.
export function refuseInvalidOptions(options: ProgramAnswerOptionsType): void {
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
    refuseInvalidExitCodes(options.acceptedExitCodes);
    if(
        options.stopping?.insistAfterMilliseconds !== undefined &&
        (!Number.isSafeInteger(options.stopping.insistAfterMilliseconds) ||
            options.stopping.insistAfterMilliseconds < 1)
    ) {
        throw new RangeError(
            `stopping.insistAfterMilliseconds must be a positive whole number, not ${String(options.stopping.insistAfterMilliseconds)}`,
        );
    }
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
    return failureKindFromSystemNameAmong(code, programKindsFromSystem);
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
    details: ProgramFailureDetailsInterface,
    options: ProgramAnswerOptionsType,
    standardError: string,
): string {
    switch(failure) {
        case 'NotFound':
            return `cannot run ${command}: no such program`;
        case 'DirectoryNotFound':
            return `cannot run ${command} in ${String(options.directory)}: no such directory`;
        case 'AccessDenied':
        case 'NotPermitted':
            return `cannot run ${command}: permission denied`;
        case 'ArgumentsTooLong':
            return `cannot run ${command}: its arguments are longer than the system allows`;
        case 'NotExecutable':
            return `cannot run ${command}: it is not a program the system can run`;
        case 'TooManyOpen':
            return `cannot run ${command}: this process has too many files open`;
        case 'FileNotOpened':
            return `cannot run ${command}: ${details.fileMessage ?? `a file its streams go through could not be opened (${String(details.code)})`}`;
        case 'ExitedWithCode': {
            const detail = lastErrorLine(standardError);
            const exited = `${command} exited with code ${String(details.exitCode)}`;
            return detail === undefined ? exited : `${exited}: ${detail}`;
        }
        case 'EndedBySignal':
            return `${command} was ended by ${String(details.signal)}`;
        case 'Stopped':
            return `${command} was stopped`;
        case 'TimedOut':
            return `${command} ran past ${String(options.timeoutInMilliseconds)} ms and was stopped`;
        case 'OutputTooLarge':
            return `${command} wrote more than ${String(options.maximumOutputBytes ?? DefaultMaximumOutputBytes)} bytes and was stopped`;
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
    details: ProgramFailureDetailsInterface,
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
        processIdentifier: details.processIdentifier,
        standardOutput: output.standardOutput,
        standardError: output.standardError,
    };
}

// What a run's answer is, once it is known how the program ended.
export function programResult<StandardOutputType extends string | Uint8Array>(
    command: string,
    ending: ProgramEndingType,
    options: ProgramAnswerOptionsType,
    output: ProgramOutputInterface<StandardOutputType>,
): ProgramResultType<StandardOutputType> {
    const details = {
        code: ending.code,
        exitCode: ending.exitCode ?? undefined,
        signal: ending.signal ?? undefined,
        processIdentifier: ending.processIdentifier,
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
    if(ending.stopped) {
        return programFailure('Stopped', command, details, options, output);
    }
    if(ending.signal !== null) {
        return programFailure('EndedBySignal', command, details, options, output);
    }
    if(ending.exitCode === null || !(options.acceptedExitCodes ?? [0]).includes(ending.exitCode)) {
        return programFailure('ExitedWithCode', command, details, options, output);
    }
    return { ...output, outcome: 'Success', exitCode: ending.exitCode, processIdentifier: ending.processIdentifier };
}

// The failure for a program that couldn't start, with the system's code for why.
export function startFailure(command: string, code: string, directory: string | undefined): ProgramFailureInterface {
    return programFailure(
        startFailureKind(code, directory),
        command,
        { code, exitCode: undefined, signal: undefined, processIdentifier: undefined },
        { directory },
        { standardOutput: '', standardError: '' },
    );
}

// The failure for a program never started, since a file its output was to be written to, or its input handed through,
// couldn't be opened or written.
export function fileFailure(command: string, failure: FileSystemFailureInterface): ProgramFailureInterface {
    return programFailure(
        'FileNotOpened',
        command,
        {
            code: failure.code,
            exitCode: undefined,
            signal: undefined,
            processIdentifier: undefined,
            fileMessage: failure.message,
        },
        {},
        { standardOutput: '', standardError: '' },
    );
}

// A run's answer with its standard output read as UTF-8 text, as run and runAsynchronously give it.
export function withTextOutput(result: ProgramResultType<Uint8Array>): ProgramResultType {
    return { ...result, standardOutput: bytesToUtf8(result.standardOutput) };
}
