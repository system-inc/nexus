/*
 * Where code reads the time and schedules work to run later. The clock is a capability: code that waits or reads the
 * time asks currentClock(), the clock runWithClock handed the work, or the entered environment's (see
 * environment/Environment.ts), NativeClock (time/clock/NativeClock.ts) in each one so far, outside every run, rather
 * than calling Date.now and setTimeout itself. So a test case that asks for it runs on its manual clock, which moves
 * only when the case moves it, and a test can still hand a clock to one call, and nothing is patched.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { NativeClock, UnheldNativeClock } from '@nexus/source/time/clock/NativeClock';

// A piece of work a clock will run later, which the caller may still cancel.
export interface ClockTimerInterface {
    // Stops the work from running. Cancelling work that already ran, or was already cancelled, does nothing.
    readonly cancel: () => void;
}

export interface ClockInterface {
    // The time, in milliseconds since the Unix epoch, as Date.now answers it. It answers what time it is, for a
    // timestamp, a date or a schedule a person reads, and it jumps when the machine sets its time, so it doesn't
    // measure how long something took.
    readonly nowInMilliseconds: () => number;
    // Milliseconds since a start of the clock's own choosing, which never move backward. It answers how long has
    // passed, for a deadline, a timeout, a backoff or a duration: it stays apart from nowInMilliseconds so that the
    // machine setting its time, a change for daylight saving or a wake from sleep can't fire a deadline early or hold it
    // off forever.
    readonly elapsedInMilliseconds: () => number;
    // Runs work once, after at least delayInMilliseconds.
    readonly schedule: (work: () => void, delayInMilliseconds: number) => ClockTimerInterface;
}

const clocks = defineCapability<ClockInterface>('Clock', function(environment) {
    return environment.clock;
});

// The clock this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentClock(): ClockInterface {
    return clocks.current();
}

/*
 * The clock a wait is timed on that holds the process open only as holdsProcess says: the clock in effect, or, when
 * that is the machine's own and the wait holds no process, UnheldNativeClock, whose timers let the process end first.
 */
export function currentClockForWait(holdsProcess: boolean): ClockInterface {
    const clock = currentClock();
    return clock === NativeClock && !holdsProcess ? UnheldNativeClock : clock;
}

// Runs work, and everything it awaits or schedules, on clock, answering what work answers.
export function runWithClock<Result>(clock: ClockInterface, work: () => Result): Result {
    return runWithEnvironment({ clock }, work);
}

// The time now on the clock in effect, as a Date, for code that read `new Date()`.
export function currentDate(): Date {
    return new Date(currentClock().nowInMilliseconds());
}
