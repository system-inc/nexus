/*
 * Runs work later on timers handed in: the platform's for ClockNativeAdapter, or a test's stand-in. It reaches no clock of
 * its own, so Clock.ts and ClockNativeAdapter.ts both build on it without importing each other.
 */

// Dependencies - Nexus
import type { ClockTimerInterface } from '@nexus/source/time/Clock';

// The longest delay one timer holds: a longer one setTimeout runs at once, as JavaScript's timers keep a delay in 32
// signed bits.
const timerMillisecondsMost = 2_147_483_647;

// The timers a clock schedules on: the platform's setTimeout and clearTimeout, or a test's stand-in. What a timer is
// differs by platform: an object with unref in Node, a number in a browser.
export interface ClockTimersInterface<Timer> {
    readonly setTimeout: (work: () => void, delayInMilliseconds: number) => Timer;
    readonly clearTimeout: (timer: Timer) => void;
}

// Lets a timer stop holding the process open where it can: Node's timers have unref, and a browser's, a number, have
// no process to hold and nothing to let go.
function unrefWhereItCan(timer: unknown): void {
    const unref: unknown = typeof timer === 'object' && timer !== null ? Reflect.get(timer, 'unref') : undefined;
    if(typeof unref === 'function') {
        Reflect.apply(unref, timer, []);
    }
}

/*
 * Runs work after delayInMilliseconds on timers, a delay past the longest one timer holds chained across several. Each
 * timer holds the process open while it waits unless holdsProcess is false, which lets the process end first where
 * the platform has a process to hold.
 */
export function scheduleOnTimers<Timer>(
    work: () => void,
    delayInMilliseconds: number,
    holdsProcess: boolean,
    timers: ClockTimersInterface<Timer>,
): ClockTimerInterface {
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
