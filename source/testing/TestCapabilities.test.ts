/*
 * Checks that a case asking for its manual clock or its seeded random runs on them, as the clock and the random in
 * effect, with its per-case hooks and its afterTest work, in a group, at once with others, and as a table's row, and
 * that a case asking for neither runs on the machine's clock and the platform's random.
 */

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import type { RandomAdapterInterface } from '@nexus/source/security/Random';
import { currentRandom, Random } from '@nexus/source/security/Random';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';
import { RandomSeededAdapter } from '@nexus/source/security/random/RandomSeededAdapter';
import { Test } from '@nexus/source/testing/Test';
import type { ClockAdapterInterface } from '@nexus/source/time/Clock';
import { Clock, currentClock } from '@nexus/source/time/Clock';
import { ClockNativeAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';

// What the hooks of the sequential groups saw last, read by the case after.
interface SeenInterface {
    clock?: ClockAdapterInterface;
    random?: RandomAdapterInterface;
}

const seenBeforeEach: SeenInterface = {};
const seenAfterEach: SeenInterface = {};
const seenAfterTest: SeenInterface = {};
// The clock and random the last case that asked for them ran on, for the case after to hold its hooks to.
const askedByLastCase: SeenInterface = {};
// Every clock a hook of the groups below saw, which a case that ran at once with others finds its own among.
const clocksSeenBeforeEach = new Set<ClockAdapterInterface>();

Test.group('a case asking for its manual clock', function() {
    Test.beforeEach(function() {
        seenBeforeEach.clock = currentClock();
    });

    Test.afterEach(function() {
        seenAfterEach.clock = currentClock();
    });

    Test.case('runs its body and its hooks on it', { manualClock: true }, function(testContext) {
        Assert.same(currentClock(), testContext.clock);
        Assert.same(seenBeforeEach.clock, testContext.clock);
        Assert.equal(Clock.nowAsDate().getTime(), 0);
        testContext.afterTest(function() {
            seenAfterTest.clock = currentClock();
        });
        askedByLastCase.clock = testContext.clock;
    });

    Test.case("left the last case's afterEach and afterTest work on its clock, and runs on the machine's", function() {
        Assert.same(seenAfterEach.clock, askedByLastCase.clock);
        Assert.same(seenAfterTest.clock, askedByLastCase.clock);
        Assert.same(seenBeforeEach.clock, ClockNativeAdapter);
        Assert.same(currentClock(), ClockNativeAdapter);
    });

    Test.case('waits only as the case moves the clock', { manualClock: true }, async function(testContext) {
        let settled = false;
        const waiting = delay(60_000).then(function() {
            settled = true;
        });

        await testContext.clock.advanceAsynchronously(59_999);
        Assert.false(settled);
        await testContext.clock.advanceAsynchronously(1);
        await waiting;

        Assert.true(settled);
        Assert.equal(Clock.nowInMilliseconds(), 60_000);
    });
});

Test.group('a case asking for its seeded random', function() {
    Test.beforeEach(function() {
        seenBeforeEach.random = currentRandom();
    });

    Test.case(
        'draws through every capability from its seed, its hooks too',
        { seededRandom: true },
        function(testContext) {
            Assert.same(currentRandom(), testContext.random);
            Assert.same(seenBeforeEach.random, testContext.random);
            const drawn = [Random.hex(8), Random.uuid(), Random.integerBelow(1_000)];
            const again = new RandomSeededAdapter(testContext.random.seed);

            Assert.equal(drawn, [
                Random.hex(8, again.fillBytes),
                Random.uuid(again.fillBytes),
                Random.integerBelow(1_000, again.fillWords),
            ]);
            Assert.true(testContext.drewRandom());
        },
    );

    Test.case("draws from the platform's source when it asks for nothing", function(testContext) {
        Assert.same(currentRandom(), RandomNativeAdapter);
        Assert.same(seenBeforeEach.random, RandomNativeAdapter);
        Random.hex(8);
        Assert.false(testContext.drewRandom());
    });
});

Test.group('cases asking for their clocks at once with others', function() {
    Test.beforeEach(function() {
        clocksSeenBeforeEach.add(currentClock());
    });

    Test.case(
        'runs its hooks on its clock after the sequential cases',
        { concurrent: true, manualClock: true },
        function(testContext) {
            Assert.same(currentClock(), testContext.clock);
            Assert.true(clocksSeenBeforeEach.has(testContext.clock));
        },
    );

    Test.group('a concurrent group', { concurrent: true }, function() {
        Test.case('runs its hooks on its own clock', { manualClock: true }, function(testContext) {
            Assert.same(currentClock(), testContext.clock);
            Assert.true(clocksSeenBeforeEach.has(testContext.clock));
        });

        Test.case('runs its hooks on its own clock too', { manualClock: true }, function(testContext) {
            Assert.same(currentClock(), testContext.clock);
            Assert.true(clocksSeenBeforeEach.has(testContext.clock));
        });
    });

    Test.table(
        'runs each row and its hooks on the row clock',
        { manualClock: true, seededRandom: true },
        [{ name: 'first row' }, { name: 'second row' }],
        function(testContext) {
            Assert.same(currentClock(), testContext.clock);
            Assert.same(currentRandom(), testContext.random);
            Assert.true(clocksSeenBeforeEach.has(testContext.clock));
        },
    );
});
