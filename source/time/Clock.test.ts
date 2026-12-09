// Holds the machine's clock to running work after its delay, a delay past the longest one timer holds included.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';
import {
    currentClock,
    currentDate,
    runWithClock,
    scheduleOnTimers,
    SystemClock,
    UnheldSystemClock,
} from '@nexus/source/time/Clock';
import { startOfToday } from '@nexus/source/time/TimeMath';

// The module under test, by its path, for a child to import.
const clockModule = Path.join(import.meta.dirname, 'Clock.ts');

// Runs a child that schedules work a minute off on the clock named, and answers what it wrote before it ended, or how
// it failed. The run's own bound stops a child that waits the minute out.
function scheduleInChild(clock: 'SystemClock' | 'UnheldSystemClock', delayInMilliseconds: number): string {
    const script =
        `import { ${clock} } from ${encodeJson(clockModule)};\n` +
        "process.on('exit', () => process.stdout.write('ended'));\n" +
        `${clock}.schedule(() => process.stdout.write('ran '), ${String(delayInMilliseconds)});\n`;
    const result = Program.run(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', script], {
        timeoutInMilliseconds: 30_000,
    });
    Assert.succeeded(result);
    return result.standardOutput;
}

function realDelay(milliseconds: number): Promise<void> {
    return new Promise(function(resolve) {
        setTimeout(resolve, milliseconds);
    });
}

Test.group('SystemClock', function() {
    Test.case('runs work once its delay has passed', async function() {
        let ran = false;
        SystemClock.schedule(function() {
            ran = true;
        }, 5);
        await realDelay(40);
        Assert.true(ran);
    });

    Test.case(
        'holds work whose delay is past the longest one timer holds, rather than running it at once',
        async function() {
            let ran = false;
            const timer = SystemClock.schedule(function() {
                ran = true;
            }, 2_147_483_647 + 1000);
            await realDelay(40);
            timer.cancel();
            Assert.false(ran);
        },
    );

    Test.case('runs nothing it was told to cancel', async function() {
        let ran = false;
        SystemClock.schedule(function() {
            ran = true;
        }, 5).cancel();
        await realDelay(40);
        Assert.false(ran);
    });

    Test.case('reads the time as Date.now does', function() {
        Assert.near(SystemClock.nowInMilliseconds(), Date.now(), 1000);
    });

    Test.case('reads elapsed time as performance.now does, never backward', function() {
        const firstInMilliseconds = SystemClock.elapsedInMilliseconds();
        Assert.near(firstInMilliseconds, performance.now(), 1000);
        Assert.true(UnheldSystemClock.elapsedInMilliseconds() >= firstInMilliseconds);
    });
});

Test.group('currentClock', function() {
    Test.case("answers the machine's own outside every run", function() {
        Assert.same(currentClock(), SystemClock);
    });

    Test.case('answers the clock the work was handed, through its awaits', async function(testContext) {
        const clock = testContext.clock;
        clock.startAt(Date.UTC(2026, 11, 8, 12));

        const seen = await runWithClock(clock, async function() {
            await realDelay(1);
            return { clock: currentClock(), date: currentDate().toISOString(), today: startOfToday() };
        });

        Assert.same(seen.clock, clock);
        Assert.equal(seen.date, '2026-12-08T12:00:00.000Z');
        // Today on the handed clock, in the machine's zone, starts on the day noon UTC falls on there.
        const noon = new Date(Date.UTC(2026, 11, 8, 12));
        Assert.equal(seen.today.getTime(), new Date(noon.getFullYear(), noon.getMonth(), noon.getDate()).getTime());
    });
});

Test.group('UnheldSystemClock', function() {
    Test.case('lets the process end before its work runs', function() {
        // A delay past the longest one timer holds is chained, and the chain holds nothing either.
        Assert.equal(scheduleInChild('UnheldSystemClock', 60_000), 'ended');
        Assert.equal(scheduleInChild('UnheldSystemClock', 2_147_483_647 + 1000), 'ended');
    });

    Test.case('runs work when something else holds the process past its delay', function() {
        // SystemClock's later work holds the process, so the unheld work, due first, still runs.
        const script =
            `import { SystemClock, UnheldSystemClock } from ${encodeJson(clockModule)};\n` +
            "UnheldSystemClock.schedule(() => process.stdout.write('unheld '), 5);\n" +
            "SystemClock.schedule(() => process.stdout.write('held'), 100);\n";
        const result = Program.run(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', script], {
            timeoutInMilliseconds: 30_000,
        });

        Assert.succeeded(result);
        Assert.equal(result.standardOutput, 'unheld held');
    });

    Test.case('runs nothing it was told to cancel', async function() {
        let ran = false;
        UnheldSystemClock.schedule(function() {
            ran = true;
        }, 5).cancel();
        await realDelay(40);
        Assert.false(ran);
    });
});

Test.group('SystemClock holding the process', function() {
    Test.case('holds the process until its work runs', function() {
        Assert.equal(scheduleInChild('SystemClock', 50), 'ran ended');
    });
});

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
