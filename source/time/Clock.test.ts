// Holds the Clock capability to answering the clock the work was handed, and the machine's own outside every run.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { Clock, currentClock, runWithClock } from '@nexus/source/time/Clock';
import { startOfToday } from '@nexus/source/time/TimeMath';
import { ClockNativeAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';

// Waits on the machine's own clock, so the awaits a handed clock must carry through are real ones.
function realDelay(milliseconds: number): Promise<void> {
    return new Promise(function(resolve) {
        ClockNativeAdapter.schedule(resolve, milliseconds);
    });
}

Test.group('currentClock', function() {
    Test.case("answers the machine's own outside every run", function() {
        Assert.same(currentClock(), ClockNativeAdapter);
    });

    Test.case('answers the clock the work was handed, through its awaits', async function(testContext) {
        const clock = testContext.clock;
        clock.startAt(Date.UTC(2026, 11, 8, 12));

        const seen = await runWithClock(clock, async function() {
            await realDelay(1);
            return { clock: currentClock(), date: Clock.nowAsDate().toISOString(), today: startOfToday() };
        });

        Assert.same(seen.clock, clock);
        Assert.equal(seen.date, '2026-12-08T12:00:00.000Z');
        // Today on the handed clock, in the machine's zone, starts on the day noon UTC falls on there.
        const noon = new Date(Date.UTC(2026, 11, 8, 12));
        Assert.equal(seen.today.getTime(), new Date(noon.getFullYear(), noon.getMonth(), noon.getDate()).getTime());
    });
});

Test.group('Clock.scheduleRepeating', function() {
    Test.case('runs work every interval on the clock in effect until cancelled', function(testContext) {
        const clock = testContext.clock;
        const ranAtInMilliseconds: number[] = [];

        const timer = runWithClock(clock, function() {
            return Clock.scheduleRepeating(function() {
                ranAtInMilliseconds.push(clock.elapsedInMilliseconds());
            }, 100);
        });
        clock.advance(350);
        timer.cancel();
        clock.advance(1_000);

        Assert.equal(ranAtInMilliseconds, [100, 200, 300]);
    });

    Test.case('runs no more once a run cancels it', function(testContext) {
        const clock = testContext.clock;
        let runs = 0;

        const timer = Clock.scheduleRepeating(
            function() {
                runs++;
                if(runs === 2) {
                    timer.cancel();
                }
            },
            50,
            { clock },
        );
        clock.advance(1_000);

        Assert.equal(runs, 2);
    });

    Test.case(
        'runs an interval under one millisecond every millisecond, never forever at one instant',
        function(testContext) {
            const clock = testContext.clock;
            let runs = 0;

            const timer = Clock.scheduleRepeating(
                function() {
                    runs++;
                },
                0,
                { clock },
            );
            clock.advance(5);
            timer.cancel();

            Assert.equal(runs, 5);
        },
    );
});
