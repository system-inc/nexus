/*
 * The machine's own clock: Date.now, performance.now and the platform's setTimeout, which every environment so far
 * hands the Clock capability (see environment/environments/). Code reads the time through currentClock() in
 * time/Clock.ts, never through these, so a test's manual clock or a simulation reaches it.
 */

// Dependencies - Nexus
import type { ClockInterface } from '@nexus/source/time/Clock';
import type { ClockTimersInterface } from '@nexus/source/time/clock/ClockTimers';
import { scheduleOnTimers } from '@nexus/source/time/clock/ClockTimers';

// The platform's own timers.
export const NativeClockTimers: ClockTimersInterface<ReturnType<typeof setTimeout>> = {
    setTimeout: function(work, delayInMilliseconds) {
        return setTimeout(work, delayInMilliseconds);
    },
    clearTimeout: function(timer) {
        clearTimeout(timer);
    },
};

// The machine's own clock, whose waiting work holds the process open until it runs.
export const NativeClock: ClockInterface = {
    nowInMilliseconds: function() {
        return Date.now();
    },
    elapsedInMilliseconds: function() {
        return performance.now();
    },
    schedule: function(work, delayInMilliseconds) {
        return scheduleOnTimers(work, delayInMilliseconds, true, NativeClockTimers);
    },
};

// The machine's own clock, whose waiting work doesn't hold the process open: a wait on it ends with the process if
// nothing else keeps the process running.
export const UnheldNativeClock: ClockInterface = {
    nowInMilliseconds: function() {
        return Date.now();
    },
    elapsedInMilliseconds: function() {
        return performance.now();
    },
    schedule: function(work, delayInMilliseconds) {
        return scheduleOnTimers(work, delayInMilliseconds, false, NativeClockTimers);
    },
};
