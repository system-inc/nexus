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

// The machine's own clock: Date.now and setTimeout, a delay past the longest one timer holds chained across several.
export const SystemClock: ClockInterface = {
    now: function() {
        return Date.now();
    },
    schedule: function(work, delayInMilliseconds) {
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
        };
        wait(delayInMilliseconds);
        return {
            cancel: function() {
                clearTimeout(timer);
            },
        };
    },
};
