/*
 * Where code reads the time and schedules work to run later. The clock is a capability, and Clock is how code reaches
 * it: code that waits or reads the time calls Clock.nowInMilliseconds(), Clock.schedule(work, delay) and the rest,
 * which ask currentClock(), the clock runWithClock handed the work, or the entered environment's (see
 * environment/Environment.ts), ClockNativeAdapter (time/clock/ClockNativeAdapter.ts) in each one so far, outside every run, rather
 * than calling Date.now and setTimeout itself. So a test case that asks for it runs on its manual clock, which moves
 * only when the case moves it, and a test can still hand a clock to one call, and nothing is patched.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { ClockNativeAdapter, ClockNativeUnheldAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';

// A piece of work a clock will run later, which the caller may still cancel.
export interface ClockTimerInterface {
    // Stops the work from running. Cancelling work that already ran, or was already cancelled, does nothing.
    readonly cancel: () => void;
}

export interface ClockAdapterInterface {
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

const clocks = defineCapability<ClockAdapterInterface>('Clock', function(environment) {
    return environment.clock;
});

// The clock this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentClock(): ClockAdapterInterface {
    return clocks.currentAdapter();
}

/*
 * The clock a wait is timed on that holds the process open only as holdsProcess says: the clock in effect, or, when
 * that is the machine's own and the wait holds no process, ClockNativeUnheldAdapter, whose timers let the process end first.
 */
export function currentClockForWait(holdsProcess: boolean): ClockAdapterInterface {
    const clock = currentClock();
    return clock === ClockNativeAdapter && !holdsProcess ? ClockNativeUnheldAdapter : clock;
}

// How Clock.scheduleRepeating runs its work.
export interface ScheduleRepeatingOptionsInterface {
    // Where the runs are timed. Absent is the clock in effect; a test passes a clock it moves by hand.
    readonly clock?: ClockAdapterInterface;
    // Whether the waiting between runs keeps the process running. Absent is true, as setInterval does; false lets the
    // process end between runs when nothing else holds it, for a heartbeat or a poll that should never be why a command
    // lingers. A clock a test passes holds nothing either way.
    readonly holdsProcess?: boolean;
}

/*
 * Runs work every intervalInMilliseconds until cancelled, as setInterval does, on the clock in effect. Each run is
 * scheduled as the one before it starts, so the cadence holds however long the work takes, and an interval under one
 * millisecond is one, as setInterval's is, so a clock a test advances never runs the work forever at one instant.
 */
function scheduleRepeating(
    work: () => void,
    intervalInMilliseconds: number,
    options: ScheduleRepeatingOptionsInterface = {},
): ClockTimerInterface {
    const clock = options.clock ?? currentClockForWait(options.holdsProcess !== false);
    const everyInMilliseconds =
        Number.isFinite(intervalInMilliseconds) && intervalInMilliseconds >= 1 ? intervalInMilliseconds : 1;
    let timer: ClockTimerInterface | undefined;
    let cancelled = false;
    const scheduleNext = function(): void {
        timer = clock.schedule(function() {
            if(cancelled) {
                return;
            }
            scheduleNext();
            work();
        }, everyInMilliseconds);
    };
    scheduleNext();
    return {
        cancel: function() {
            cancelled = true;
            timer?.cancel();
        },
    };
}

// Runs work, and everything it awaits or schedules, on clock, answering what work answers.
export function runWithClock<Result>(clock: ClockAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ clock }, work);
}

// The time now on the clock in effect, as a Date, for code that read `new Date()`.
function currentDate(): Date {
    return new Date(currentClock().nowInMilliseconds());
}

// How Clock.schedule runs its work.
export interface ClockScheduleOptionsInterface {
    // Whether the wait keeps the process running until the work runs. Absent is true, as setTimeout does; false lets
    // the process end first when nothing else holds it, for a timeout or a retry's pause.
    readonly holdsProcess?: boolean;
}

// The clock as callers reach it: the clock in effect's own readings and schedule, and the vocabulary built on them.
export interface ClockInterface extends ClockAdapterInterface {
    readonly schedule: (
        work: () => void,
        delayInMilliseconds: number,
        options?: ClockScheduleOptionsInterface,
    ) => ClockTimerInterface;
    readonly scheduleRepeating: typeof scheduleRepeating;
    readonly nowAsDate: typeof currentDate;
}

/**
 * The Clock capability: Clock.nowInMilliseconds(), Clock.schedule(work, delay), Clock.scheduleRepeating(work, interval)
 * and Clock.nowAsDate(), each on the clock in effect.
 *
 * @example
 * const timer = Clock.schedule(flush, 25);
 */
export const Clock: ClockInterface = {
    nowInMilliseconds: function() {
        return currentClock().nowInMilliseconds();
    },
    elapsedInMilliseconds: function() {
        return currentClock().elapsedInMilliseconds();
    },
    schedule: function(work, delayInMilliseconds, options = {}) {
        return currentClockForWait(options.holdsProcess !== false).schedule(work, delayInMilliseconds);
    },
    scheduleRepeating,
    nowAsDate: currentDate,
};
