// Holds scheduleOnTimers to running work on the timers it is handed, whatever a timer is on that platform.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { scheduleOnTimers } from '@nexus/source/time/clock/clock-native-adapter/ClockTimers';

Test.group('scheduleOnTimers', function() {
    Test.case("schedules on timers that answer a number with no unref, as a browser's do", function() {
        // A browser's timers, by hand: each set answers a number, and running one is the case's own call.
        const waiting = new Map<number, () => void>();
        let nextTimer = 1;
        const browserTimers = {
            setTimeout: function(work: () => void): number {
                waiting.set(nextTimer, work);
                return nextTimer++;
            },
            clearTimeout: function(timer: number): void {
                waiting.delete(timer);
            },
        };
        const ran: string[] = [];

        scheduleOnTimers(
            function() {
                ran.push('unheld');
            },
            5,
            false,
            browserTimers,
        );
        const cancelled = scheduleOnTimers(
            function() {
                ran.push('cancelled');
            },
            5,
            false,
            browserTimers,
        );
        cancelled.cancel();
        for(const work of waiting.values()) {
            work();
        }

        Assert.equal(ran, ['unheld']);
    });
});
