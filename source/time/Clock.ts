/*
 * Where code reads the time and schedules work to run later. The clock is a capability: code that waits or reads the
 * time asks currentClock(), the clock runWithClock handed the work, or SystemClock, the machine's own, outside every
 * run, rather than calling Date.now and setTimeout itself. So a test case that asks for it runs on its manual clock,
 * which moves only when the case moves it, and a test can still hand a clock to one call, and nothing is patched.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';

// A piece of work a clock will run later, which the caller may still cancel.
export interface ClockTimerInterface {
    // Stops the work from running. Cancelling work that already ran, or was already cancelled, does nothing.
    readonly cancel: () => void;
}

export interface ClockInterface {
    // The time, in milliseconds since the Unix epoch, as Date.now answers it.
    readonly now: () => number;
    // Runs work once, after at least delayInMilliseconds.
    readonly schedule: (work: () => void, delayInMilliseconds: number) => ClockTimerInterface;
}

// The longest delay one timer holds: a longer one setTimeout runs at once, as JavaScript's timers keep a delay in 32
// signed bits.
const timerMillisecondsMost = 2_147_483_647;

// Runs work after delayInMilliseconds with setTimeout, a delay past the longest one timer holds chained across several.
// Each timer holds the process open while it waits unless holdsProcess is false, which lets the process end first.
function scheduleOnTimers(work: () => void, delayInMilliseconds: number, holdsProcess: boolean): ClockTimerInterface {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = function(left: number): void {
        timer = setTimeout(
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
            timer.unref();
        }
    };
    wait(delayInMilliseconds);
    return {
        cancel: function() {
            clearTimeout(timer);
        },
    };
}

// The machine's own clock: Date.now and setTimeout, whose waiting work holds the process open until it runs.
export const SystemClock: ClockInterface = {
    now: function() {
        return Date.now();
    },
    schedule: function(work, delayInMilliseconds) {
        return scheduleOnTimers(work, delayInMilliseconds, true);
    },
};

// The machine's own clock, whose waiting work doesn't hold the process open: a wait on it ends with the process if
// nothing else keeps the process running.
export const UnheldSystemClock: ClockInterface = {
    now: function() {
        return Date.now();
    },
    schedule: function(work, delayInMilliseconds) {
        return scheduleOnTimers(work, delayInMilliseconds, false);
    },
};

const clocks = defineCapability<ClockInterface>('Clock', function() {
    return SystemClock;
});

// The clock this work was handed, the innermost when runs are nested, or the machine's own outside every run.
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
    return clocks.runWith(clock, work);
}

// The time now on the clock in effect, as a Date, for code that read `new Date()`.
export function currentDate(): Date {
    return new Date(currentClock().now());
}
