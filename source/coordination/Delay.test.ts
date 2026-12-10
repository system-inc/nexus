// Dependencies - Nexus
import { backoff, backoffNext, delay, randomDelay, waitUntil } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';
import type { ClockAdapterInterface, ClockTimerInterface } from '@nexus/source/time/Clock';
import { runWithClock } from '@nexus/source/time/Clock';

// A random source that always answers value, so a jittered or random duration is a fixed function of the arguments.
function randomAnswering(value: number): () => number {
    return function() {
        return value;
    };
}

// A random source that answers values in turn, then 0.5 once they run out.
function randomAnsweringInTurn(values: readonly number[]): () => number {
    let answered = 0;
    return function() {
        return values[answered++] ?? 0.5;
    };
}

// The module under test, by its path, for a child to import.
const delayModule = Path.join(import.meta.dirname, 'Delay.ts');

// The module a child's script imports first, to enter Node's environment as every program does as it starts.
const enterNodeEnvironment = Path.join(import.meta.dirname, '..', 'environment', 'EnterNodeEnvironment.ts');

Test.group('delay', function() {
    Test.case('settles once its time has passed on the clock given in its options', async function(testContext) {
        const clock = testContext.clock;
        let settledAtInMilliseconds: number | undefined;
        const waiting = delay(500, { clock }).then(function() {
            settledAtInMilliseconds = clock.nowInMilliseconds();
        });

        await clock.advanceAsynchronously(499);
        Assert.equal(settledAtInMilliseconds, undefined);
        await clock.advanceAsynchronously(1);
        await waiting;

        Assert.equal(settledAtInMilliseconds, 500);
    });

    Test.case('still takes a clock in place of its options', async function(testContext) {
        const clock = testContext.clock;
        let settledAtInMilliseconds: number | undefined;
        const waiting = delay(10, clock).then(function() {
            settledAtInMilliseconds = clock.nowInMilliseconds();
        });
        await clock.advanceAsynchronously(20);
        await waiting;

        Assert.equal(settledAtInMilliseconds, 10);
    });

    Test.case('settles as soon as its stop is aborted, and lets its timer go', async function(testContext) {
        const clock = testContext.clock;
        const stop = new AbortController();
        let settledAtInMilliseconds: number | undefined;
        const waiting = delay(60_000, { clock, stop: stop.signal }).then(function() {
            settledAtInMilliseconds = clock.nowInMilliseconds();
        });
        await clock.advanceAsynchronously(10);

        stop.abort();
        await waiting;

        Assert.equal(settledAtInMilliseconds, 10);
        Assert.equal(clock.pendingCount(), 0);
    });

    Test.case('settles at once for a stop already aborted, scheduling nothing', async function(testContext) {
        const clock = testContext.clock;

        await delay(60_000, { clock, stop: AbortSignal.abort() });

        Assert.equal(clock.pendingCount(), 0);
    });

    Test.case('settles when its time passes, though its stop is aborted after', async function(testContext) {
        const clock = testContext.clock;
        const stop = new AbortController();
        let settledAtInMilliseconds: number | undefined;
        const waiting = delay(5, { clock, stop: stop.signal }).then(function() {
            settledAtInMilliseconds = clock.nowInMilliseconds();
        });
        await clock.advanceAsynchronously(5);
        stop.abort();
        await waiting;

        Assert.equal(settledAtInMilliseconds, 5);
    });

    Test.case('lets the process end during a wait that does not hold it', function() {
        // A child that waits a minute without holding the process ends at once, before the line after the wait runs. The
        // wait isn't awaited at the top level, where Node would end with 13 for an await it never settled.
        const script =
            `import ${encodeJson(enterNodeEnvironment)};\n` +
            `import { delay } from ${encodeJson(delayModule)};\n` +
            "process.on('exit', () => process.stdout.write('ended'));\n" +
            "void delay(60_000, { holdsProcess: false }).then(() => process.stdout.write('waited'));\n";
        const result = Program.run(
            Process.runtimePath(),
            ['--import', 'tsx', '--input-type=module', '--eval', script],
            {
                timeoutInMilliseconds: 30_000,
            },
        );

        Assert.succeeded(result);
        Assert.equal(result.standardOutput, 'ended');
    });

    Test.case('waits on the clock in effect when handed none', async function(testContext) {
        const clock = testContext.clock;
        let settledAtInMilliseconds: number | undefined;
        const waiting = runWithClock(clock, function() {
            return delay(500, { holdsProcess: false }).then(function() {
                settledAtInMilliseconds = clock.nowInMilliseconds();
            });
        });

        await clock.advanceAsynchronously(499);
        Assert.equal(settledAtInMilliseconds, undefined);
        await clock.advanceAsynchronously(1);
        await waiting;

        Assert.equal(settledAtInMilliseconds, 500);
    });
});

Test.group('backoffNext', function() {
    Test.group('parameter validation', function() {
        Test.case('throws error for attempt number less than 1', function() {
            Assert.throws(() => backoffNext(0), { message: /Attempt number must be at least 1\./u });
            Assert.throws(() => backoffNext(-1), { message: /Attempt number must be at least 1\./u });
        });

        Test.case('throws error when the minimum is greater than the maximum', function() {
            Assert.throws(() => backoffNext(1, { minimumInMilliseconds: 5000, maximumInMilliseconds: 1000 }), {
                message: /Minimum delay must be less than or equal to maximum delay\./u,
            });
        });
    });

    Test.group('exponential backoff calculation', function() {
        Test.case('calculates correct backoff for attempt 1', function() {
            const result = backoffNext(1, { minimumInMilliseconds: 1000, maximumInMilliseconds: 10000, jitter: false });
            Assert.equal(result, 1000);
        });

        Test.case('calculates correct backoff for attempt 2', function() {
            const result = backoffNext(2, { minimumInMilliseconds: 1000, maximumInMilliseconds: 10000, jitter: false });
            Assert.equal(result, 2000);
        });

        Test.case('calculates correct backoff for attempt 3', function() {
            const result = backoffNext(3, { minimumInMilliseconds: 1000, maximumInMilliseconds: 10000, jitter: false });
            Assert.equal(result, 4000);
        });

        Test.case('caps backoff at the maximum', function() {
            const result = backoffNext(10, { minimumInMilliseconds: 1000, maximumInMilliseconds: 5000, jitter: false });
            Assert.equal(result, 5000);
        });
    });

    Test.group('jitter application', function() {
        Test.case('applies jitter when enabled (default)', function() {
            // The random source answers 0.5, so jitter should be 0.5 + 0.5 * 0.5 = 0.75
            // Backoff for attempt 2 is 2000, with jitter: Math.floor(2000 * 0.75) = 1500
            const result = backoffNext(2, {
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 10000,
                random: randomAnswering(0.5),
            });
            Assert.equal(result, 1500);
        });

        Test.case("doesn't apply jitter when disabled", function() {
            const result = backoffNext(2, { minimumInMilliseconds: 1000, maximumInMilliseconds: 10000, jitter: false });
            Assert.equal(result, 2000);
        });

        Test.case('ensures jittered value is at least the minimum', function() {
            // The random source answers 0 (minimum jitter)
            const result = backoffNext(1, {
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 10000,
                random: randomAnswering(0),
            });
            Assert.equal(result, 1000);
        });

        Test.case('ensures jittered value does not exceed the maximum', function() {
            // Test with a scenario where jitter could exceed the maximum
            // Attempt 10 gives 1000 * 2^9 = 512000, capped at 2000, then jittered to Math.floor(2000 * 0.75) = 1500
            const result = backoffNext(10, {
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 2000,
                random: randomAnswering(0.5),
            });
            Assert.equal(result, 1500);
        });
    });

    Test.group('default parameters', function() {
        Test.case('uses default values when not provided', function() {
            const result = backoffNext(1, { random: randomAnswering(0.5) });
            // Default: attempt 1, minimum=1000, maximum=180000
            // Backoff = 1000 * 2^0 = 1000, jittered = Math.floor(1000 * 0.75) = 750, clamped to minimum=1000
            Assert.equal(result, 1000);
        });

        Test.case('uses the default maximum when none is provided', function() {
            const result = backoffNext(1, { minimumInMilliseconds: 2000, random: randomAnswering(0.5) });
            // attempt 1, minimum=2000, maximum=180000 (default)
            // Backoff = 2000 * 2^0 = 2000, jittered = Math.floor(2000 * 0.75) = 1500, clamped to minimum=2000
            Assert.equal(result, 2000);
        });
    });

    Test.group('edge cases', function() {
        Test.case('handles the minimum equal to the maximum', function() {
            const result = backoffNext(5, { minimumInMilliseconds: 1000, maximumInMilliseconds: 1000, jitter: false });
            Assert.equal(result, 1000);
        });

        Test.case('handles very large attempt numbers', function() {
            const result = backoffNext(20, { minimumInMilliseconds: 100, maximumInMilliseconds: 5000, jitter: false });
            Assert.equal(result, 5000);
        });

        Test.case('handles small delay values', function() {
            const result = backoffNext(1, { minimumInMilliseconds: 1, maximumInMilliseconds: 10, jitter: false });
            Assert.equal(result, 1);
        });
    });

    Test.group('randomness verification', function() {
        Test.case('produces different jittered values with different random values', function() {
            // First call with the random source answering 0.2
            const result1 = backoffNext(2, {
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 10000,
                random: randomAnswering(0.2),
            });
            // Backoff = 2000, jitter = 0.5 + 0.2 * 0.5 = 0.6, result = Math.floor(2000 * 0.6) = 1200
            Assert.equal(result1, 1200);

            // Second call with the random source answering 0.8
            const result2 = backoffNext(2, {
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 10000,
                random: randomAnswering(0.8),
            });
            // Backoff = 2000, jitter = 0.5 + 0.8 * 0.5 = 0.9, result = Math.floor(2000 * 0.9) = 1800
            Assert.equal(result2, 1800);
        });
    });
});

Test.group('backoff', function() {
    Test.case('waits exactly the jittered duration its random source chooses', async function(testContext) {
        const clock = testContext.clock;
        let settledAtInMilliseconds: number | undefined;
        const waiting = backoff(2, {
            minimumInMilliseconds: 1000,
            maximumInMilliseconds: 10000,
            random: randomAnswering(0.8),
            clock,
        }).then(function() {
            settledAtInMilliseconds = clock.nowInMilliseconds();
        });
        // Past any wait attempt 2 could choose, so a wait jittered by some other random source settles too.
        await clock.advanceAsynchronously(10000);
        await waiting;
        // Backoff = 2000, jitter = 0.5 + 0.8 * 0.5 = 0.9, wait = Math.floor(2000 * 0.9) = 1800
        Assert.equal(settledAtInMilliseconds, 1800);
    });
});

/*
 * Each wait runs on a manual clock, so its asks fall at exact times. Every test advances the clock past the wait's
 * whole timeout, so a wait that never settled would reject with its timeout rather than leave the file hanging.
 */
Test.group('waitUntil', function() {
    Test.case('resolves with the first truthy value the condition returns', async function(testContext) {
        const clock = testContext.clock;
        let asks = 0;
        const waiting = waitUntil(
            function() {
                asks += 1;
                return asks >= 3 ? `ready after ${asks}` : undefined;
            },
            { intervalInMilliseconds: 1, timeoutInMilliseconds: 100, clock },
        );
        await clock.advanceAsynchronously(100);
        Assert.equal(await waiting, 'ready after 3');
    });

    Test.case('awaits an async condition', async function(testContext) {
        const clock = testContext.clock;
        let asks = 0;
        const waiting = waitUntil(
            async function() {
                asks += 1;
                // A wait of its own, so the condition genuinely settles later than it is called.
                await delay(1, clock);
                return asks >= 2;
            },
            { intervalInMilliseconds: 1, timeoutInMilliseconds: 100, clock },
        );
        await clock.advanceAsynchronously(100);
        Assert.equal(await waiting, true);
    });

    Test.case('rejects on timeout, naming the wait, rather than giving up silently', async function(testContext) {
        const clock = testContext.clock;
        const askedAtInMilliseconds: number[] = [];
        const rejection = Assert.rejects(
            waitUntil(
                function() {
                    askedAtInMilliseconds.push(clock.nowInMilliseconds());
                    return false;
                },
                { timeoutInMilliseconds: 40, intervalInMilliseconds: 5, description: 'the gate to open', clock },
            ),
            { message: /Timed out after 40 ms waiting for the gate to open/u },
        );
        await clock.advanceAsynchronously(40);
        await rejection;
        // It kept asking at every interval and gave up only after its last ask, at the deadline.
        Assert.equal(askedAtInMilliseconds, [0, 5, 10, 15, 20, 25, 30, 35, 40]);
    });

    Test.case('asks once more at the deadline, so a condition true by then is heard', async function(testContext) {
        const clock = testContext.clock;
        const deadlineAtInMilliseconds = clock.nowInMilliseconds() + 30;
        const waiting = waitUntil(
            function() {
                return clock.nowInMilliseconds() >= deadlineAtInMilliseconds;
            },
            { timeoutInMilliseconds: 30, intervalInMilliseconds: 1_000, clock },
        );
        await clock.advanceAsynchronously(30);
        Assert.equal(await waiting, true);
    });

    Test.case('reads the time and waits on the clock in effect when handed none', async function(testContext) {
        const clock = testContext.clock;
        const askedAtInMilliseconds: number[] = [];
        const rejection = Assert.rejects(
            runWithClock(clock, function() {
                return waitUntil(
                    function() {
                        askedAtInMilliseconds.push(clock.nowInMilliseconds());
                        return false;
                    },
                    { timeoutInMilliseconds: 100, intervalInMilliseconds: 40, description: 'nothing' },
                );
            }),
            { message: /Timed out after 100 ms waiting for nothing/u },
        );
        await clock.advanceAsynchronously(100);
        await rejection;
        Assert.equal(askedAtInMilliseconds, [0, 40, 80, 100]);
    });

    Test.case('times out on time though the clock is set back an hour while it waits', async function(testContext) {
        const clock = testContext.clock;
        const askedInMilliseconds: number[] = [];
        let settled = false;
        const rejection = Assert.rejects(
            waitUntil(
                function() {
                    askedInMilliseconds.push(clock.elapsedInMilliseconds());
                    if(askedInMilliseconds.length === 2) {
                        clock.jumpWallTime(-3_600_000);
                    }
                    return false;
                },
                { timeoutInMilliseconds: 100, intervalInMilliseconds: 40, description: 'nothing', clock },
            ),
            { message: /Timed out after 100 ms waiting for nothing/u },
        ).then(function() {
            settled = true;
        });
        await clock.advanceAsynchronously(99);
        Assert.false(settled, 'the deadline has not passed');
        await clock.advanceAsynchronously(1);
        await rejection;
        Assert.equal(askedInMilliseconds, [0, 40, 80, 100]);
    });

    Test.case('rejects with the condition own error when it throws, without asking again', async function(testContext) {
        const clock = testContext.clock;
        let asks = 0;
        const rejection = Assert.rejects(
            waitUntil(
                function() {
                    asks += 1;
                    throw new Error('the condition broke');
                },
                { timeoutInMilliseconds: 1_000, intervalInMilliseconds: 1, clock },
            ),
            { message: /the condition broke/u },
        );
        await clock.advanceAsynchronously(1_000);
        await rejection;
        Assert.equal(asks, 1);
    });
});

// What a clock that never waits saw: the clock itself, and the delay each piece of work was scheduled with.
interface ImmediateClockInterface {
    readonly clock: ClockAdapterInterface;
    // The delay each piece of work was scheduled with, oldest first.
    readonly scheduledDelays: number[];
}

/*
 * A clock that runs each piece of work the moment it is scheduled, keeping the delay it was asked for. Whatever
 * duration `randomDelay` computed is what `delay` hands the clock, so the arithmetic these tests exist to pin is
 * exactly what is asserted, without waiting any of it out.
 */
function immediateClock(): ImmediateClockInterface {
    const scheduledDelays: number[] = [];
    return {
        clock: {
            nowInMilliseconds: function() {
                return 0;
            },
            elapsedInMilliseconds: function() {
                return 0;
            },
            schedule: function(work, delayInMilliseconds): ClockTimerInterface {
                scheduledDelays.push(delayInMilliseconds);
                work();
                return {
                    cancel: function() {
                        // The work already ran, so there is nothing left to cancel.
                    },
                };
            },
        },
        scheduledDelays,
    };
}

Test.group('randomDelay', function() {
    Test.group('default parameters', function() {
        Test.case('uses the default minimum and maximum', async function() {
            const immediate = immediateClock();
            await randomDelay({ clock: immediate.clock, random: randomAnswering(0.5) });

            // Default minimum: 100, maximum: 10000
            // The random source answers 0.5, so duration = 0.5 * (10000 - 100) + 100 = 5050
            Assert.equal(immediate.scheduledDelays, [5050]);
        });

        Test.case('uses the default maximum when only the minimum is provided', async function() {
            const immediate = immediateClock();
            await randomDelay({ minimumInMilliseconds: 200, clock: immediate.clock, random: randomAnswering(0.5) });

            // minimum: 200, maximum: 10000 (default)
            // The random source answers 0.5, so duration = 0.5 * (10000 - 200) + 200 = 5100
            Assert.equal(immediate.scheduledDelays, [5100]);
        });
    });

    Test.group('custom parameters', function() {
        Test.case('uses the provided minimum and maximum', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 2000,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            // minimum: 1000, maximum: 2000
            // The random source answers 0.5, so duration = 0.5 * (2000 - 1000) + 1000 = 1500
            Assert.equal(immediate.scheduledDelays, [1500]);
        });

        Test.case('handles an equal minimum and maximum', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 500,
                maximumInMilliseconds: 500,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            // minimum: 500, maximum: 500
            // The random source answers 0.5, so duration = 0.5 * (500 - 500) + 500 = 500
            Assert.equal(immediate.scheduledDelays, [500]);
        });

        Test.case('handles zero values', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 0,
                maximumInMilliseconds: 1000,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            // minimum: 0, maximum: 1000
            // The random source answers 0.5, so duration = 0.5 * (1000 - 0) + 0 = 500
            Assert.equal(immediate.scheduledDelays, [500]);
        });

        Test.case('handles very small ranges', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 100,
                maximumInMilliseconds: 101,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            // minimum: 100, maximum: 101
            // The random source answers 0.5, so duration = 0.5 * (101 - 100) + 100 = 100.5
            Assert.equal(immediate.scheduledDelays, [100.5]);
        });

        Test.case('handles large values', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 60000,
                maximumInMilliseconds: 120000,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            // minimum: 60000, maximum: 120000
            // The random source answers 0.5, so duration = 0.5 * (120000 - 60000) + 60000 = 90000
            Assert.equal(immediate.scheduledDelays, [90000]);
        });
    });

    Test.group('randomness calculation', function() {
        Test.case('calculates minimum duration when the random source answers 0', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 2000,
                clock: immediate.clock,
                random: randomAnswering(0),
            });

            // duration = 0 * (2000 - 1000) + 1000 = 1000
            Assert.equal(immediate.scheduledDelays, [1000]);
        });

        Test.case('calculates maximum duration when the random source answers close to 1', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 2000,
                clock: immediate.clock,
                random: randomAnswering(0.9999999),
            });

            // duration = 0.9999999 * (2000 - 1000) + 1000 = 1999.9999
            Assert.equal(immediate.scheduledDelays, [1999.9999]);
        });

        Test.case('calculates different durations with different random values', async function() {
            const immediate = immediateClock();

            // First call with the random source answering 0.2
            await randomDelay({
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 2000,
                clock: immediate.clock,
                random: randomAnswering(0.2),
            });
            Assert.equal(immediate.scheduledDelays, [1200]); // 0.2 * 1000 + 1000

            // Second call with the random source answering 0.8
            await randomDelay({
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 2000,
                clock: immediate.clock,
                random: randomAnswering(0.8),
            });
            Assert.equal(immediate.scheduledDelays, [1200, 1800]); // 0.8 * 1000 + 1000
        });

        Test.case('handles fractional results correctly', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 100,
                maximumInMilliseconds: 200,
                clock: immediate.clock,
                random: randomAnswering(0.333),
            });

            // duration = 0.333 * (200 - 100) + 100 = 133.3
            Assert.equal(immediate.scheduledDelays, [133.3]);
        });
    });

    Test.group('parameter validation and edge cases', function() {
        Test.case('handles a negative minimum', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: -100,
                maximumInMilliseconds: 100,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            // The random source answers 0.5, so duration = 0.5 * (100 - (-100)) + (-100) = 0
            Assert.equal(immediate.scheduledDelays, [0]);
        });

        Test.case('handles a minimum greater than the maximum', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 2000,
                maximumInMilliseconds: 1000,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            // This creates a negative range: 0.5 * (1000 - 2000) + 2000 = 1500
            Assert.equal(immediate.scheduledDelays, [1500]);
        });

        Test.case('handles decimal input values', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 100.5,
                maximumInMilliseconds: 200.7,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            // The random source answers 0.5, so duration = 0.5 * (200.7 - 100.5) + 100.5 = 150.6
            Assert.equal(immediate.scheduledDelays, [150.6]);
        });

        Test.case('handles very large numbers', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 1000000,
                maximumInMilliseconds: 2000000,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            // duration = 0.5 * (2000000 - 1000000) + 1000000 = 1500000
            Assert.equal(immediate.scheduledDelays, [1500000]);
        });

        Test.case('handles zero range', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 1000,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            // duration = 0.5 * (1000 - 1000) + 1000 = 1000
            Assert.equal(immediate.scheduledDelays, [1000]);
        });
    });

    Test.group('integration with delay function', function() {
        Test.case('calls delay function once', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 100,
                maximumInMilliseconds: 200,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            Assert.count(immediate.scheduledDelays, 1);
        });

        Test.case('passes calculated duration to delay', async function() {
            const immediate = immediateClock();
            await randomDelay({
                minimumInMilliseconds: 400,
                maximumInMilliseconds: 800,
                clock: immediate.clock,
                random: randomAnswering(0.75),
            });

            // duration = 0.75 * (800 - 400) + 400 = 700
            Assert.equal(immediate.scheduledDelays, [700]);
        });

        Test.case('returns a promise that resolves once the timer fires', async function() {
            /*
             * What `randomDelay` owns is that it hands back something awaitable that settles when
             * the wait is over. What that promise resolves or rejects with is `delay`'s to test.
             */
            const immediate = immediateClock();
            const result = randomDelay({
                minimumInMilliseconds: 100,
                maximumInMilliseconds: 200,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });

            Assert.instanceOf(result, Promise);
            Assert.equal(await Promise.allSettled([result]), [{ status: 'fulfilled', value: undefined }]);
        });
    });

    Test.group('multiple calls', function() {
        Test.case('generates different durations on multiple calls', async function() {
            const immediate = immediateClock();
            const random = randomAnsweringInTurn([0.1, 0.3, 0.7, 0.9]);

            await randomDelay({
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 2000,
                clock: immediate.clock,
                random,
            });
            Assert.equal(immediate.scheduledDelays, [1100]); // 0.1 * 1000 + 1000

            await randomDelay({
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 2000,
                clock: immediate.clock,
                random,
            });
            Assert.equal(immediate.scheduledDelays, [1100, 1300]); // 0.3 * 1000 + 1000

            await randomDelay({
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 2000,
                clock: immediate.clock,
                random,
            });
            Assert.equal(immediate.scheduledDelays, [1100, 1300, 1700]); // 0.7 * 1000 + 1000

            await randomDelay({
                minimumInMilliseconds: 1000,
                maximumInMilliseconds: 2000,
                clock: immediate.clock,
                random,
            });
            Assert.equal(immediate.scheduledDelays, [1100, 1300, 1700, 1900]); // 0.9 * 1000 + 1000
        });

        Test.case('works with concurrent calls', async function() {
            const immediate = immediateClock();
            const random = randomAnsweringInTurn([0.2, 0.8, 0.5]);

            const promises = [
                randomDelay({ minimumInMilliseconds: 100, maximumInMilliseconds: 300, clock: immediate.clock, random }),
                randomDelay({ minimumInMilliseconds: 100, maximumInMilliseconds: 300, clock: immediate.clock, random }),
                randomDelay({ minimumInMilliseconds: 100, maximumInMilliseconds: 300, clock: immediate.clock, random }),
            ];

            await Promise.all(promises);

            // 0.2 * 200 + 100, 0.8 * 200 + 100, 0.5 * 200 + 100
            Assert.equal(immediate.scheduledDelays, [140, 260, 200]);
        });
    });

    Test.group('return value', function() {
        Test.case('returns a promise', function() {
            const immediate = immediateClock();
            const result = randomDelay({
                minimumInMilliseconds: 100,
                maximumInMilliseconds: 200,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });
            Assert.instanceOf(result, Promise);
        });

        Test.case('resolves to undefined', async function() {
            const immediate = immediateClock();
            const result = randomDelay({
                minimumInMilliseconds: 100,
                maximumInMilliseconds: 200,
                clock: immediate.clock,
                random: randomAnswering(0.5),
            });
            Assert.equal(await Promise.allSettled([result]), [{ status: 'fulfilled', value: undefined }]);
        });
    });

    Test.group('real randomness verification', function() {
        /*
         * The real random source for these, but the clock still runs each wait at once: a hundred real sleeps of up to
         * two seconds would take three minutes and prove nothing extra.
         */
        Test.case('produces values within expected range', async function() {
            const immediate = immediateClock();
            const minimum = 1000;
            const maximum = 2000;

            // Make multiple calls with real randomness
            for(let attempt = 0; attempt < 100; attempt++) {
                await randomDelay({
                    minimumInMilliseconds: minimum,
                    maximumInMilliseconds: maximum,
                    clock: immediate.clock,
                });
            }

            // Read the durations back off the clock, which saw every one of them.
            const durations = immediate.scheduledDelays;
            Assert.count(durations, 100);

            // All values should be within range
            for(const duration of durations) {
                Assert.atLeast(duration, minimum);
                Assert.atMost(duration, maximum);
            }

            // Should have some variation (not all the same value)
            const uniqueValues = new Set(durations);
            Assert.true(uniqueValues.size > 10);
        });
    });
});
