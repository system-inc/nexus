/*
 * POSIX, the operating system interface macOS and Linux speak: its signals, the named messages one process sends
 * another, and errno, the named reasons a system call failed. POSIX fixes the names and what each one means but leaves
 * many of the numbers to each system (`SIGUSR1` is 30 on macOS and 10 on Linux), so a number is asked of the system the
 * program runs on, through this capability.
 *
 * POSIX is a capability. A POSIX host's environment holds it (NodeEnvironment on macOS and Linux); a browser, a
 * Cloudflare Worker or Windows holds none, and asking there refuses by name. A test or a simulation hands in another
 * system's numbers with runWithPosix, so code that encodes an exit status is held to Linux's numbers on a Mac.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';

// The signal names a child process can report, including extensions such as Darwin's `SIGINFO`.
export type PosixSignalType = NodeJS.Signals;

export interface PosixAdapterInterface {
    // The number this system gives signal, as a wait status encodes it and an exit status of 128 and it reports it.
    readonly signalNumber: (signal: PosixSignalType) => number;
    // The name this system gives errno errorNumber, the positive number a system call reported, as 'ENOENT' for 2.
    readonly errorName: (errorNumber: number) => string;
}

const posixes = defineCapability<PosixAdapterInterface>('Posix', function(environment) {
    return environment.posix;
});

// The POSIX numbering this work was handed, the innermost when runs are nested, or the entered environment's.
export function currentPosix(): PosixAdapterInterface {
    return posixes.currentAdapter();
}

// Runs work, and everything it awaits or schedules, with posix's numbering, answering what work answers.
export function runWithPosix<Result>(posix: PosixAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ posix }, work);
}

// Posix as callers reach it: the same members its adapter fills.
export type PosixInterface = PosixAdapterInterface;

// Posix as callers reach it: each call asks the POSIX numbering in effect.
export const Posix: PosixInterface = {
    signalNumber: function(signal) {
        return currentPosix().signalNumber(signal);
    },
    errorName: function(errorNumber) {
        return currentPosix().errorName(errorNumber);
    },
};
