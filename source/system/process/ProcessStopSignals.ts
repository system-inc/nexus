/*
 * Stopping when asked: a process that installs the stop signals answers `SIGTERM` and `SIGINT` by running every stop
 * hook registered with Process.onStop, at once, and ending through Process.end (ProcessEnding.ts) once they have all
 * settled or the deadline has passed, whichever is first. A hook closes what only it knows how to close, a server, a
 * database, a lease; the ending then stops the children the process holds and flushes its output.
 *
 * The process ends with the code a shell reports for a process a signal ended, 128 and the signal's number: 130 for
 * `SIGINT`, 143 for `SIGTERM`. A second signal while the hooks run ends it at once with that code, for a person who
 * pressed Ctrl-C twice because the first stop is stuck.
 *
 * A process answers the stop signals only once it has something to stop, since answering them means Ctrl-C waits for
 * JavaScript to get a turn, and a process stuck in a synchronous loop would no longer die on it. Two things install
 * them, once per process: a stop hook registered with Process.onStop, and, in a command line that armed itself with
 * armProcessStopSignalsForHeldChildren, the first child it holds. A process with neither keeps Node's own answer, which
 * ends it at once. In the test environment the test runner owns the process's signals, so neither installs them.
 */

// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { enteredEnvironment } from '@nexus/source/environment/Environment';
import { reportIfBug } from '@nexus/source/errors/BugReport';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import type { PosixSignalType } from '@nexus/source/system/Posix';
import { Posix } from '@nexus/source/system/Posix';
import { Process } from '@nexus/source/system/Process';
import type { HeldChildrenInterface } from '@nexus/source/system/process/ProcessEnding';
import { ProcessHeldChildren } from '@nexus/source/system/process/ProcessEnding';
import { Clock } from '@nexus/source/time/Clock';

// The signals the process stops on.
export type ProcessStopSignalType = Extract<PosixSignalType, 'SIGINT' | 'SIGTERM'>;

// The code a process a signal ended exits with, as a shell reports it: 128 and the number the system gives the signal.
export function processStopSignalExitCode(signal: ProcessStopSignalType): number {
    return 128 + Posix.signalNumber(signal);
}

// Work a stopping process runs before it ends.
export type ProcessStopHookType = () => void | Promise<void>;

const stopHooks = new Set<ProcessStopHookType>();

// The stop under way in this process, from the first stop signal heard until the process ends.
let stopUnderWay: Promise<void> | undefined;

/*
 * The stop under way, settling once its hooks have run and it has ended the process, or undefined while none is. A
 * command line's own ending waits on it rather than ending the process itself (CommandLineInterface.ts), so the
 * process ends once, with the stop's code. Process.stopping calls this, and code reaches it there.
 */
export function processStopping(): Promise<void> | undefined {
    return stopUnderWay;
}

// The signals the stopping listens on, this process's own unless a test hands its own.
export interface ProcessStopSignalEventsInterface {
    readonly on: (signal: ProcessStopSignalType, listener: (signal: ProcessStopSignalType) => void) => unknown;
    readonly off: (signal: ProcessStopSignalType, listener: (signal: ProcessStopSignalType) => void) => unknown;
}

export interface ProcessStopSignalsOptionsInterface {
    readonly signals?: ProcessStopSignalEventsInterface;
    // The longest the hooks run before the process ends without them.
    readonly deadlineInMilliseconds?: number;
    // Where a hook's failure is written, standard error unless a test hands its own.
    readonly write?: (text: string) => void;
    // How the process ends, Process.end unless a test hands its own.
    readonly end?: (exitCode: number) => Promise<void>;
}

const defaultDeadlineInMilliseconds = 5_000;

// Writes a line to standard error.
function writeToStandardError(text: string): void {
    process.stderr.write(`${text}\n`);
}

// Runs one hook, its failure written rather than thrown, so one hook can't keep the rest or the ending from running.
async function runHook(hook: ProcessStopHookType, write: (text: string) => void): Promise<void> {
    try {
        await hook();
    }
    catch(error) {
        // The process is ending either way and no caller is left to throw to, so a bug is written with its stack.
        if(reportIfBug(error, 'a stop hook', write)) {
            return;
        }
        write(`a stop hook failed: ${errorMessage(error)}`);
    }
}

/*
 * Answers `SIGTERM` and `SIGINT` from here on: the hooks run within the deadline, then the process ends, and
 * Process.stopping answers the stop meanwhile. Answers a function that lets the signals go and forgets the stop they
 * started, for a test.
 */
export function installProcessStopSignals(options: ProcessStopSignalsOptionsInterface = {}): () => void {
    const signals = options.signals ?? process;
    const deadlineInMilliseconds = options.deadlineInMilliseconds ?? defaultDeadlineInMilliseconds;
    const write = options.write ?? writeToStandardError;
    const end =
        options.end ??
        function(exitCode: number): Promise<void> {
            return Process.end(exitCode);
        };
    let stop: Promise<void> | undefined;
    const heard = function(signal: ProcessStopSignalType): void {
        if(stop !== undefined) {
            void end(processStopSignalExitCode(signal));
            return;
        }
        const hooksRan = Promise.all(
            [...stopHooks].map(function(hook) {
                return runHook(hook, write);
            }),
        );
        const deadlinePassed = Promise.withResolvers<void>();
        const deadline = Clock.schedule(function() {
            write(`the stop hooks ran past ${String(deadlineInMilliseconds)} ms, so the process ends without them`);
            deadlinePassed.resolve();
        }, deadlineInMilliseconds);
        stop = Promise.race([hooksRan, deadlinePassed.promise]).then(function() {
            // Cancelled once the hooks are done, so the deadline holds nothing open past them.
            deadline.cancel();
            return end(processStopSignalExitCode(signal));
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

// Whether a process answers the stop signals: installed once, by whatever first says the process has something to stop.
export interface ProcessStopSignalsInstallationInterface {
    // Installs the stop signals, unless they are installed already or the test runner owns the process's signals.
    readonly installOnce: () => void;
    // Whether this installation has installed them.
    readonly installed: () => boolean;
}

export interface ProcessStopSignalsInstallationOptionsInterface {
    // What installs them, installProcessStopSignals with its defaults unless a test hands its own.
    readonly install?: () => void;
    // Whether the test runner owns the process's signals, true in the test environment unless a test hands its own.
    readonly testRunnerOwnsSignals?: () => boolean;
}

// Whether the process runs in the test environment, where the test runner owns its signals.
function inTestEnvironment(): boolean {
    return enteredEnvironment()?.name === 'Test';
}

// An installation of its own: the process keeps one, ProcessStopSignalsInstallation, and a test makes another.
export function processStopSignalsInstallation(
    options: ProcessStopSignalsInstallationOptionsInterface = {},
): ProcessStopSignalsInstallationInterface {
    const install =
        options.install ??
        function(): void {
            // Installed for the life of the process, so the function that would let the signals go is never needed.
            installProcessStopSignals();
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
export const ProcessStopSignalsInstallation = processStopSignalsInstallation();

/*
 * Registers hook to run when the process is asked to stop, and answers a function that takes it back. Registering
 * says the process has something to stop, so the first registration installs the stop signals, through installation,
 * this process's own unless a test hands its own. Process.onStop calls this, and code reaches it there.
 */
export function onProcessStop(
    hook: ProcessStopHookType,
    installation: ProcessStopSignalsInstallationInterface = ProcessStopSignalsInstallation,
): () => void {
    stopHooks.add(hook);
    installation.installOnce();
    return function() {
        stopHooks.delete(hook);
    };
}

// The held children and the installation the arming uses, this process's own unless a test hands its own.
export interface ProcessStopSignalsArmingOptionsInterface {
    readonly children?: HeldChildrenInterface;
    readonly installation?: ProcessStopSignalsInstallationInterface;
}

/*
 * Arms a command line to answer the stop signals once it holds a child: the first child entered into its held children
 * installs them, so Ctrl-C ends the process through Process.end, which stops that child rather than leaving it running.
 * A command line that never holds one keeps Node's own answer. runCommandLineInterface (CommandLineInterface.ts) arms
 * every command line; a server or a test never calls it, so holding a child there installs nothing. Answers a function
 * that disarms it, for a test.
 */
export function armProcessStopSignalsForHeldChildren(
    options: ProcessStopSignalsArmingOptionsInterface = {},
): () => void {
    const children = options.children ?? ProcessHeldChildren;
    const installation = options.installation ?? ProcessStopSignalsInstallation;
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
