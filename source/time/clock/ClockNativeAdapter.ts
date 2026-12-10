/*
 * The machine's own clock: Date.now, performance.now and the platform's setTimeout, which every environment so far
 * hands the Clock capability (see environment/environments/). Code reads the time through currentClock() in
 * time/Clock.ts, never through these, so a test's manual clock or a simulation reaches it.
 */

// Dependencies - Nexus
import type { ClockAdapterInterface } from '@nexus/source/time/Clock';
import type { ClockTimersInterface } from '@nexus/source/time/clock/clock-native-adapter/ClockTimers';
import { scheduleOnTimers } from '@nexus/source/time/clock/clock-native-adapter/ClockTimers';

// The platform's own timers.
export const ClockNativeTimers: ClockTimersInterface<ReturnType<typeof setTimeout>> = {
    setTimeout: function(work, delayInMilliseconds) {
        return setTimeout(work, delayInMilliseconds);
    },
    clearTimeout: function(timer) {
        clearTimeout(timer);
    },
};

// The machine's own clock, whose waiting work holds the process open until it runs.
export const ClockNativeAdapter: ClockAdapterInterface = {
    nowInMilliseconds: function() {
        return Date.now();
    },
    elapsedInMilliseconds: function() {
        return performance.now();
    },
    schedule: function(work, delayInMilliseconds) {
        return scheduleOnTimers(work, delayInMilliseconds, true, ClockNativeTimers);
    },
};

// The machine's own clock, whose waiting work doesn't hold the process open: a wait on it ends with the process if
// nothing else keeps the process running.
export const ClockNativeUnheldAdapter: ClockAdapterInterface = {
    nowInMilliseconds: function() {
        return Date.now();
    },
    elapsedInMilliseconds: function() {
        return performance.now();
    },
    schedule: function(work, delayInMilliseconds) {
        return scheduleOnTimers(work, delayInMilliseconds, false, ClockNativeTimers);
    },
};
