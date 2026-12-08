// Where code reads the time and schedules work to run later. Code that waits takes a clock rather than calling
// Date.now and setTimeout itself, so a test can hand it a clock it moves by hand, and nothing has to be patched.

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
