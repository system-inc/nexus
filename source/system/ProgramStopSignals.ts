/*
 * Stopping when asked: a program that installs the stop signals answers `SIGTERM` and `SIGINT` by running every stop
 * hook it registered with onProgramStop, at once, and ending through endProgram (ProgramEnding.ts) once they have all
 * settled or the deadline has passed, whichever is first. A hook closes what only it knows how to close, a server, a
 * database, a lease; the ending then stops the children the program holds and flushes its output.
 *
 * The program ends with the code a shell reports for a process a signal ended, 128 and the signal's number: 130 for
 * `SIGINT`, 143 for `SIGTERM`. A second signal while the hooks run ends it at once with that code, for a person who
 * pressed Ctrl-C twice because the first stop is stuck.
 */

// Dependencies - Nexus
import { reportIfBug } from '@nexus/source/errors/Bug';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { endProgram } from '@nexus/source/system/ProgramEnding';
import type { PosixSignalType } from '@nexus/source/system/posix/Posix';
import { Posix } from '@nexus/source/system/posix/Posix';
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

// Registers hook to run when the program is asked to stop, and answers a function that takes it back.
export function onProgramStop(hook: ProgramStopHookType): () => void {
    stopHooks.add(hook);
    return function() {
        stopHooks.delete(hook);
    };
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
 * Answers `SIGTERM` and `SIGINT` from here on: the hooks run within the deadline, then the program ends. Answers a
 * function that lets the signals go, for a test.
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
    let stopping = false;
    const heard = function(signal: ProgramStopSignalType): void {
        if(stopping) {
            void end(programStopSignalExitCode(signal));
            return;
        }
        stopping = true;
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
        void Promise.race([hooksRan, deadlinePassed.promise]).then(function() {
            // Cancelled once the hooks are done, so the deadline holds nothing open past them.
            deadline.cancel();
            return end(programStopSignalExitCode(signal));
        });
    };
    signals.on('SIGINT', heard);
    signals.on('SIGTERM', heard);
    return function() {
        signals.off('SIGINT', heard);
        signals.off('SIGTERM', heard);
    };
}
