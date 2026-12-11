// Holds the simulated clock to jumping straight to the next scheduled work, breaking ties by its seed, and running each
// piece of work in the context it was scheduled from.

// Dependencies - Nexus
import { AsynchronousContext } from '@nexus/source/coordination/AsynchronousContext';
import { Assert } from '@nexus/source/errors/Assert';
import { RandomSeededAdapter } from '@nexus/source/security/random/RandomSeededAdapter';
import { Test } from '@nexus/source/testing/Test';
import { ClockSimulatedAdapter } from '@nexus/source/time/clock/ClockSimulatedAdapter';

const startAtInMilliseconds = Date.UTC(2031, 4, 17, 9, 30);

// The order eight pieces of work scheduled for the same moment run in, on a clock breaking ties from seed.
function tiedOrder(seed: number): number[] {
    const clock = new ClockSimulatedAdapter(new RandomSeededAdapter(seed), startAtInMilliseconds);
    const ran: number[] = [];
    for(let index = 0; index < 8; index++) {
        clock.schedule(function() {
            ran.push(index);
        }, 100);
    }
    while(clock.step() !== undefined) {
        // Each step runs one piece of work.
    }
    return ran;
}

Test.group('a simulated clock', function() {
    Test.case('jumps its elapsed and wall time together to each piece of work, earliest first', function() {
        const clock = new ClockSimulatedAdapter(new RandomSeededAdapter(1), startAtInMilliseconds);
        const ranAt: [string, number, number][] = [];
        clock.schedule(function() {
            ranAt.push(['late', clock.elapsedInMilliseconds(), clock.nowInMilliseconds()]);
        }, 3_600_000);
        clock.schedule(function() {
            ranAt.push(['early', clock.elapsedInMilliseconds(), clock.nowInMilliseconds()]);
        }, 250);
        Assert.equal(clock.nextDueInMilliseconds(), 250);
        Assert.equal(clock.step(), 250);
        Assert.equal(clock.step(), 3_600_000);
        Assert.equal(ranAt, [
            ['early', 250, startAtInMilliseconds + 250],
            ['late', 3_600_000, startAtInMilliseconds + 3_600_000],
        ]);
    });

    Test.case('answers no step when no work waits, and leaves out work cancelled', function() {
        const clock = new ClockSimulatedAdapter(new RandomSeededAdapter(1), 0);
        Assert.equal(clock.step(), undefined);
        let ran = false;
        const timer = clock.schedule(function() {
            ran = true;
        }, 10);
        Assert.equal(clock.pendingCount(), 1);
        timer.cancel();
        Assert.equal(clock.pendingCount(), 0);
        Assert.equal(clock.nextDueInMilliseconds(), undefined);
        Assert.equal(clock.step(), undefined);
        Assert.false(ran);
        Assert.equal(clock.elapsedInMilliseconds(), 0, 'a cancelled timer moves the clock nowhere');
    });

    Test.case('runs work scheduled with no delay, or a bad one, at the time it is', function() {
        const clock = new ClockSimulatedAdapter(new RandomSeededAdapter(1), 0);
        clock.schedule(function() {
            // Scheduled to move the clock before the others run.
        }, 40);
        clock.step();
        const ranAt: number[] = [];
        for(const delay of [0, -5, Number.NaN]) {
            clock.schedule(function() {
                ranAt.push(clock.elapsedInMilliseconds());
            }, delay);
        }
        while(clock.step() !== undefined) {
            // Each step runs one piece of work.
        }
        Assert.equal(ranAt, [40, 40, 40]);
    });

    Test.case('breaks ties between work due at once by its seed, the same way for the same seed', function() {
        Assert.equal(tiedOrder(7), tiedOrder(7));
        const orders = new Set(
            [1, 2, 3, 4, 5].map(function(seed) {
                return tiedOrder(seed).join(',');
            }),
        );
        Assert.atLeast(orders.size, 2, 'five seeds order eight ties more than one way');
        Assert.true(
            [...orders].some(function(order) {
                return order !== '0,1,2,3,4,5,6,7';
            }),
            'some seed runs ties out of the order they were scheduled in',
        );
    });

    Test.case('runs each piece of work in the asynchronous context it was scheduled from', function() {
        const clock = new ClockSimulatedAdapter(new RandomSeededAdapter(1), 0);
        const context = new AsynchronousContext<string>();
        let seen: string | undefined;
        context.run('scheduled inside', function() {
            clock.schedule(function() {
                seen = context.get();
            }, 5);
        });
        clock.step();
        Assert.equal(seen, 'scheduled inside');
    });

    Test.case('refuses to start at a time that is not finite', function() {
        Assert.throws(
            function() {
                return new ClockSimulatedAdapter(new RandomSeededAdapter(1), Number.NaN);
            },
            { name: 'RangeError' },
        );
    });
});
