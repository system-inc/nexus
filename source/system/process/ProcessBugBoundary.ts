/*
 * The bug boundary: what the process does with an error nothing caught, thrown or rejected. A bug (errors/Bug.ts), the
 * code being wrong, prints with its stack, since where it went wrong is the whole story, and the process ends with
 * BugExitCode. Anything else is a failure, the world saying no, and prints in plain words, its message alone, and the
 * process ends with FailureExitCode. So whoever ran the program, a person, a script or a supervisor, tells the two
 * apart by the exit code without reading what was printed.
 *
 * FailureExitCode is 1, what Node exits with for anything uncaught, so a failure ends as it always has. BugExitCode is
 * 70, the code the BSD sysexits list gives an internal software error (`EX_SOFTWARE`).
 *
 * A refusal (ProcessRefusal.ts), the program saying no once it has written why, is neither: it prints nothing more,
 * since its message is already written, and the process ends with the refusal's own code. Process.exitWithError holds
 * the process to the boundary before it throws one, so a script that refuses outside a command line ends the same.
 */

// Dependencies - Nexus
import { enteredEnvironment } from '@nexus/source/environment/Environment';
import { isBug } from '@nexus/source/errors/Bug';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { Process } from '@nexus/source/system/Process';
import { isProcessRefusal } from '@nexus/source/system/process/ProcessRefusal';

export const FailureExitCode = 1;
export const BugExitCode = 70;

// Which kind of thing went uncaught.
export type UnhandledKindType = 'Bug' | 'Failure' | 'Refusal';

/*
 * What the boundary says of one uncaught value: its kind, the text it prints, and the code the process ends with. A
 * refusal's text is its message, which the refusal wrote before it was thrown, so a boundary prints it for no refusal.
 */
export interface UnhandledReportInterface {
    readonly kind: UnhandledKindType;
    readonly text: string;
    readonly exitCode: number;
}

// What the boundary says of a value nothing caught.
export function unhandledReport(thrown: unknown): UnhandledReportInterface {
    if(isProcessRefusal(thrown)) {
        return { kind: 'Refusal', text: thrown.message, exitCode: thrown.exitCode };
    }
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
export interface ProcessBugBoundaryEventsInterface {
    readonly on: (event: 'uncaughtException' | 'unhandledRejection', listener: (thrown: unknown) => void) => unknown;
    readonly off: (event: 'uncaughtException' | 'unhandledRejection', listener: (thrown: unknown) => void) => unknown;
}

export interface ProcessBugBoundaryOptionsInterface {
    readonly events?: ProcessBugBoundaryEventsInterface;
    // Where the report is written, standard error unless a test hands its own.
    readonly write?: (text: string) => void;
    // How the process ends, Process.end unless a test hands its own.
    readonly end?: (exitCode: number) => Promise<void>;
}

// Writes a line to standard error.
function writeToStandardError(text: string): void {
    process.stderr.write(`${text}\n`);
}

/*
 * Holds this process to the boundary: every uncaught error or rejection is reported and ends the process, through
 * Process.end, with the code its kind says, a refusal ending it with its own code and printing nothing more. Only the
 * first ends it; one that comes while the process is ending is reported and goes no further. Answers a function that
 * lets the boundary go, for a test.
 */
export function installProcessBugBoundary(options: ProcessBugBoundaryOptionsInterface = {}): () => void {
    const events = options.events ?? process;
    const write = options.write ?? writeToStandardError;
    const end =
        options.end ??
        function(exitCode: number): Promise<void> {
            return Process.end(exitCode);
        };
    let ending = false;
    const heard = function(thrown: unknown): void {
        const report = unhandledReport(thrown);
        if(report.kind !== 'Refusal') {
            write(report.text);
        }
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

// Whether a process is held to the boundary: installed once, by whatever first says the process runs as a program.
export interface ProcessBugBoundaryInstallationInterface {
    // Installs the boundary, unless it is installed already or the test runner owns what goes uncaught.
    readonly installOnce: () => void;
    // Whether this installation has installed it.
    readonly installed: () => boolean;
}

export interface ProcessBugBoundaryInstallationOptionsInterface {
    // What installs it, installProcessBugBoundary with its defaults unless a test hands its own.
    readonly install?: () => void;
    // Whether the test runner owns what goes uncaught, true in the test environment unless a test hands its own.
    readonly testRunnerOwnsUncaught?: () => boolean;
}

// Whether the process runs in the test environment, where the test runner reports what goes uncaught as a test's
// failure, and a refusal a test reaches is thrown to the test.
function inTestEnvironment(): boolean {
    return enteredEnvironment()?.name === 'Test';
}

// An installation of its own: the process keeps one, ProcessBugBoundaryInstallation, and a test makes another.
export function processBugBoundaryInstallation(
    options: ProcessBugBoundaryInstallationOptionsInterface = {},
): ProcessBugBoundaryInstallationInterface {
    const install =
        options.install ??
        function(): void {
            // Installed for the life of the process, so the function that would let the boundary go is never needed.
            installProcessBugBoundary();
        };
    const testRunnerOwnsUncaught = options.testRunnerOwnsUncaught ?? inTestEnvironment;
    let installed = false;
    return {
        installOnce: function() {
            if(installed || testRunnerOwnsUncaught()) {
                return;
            }
            installed = true;
            install();
        },
        installed: function() {
            return installed;
        },
    };
}

/*
 * This process's installation, which runCommandLineInterface (CommandLineInterface.ts) and Process.exitWithError both
 * install through, so a command line that refuses is held to the boundary once.
 */
export const ProcessBugBoundaryInstallation = processBugBoundaryInstallation();
