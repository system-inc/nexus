/*
 * Where code reads the time and schedules work to run later. The clock is a capability: code that waits or reads the
 * time asks currentClock(), the clock runWithClock handed the work, or the entered environment's (see
 * environment/Environment.ts), SystemClock in each one so far, outside every run, rather than calling Date.now and
 * setTimeout itself. So a test case that asks for it runs on its manual clock,
 * which moves only when the case moves it, and a test can still hand a clock to one call, and nothing is patched.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';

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

// The longest delay one timer holds: a longer one setTimeout runs at once, as JavaScript's timers keep a delay in 32
// signed bits.
const timerMillisecondsMost = 2_147_483_647;

// The timers a clock schedules on: the platform's setTimeout and clearTimeout, or a test's stand-in. What a timer is
// differs by platform: an object with unref in Node, a number in a browser.
export interface ClockTimersInterface<Timer> {
    readonly setTimeout: (work: () => void, delayInMilliseconds: number) => Timer;
    readonly clearTimeout: (timer: Timer) => void;
}

// The platform's own timers.
const platformTimers: ClockTimersInterface<ReturnType<typeof setTimeout>> = {
    setTimeout: function(work, delayInMilliseconds) {
        return setTimeout(work, delayInMilliseconds);
    },
    clearTimeout: function(timer) {
        clearTimeout(timer);
    },
};

// Lets a timer stop holding the process open where it can: Node's timers have unref, and a browser's, a number, have
// no process to hold and nothing to let go.
function unrefWhereItCan(timer: unknown): void {
    const unref: unknown = typeof timer === 'object' && timer !== null ? Reflect.get(timer, 'unref') : undefined;
    if(typeof unref === 'function') {
        Reflect.apply(unref, timer, []);
    }
}

/*
 * Runs work after delayInMilliseconds on timers, the platform's unless a test hands its own, a delay past the longest
 * one timer holds chained across several. Each timer holds the process open while it waits unless holdsProcess is
 * false, which lets the process end first where the platform has a process to hold.
 */
export function scheduleOnTimers<Timer = ReturnType<typeof setTimeout>>(
    work: () => void,
    delayInMilliseconds: number,
    holdsProcess: boolean,
    timers?: ClockTimersInterface<Timer>,
): ClockTimerInterface {
    if(timers === undefined) {
        return scheduleOnTimers(work, delayInMilliseconds, holdsProcess, platformTimers);
    }
    let timer: Timer | undefined;
    const wait = function(left: number): void {
        timer = timers.setTimeout(
            function() {
                if(left > timerMillisecondsMost) {
                    wait(left - timerMillisecondsMost);
                    return;
                }
                work();
            },
            Math.min(left, timerMillisecondsMost),
        );
        if(!holdsProcess) {
            unrefWhereItCan(timer);
        }
    };
    wait(delayInMilliseconds);
    return {
        cancel: function() {
            // A timer is made as this is scheduled, so one is always there to clear.
            if(timer !== undefined) {
                timers.clearTimeout(timer);
            }
        },
    };
}

// The machine's own clock: Date.now, performance.now and setTimeout, whose waiting work holds the process open until it
// runs.
export const SystemClock: ClockInterface = {
    nowInMilliseconds: function() {
        return Date.now();
    },
    elapsedInMilliseconds: function() {
        return performance.now();
    },
    schedule: function(work, delayInMilliseconds) {
        return scheduleOnTimers(work, delayInMilliseconds, true);
    },
};

// The machine's own clock, whose waiting work doesn't hold the process open: a wait on it ends with the process if
// nothing else keeps the process running.
export const UnheldSystemClock: ClockInterface = {
    nowInMilliseconds: function() {
        return Date.now();
    },
    elapsedInMilliseconds: function() {
        return performance.now();
    },
    schedule: function(work, delayInMilliseconds) {
        return scheduleOnTimers(work, delayInMilliseconds, false);
    },
};

const clocks = defineCapability<ClockInterface>(
    'Clock',
    function(environment) {
        return environment.clock;
    },
    // The native default stays until every entry enters an environment (#4pqzaac).
    function() {
        return SystemClock;
    },
);

// The clock this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentClock(): ClockInterface {
    return clocks.current();
}

/*
 * The clock a wait is timed on that holds the process open only as holdsProcess says: the clock in effect, or, when
 * that is the machine's own and the wait holds no process, UnheldSystemClock, whose timers let the process end first.
 */
export function currentClockForWait(holdsProcess: boolean): ClockInterface {
    const clock = currentClock();
    return clock === SystemClock && !holdsProcess ? UnheldSystemClock : clock;
}

// Runs work, and everything it awaits or schedules, on clock, answering what work answers.
export function runWithClock<Result>(clock: ClockInterface, work: () => Result): Result {
    return runWithEnvironment({ clock }, work);
}

// The time now on the clock in effect, as a Date, for code that read `new Date()`.
export function currentDate(): Date {
    return new Date(currentClock().nowInMilliseconds());
}
