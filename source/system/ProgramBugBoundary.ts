/*
 * The bug boundary: what a program does with an error nothing caught, thrown or rejected. A bug (errors/Bug.ts), the
 * code being wrong, prints with its stack, since where it went wrong is the whole story, and the program ends with
 * BugExitCode. Anything else is a failure, the world saying no, and prints in plain words, its message alone, and the
 * program ends with FailureExitCode. So whoever ran the program, a person, a script or a supervisor, tells the two
 * apart by the exit code without reading what was printed.
 *
 * FailureExitCode is 1, what Node exits with for anything uncaught, so a failure ends as it always has. BugExitCode is
 * 70, the code the BSD sysexits list gives an internal software error (EX_SOFTWARE).
 */

// Dependencies - Nexus
import { isBug } from '@nexus/source/errors/Bug';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { endProgram } from '@nexus/source/system/ProgramEnding';

export const FailureExitCode = 1;
export const BugExitCode = 70;

// Which kind of thing went uncaught.
export type UnhandledKindType = 'Bug' | 'Failure';

// What the boundary says of one uncaught value: its kind, the text it prints, and the code the program ends with.
export interface UnhandledReportInterface {
    readonly kind: UnhandledKindType;
    readonly text: string;
    readonly exitCode: number;
}

// What the boundary says of a value nothing caught.
export function unhandledReport(thrown: unknown): UnhandledReportInterface {
    if(isBug(thrown) && Error.isError(thrown)) {
        return {
            kind: 'Bug',
            // A bug's stack says where the code went wrong; an error with none gives its name and message, as its
            // stack's first line would.
            text: `bug: ${thrown.stack ?? `${thrown.name}: ${thrown.message}`}`,
            exitCode: BugExitCode,
        };
    }
    return { kind: 'Failure', text: errorMessage(thrown), exitCode: FailureExitCode };
}

// The events the boundary listens on, this process's own unless a test hands its own.
export interface ProgramBugBoundaryEventsInterface {
    readonly on: (event: 'uncaughtException' | 'unhandledRejection', listener: (thrown: unknown) => void) => unknown;
    readonly off: (event: 'uncaughtException' | 'unhandledRejection', listener: (thrown: unknown) => void) => unknown;
}

export interface ProgramBugBoundaryOptionsInterface {
    readonly events?: ProgramBugBoundaryEventsInterface;
    // Where the report is written, standard error unless a test hands its own.
    readonly write?: (text: string) => void;
    // How the program ends, endProgram unless a test hands its own.
    readonly end?: (exitCode: number) => Promise<void>;
}

// Writes a line to standard error.
function writeToStandardError(text: string): void {
    process.stderr.write(`${text}\n`);
}

/*
 * Holds this program to the boundary: every uncaught error or rejection is reported and ends the program, through
 * endProgram, with the code its kind says. Only the first ends it; one that comes while the program is ending is
 * reported and goes no further. Answers a function that lets the boundary go, for a test.
 */
export function installProgramBugBoundary(options: ProgramBugBoundaryOptionsInterface = {}): () => void {
    const events = options.events ?? process;
    const write = options.write ?? writeToStandardError;
    const end =
        options.end ??
        function(exitCode: number): Promise<void> {
            return endProgram(exitCode);
        };
    let ending = false;
    const heard = function(thrown: unknown): void {
        const report = unhandledReport(thrown);
        write(report.text);
        if(ending) {
            return;
        }
        ending = true;
        void end(report.exitCode);
    };
    events.on('uncaughtException', heard);
    events.on('unhandledRejection', heard);
    return function() {
        events.off('uncaughtException', heard);
        events.off('unhandledRejection', heard);
    };
}
