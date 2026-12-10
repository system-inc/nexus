/*
 * Stopping when asked: a program that installs the stop signals answers `SIGTERM` and `SIGINT` by running every stop
 * hook it registered with onProgramStop, at once, and ending through endProgram (ProgramEnding.ts) once they have all
 * settled or the deadline has passed, whichever is first. A hook closes what only it knows how to close, a server, a
 * database, a lease; the ending then stops the children the program holds and flushes its output.
 *
 * The program ends with the code a shell reports for a process a signal ended, 128 and the signal's number: 130 for
 * `SIGINT`, 143 for `SIGTERM`. A second signal while the hooks run ends it at once with that code, for a person who
 * pressed Ctrl-C twice because the first stop is stuck.
 *
 * A program answers the stop signals only once it has something to stop, since answering them means Ctrl-C waits for
 * JavaScript to get a turn, and a program stuck in a synchronous loop would no longer die on it. Two things install
 * them, once per process: a stop hook registered with onProgramStop, and, in a command line that armed itself with
 * armProgramStopSignalsForHeldChildren, the first child it holds. A program with neither keeps Node's own answer, which
 * ends it at once. In the test environment the test runner owns the process's signals, so neither installs them.
 */

// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { enteredEnvironment } from '@nexus/source/environment/Environment';
import { reportIfBug } from '@nexus/source/errors/Bug';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import type { PosixSignalType } from '@nexus/source/system/Posix';
import { Posix } from '@nexus/source/system/Posix';
import type { HeldChildrenInterface } from '@nexus/source/system/ProgramEnding';
import { endProgram, ProgramHeldChildren } from '@nexus/source/system/ProgramEnding';
import { currentClock } from '@nexus/source/time/Clock';

// The signals a program stops on.
export type ProgramStopSignalType = Extract<PosixSignalType, 'SIGINT' | 'SIGTERM'>;

// The code a program a signal ended exits with, as a shell reports it: 128 and the number the system gives the signal.
export function programStopSignalExitCode(signal: ProgramStopSignalType): number {
    return 128 + Posix.signalNumber(signal);
}

// Work a stopping program runs before it ends.
export type ProgramStopHookType = () => void | Promise<void>;

const stopHooks = new Set<ProgramStopHookType>();

// The stop under way in this process, from the first stop signal heard until the program ends.
let stopUnderWay: Promise<void> | undefined;

/*
 * The stop under way, settling once its hooks have run and it has ended the program, or undefined while none is. A
 * command line's own ending waits on it rather than ending the program itself (CommandLineInterface.ts), so the
 * program ends once, with the stop's code.
 */
export function programStopping(): Promise<void> | undefined {
    return stopUnderWay;
}

// The signals the stopping listens on, this process's own unless a test hands its own.
export interface ProgramStopSignalEventsInterface {
    readonly on: (signal: ProgramStopSignalType, listener: (signal: ProgramStopSignalType) => void) => unknown;
    readonly off: (signal: ProgramStopSignalType, listener: (signal: ProgramStopSignalType) => void) => unknown;
}

export interface ProgramStopSignalsOptionsInterface {
    readonly signals?: ProgramStopSignalEventsInterface;
    // The longest the hooks run before the program ends without them.
    readonly deadlineInMilliseconds?: number;
    // Where a hook's failure is written, standard error unless a test hands its own.
    readonly write?: (text: string) => void;
    // How the program ends, endProgram unless a test hands its own.
    readonly end?: (exitCode: number) => Promise<void>;
}

const defaultDeadlineInMilliseconds = 5_000;

// Writes a line to standard error.
function writeToStandardError(text: string): void {
    process.stderr.write(`${text}\n`);
}

// Runs one hook, its failure written rather than thrown, so one hook can't keep the rest or the ending from running.
async function runHook(hook: ProgramStopHookType, write: (text: string) => void): Promise<void> {
    try {
        await hook();
    }
    catch(error) {
        // The program is ending either way and no caller is left to throw to, so a bug is written with its stack.
        if(reportIfBug(error, 'a stop hook', write)) {
            return;
        }
        write(`a stop hook failed: ${errorMessage(error)}`);
    }
}

/*
 * Answers `SIGTERM` and `SIGINT` from here on: the hooks run within the deadline, then the program ends, and
 * programStopping answers the stop meanwhile. Answers a function that lets the signals go and forgets the stop they
 * started, for a test.
 */
export function installProgramStopSignals(options: ProgramStopSignalsOptionsInterface = {}): () => void {
    const signals = options.signals ?? process;
    const deadlineInMilliseconds = options.deadlineInMilliseconds ?? defaultDeadlineInMilliseconds;
    const write = options.write ?? writeToStandardError;
    const end =
        options.end ??
        function(exitCode: number): Promise<void> {
            return endProgram(exitCode);
        };
    let stop: Promise<void> | undefined;
    const heard = function(signal: ProgramStopSignalType): void {
        if(stop !== undefined) {
            void end(programStopSignalExitCode(signal));
            return;
        }
        const hooksRan = Promise.all(
            [...stopHooks].map(function(hook) {
                return runHook(hook, write);
            }),
        );
        const deadlinePassed = Promise.withResolvers<void>();
        const deadline = currentClock().schedule(function() {
            write(`the stop hooks ran past ${String(deadlineInMilliseconds)} ms, so the program ends without them`);
            deadlinePassed.resolve();
        }, deadlineInMilliseconds);
        stop = Promise.race([hooksRan, deadlinePassed.promise]).then(function() {
            // Cancelled once the hooks are done, so the deadline holds nothing open past them.
            deadline.cancel();
            return end(programStopSignalExitCode(signal));
        });
        stopUnderWay = stop;
    };
    signals.on('SIGINT', heard);
    signals.on('SIGTERM', heard);
    return function() {
        signals.off('SIGINT', heard);
        signals.off('SIGTERM', heard);
        if(stop !== undefined && stopUnderWay === stop) {
            stopUnderWay = undefined;
        }
    };
}

// Whether a process answers the stop signals: installed once, by whatever first says the program has something to stop.
export interface ProgramStopSignalsInstallationInterface {
    // Installs the stop signals, unless they are installed already or the test runner owns the process's signals.
    readonly installOnce: () => void;
    // Whether this installation has installed them.
    readonly installed: () => boolean;
}

export interface ProgramStopSignalsInstallationOptionsInterface {
    // What installs them, installProgramStopSignals with its defaults unless a test hands its own.
    readonly install?: () => void;
    // Whether the test runner owns the process's signals, true in the test environment unless a test hands its own.
    readonly testRunnerOwnsSignals?: () => boolean;
}

// Whether the program runs in the test environment, where the test runner owns its signals.
function inTestEnvironment(): boolean {
    return enteredEnvironment()?.name === 'Test';
}

// An installation of its own: the process keeps one, ProgramStopSignalsInstallation, and a test makes another.
export function programStopSignalsInstallation(
    options: ProgramStopSignalsInstallationOptionsInterface = {},
): ProgramStopSignalsInstallationInterface {
    const install =
        options.install ??
        function(): void {
            // Installed for the life of the process, so the function that would let the signals go is never needed.
            installProgramStopSignals();
        };
    const testRunnerOwnsSignals = options.testRunnerOwnsSignals ?? inTestEnvironment;
    let installed = false;
    return {
        installOnce: function() {
            if(installed || testRunnerOwnsSignals()) {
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

// This process's installation.
export const ProgramStopSignalsInstallation = programStopSignalsInstallation();

/*
 * Registers hook to run when the program is asked to stop, and answers a function that takes it back. Registering
 * says the program has something to stop, so the first registration installs the stop signals, through installation,
 * this process's own unless a test hands its own.
 */
export function onProgramStop(
    hook: ProgramStopHookType,
    installation: ProgramStopSignalsInstallationInterface = ProgramStopSignalsInstallation,
): () => void {
    stopHooks.add(hook);
    installation.installOnce();
    return function() {
        stopHooks.delete(hook);
    };
}

// The held children and the installation the arming uses, this process's own unless a test hands its own.
export interface ProgramStopSignalsArmingOptionsInterface {
    readonly children?: HeldChildrenInterface;
    readonly installation?: ProgramStopSignalsInstallationInterface;
}

/*
 * Arms a command line to answer the stop signals once it holds a child: the first child entered into its held children
 * installs them, so Ctrl-C ends the program through endProgram, which stops that child rather than leaving it running.
 * A command line that never holds one keeps Node's own answer. runCommandLineInterface (CommandLineInterface.ts) arms
 * every command line; a server or a test never calls it, so holding a child there installs nothing. Answers a function
 * that disarms it, for a test.
 */
export function armProgramStopSignalsForHeldChildren(
    options: ProgramStopSignalsArmingOptionsInterface = {},
): () => void {
    const children = options.children ?? ProgramHeldChildren;
    const installation = options.installation ?? ProgramStopSignalsInstallation;
    // A child held before the arming, one a module started as it loaded, needs the stop signals as much as a later one.
    if(children.count() > 0) {
        installation.installOnce();
        return noOperation;
    }
    const stopListening = children.onHold(function() {
        // One child is enough to install them, so the arming stops listening once it has.
        stopListening();
        installation.installOnce();
    });
    return stopListening;
}
