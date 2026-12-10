// Holds the manual clock to moving only when it is moved, its elapsed time only forward, and to running scheduled work
// at its time.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('a manual clock', function() {
    Test.case('starts at the epoch and moves only when advanced', function(testContext) {
        const clock = testContext.clock;
        Assert.equal(clock.nowInMilliseconds(), 0);
        clock.advance(1500);
        Assert.equal(clock.nowInMilliseconds(), 1500);
    });

    Test.case('moves its time and its elapsed time together when advanced', function(testContext) {
        const clock = testContext.clock;
        clock.startAt(Date.UTC(2026, 11, 9));
        Assert.equal(clock.elapsedInMilliseconds(), 0);
        clock.advance(250);
        Assert.equal(clock.nowInMilliseconds(), Date.UTC(2026, 11, 9) + 250);
        Assert.equal(clock.elapsedInMilliseconds(), 250);
    });

    Test.case(
        'jumps its time either way without moving elapsed time or running work, as a machine sets its clock',
        function(testContext) {
            const clock = testContext.clock;
            clock.startAt(Date.UTC(2026, 11, 9));
            const ranInMilliseconds: number[] = [];
            clock.schedule(function() {
                ranInMilliseconds.push(clock.elapsedInMilliseconds());
            }, 1_000);
            clock.advance(400);
            clock.jumpWallTime(-3_600_000);
            Assert.equal(clock.nowInMilliseconds(), Date.UTC(2026, 11, 9) + 400 - 3_600_000);
            Assert.equal(clock.elapsedInMilliseconds(), 400, 'a jump backward leaves elapsed time where it was');
            clock.jumpWallTime(7_200_000);
            Assert.equal(clock.elapsedInMilliseconds(), 400, 'a jump forward leaves elapsed time where it was');
            Assert.equal(ranInMilliseconds, [], 'work waits on elapsed time, which no jump moves');
            // Work falls due on elapsed time, so it runs a second after it was scheduled whatever the jumps did.
            clock.advance(600);
            Assert.equal(ranInMilliseconds, [1_000]);
            Assert.equal(clock.nowInMilliseconds(), Date.UTC(2026, 11, 9) + 1_000 + 3_600_000);
            for(const step of [Number.NaN, Number.NEGATIVE_INFINITY]) {
                Assert.throws(
                    function() {
                        clock.jumpWallTime(step);
                    },
                    { name: 'RangeError' },
                    String(step),
                );
            }
        },
    );

    Test.case('starts where it is told, only before it has moved or held work', function(testContext) {
        testContext.clock.startAt(Date.UTC(2026, 11, 5));
        Assert.equal(testContext.clock.nowInMilliseconds(), Date.UTC(2026, 11, 5));
        testContext.clock.advance(1);
        Assert.throws(
            function() {
                testContext.clock.startAt(0);
            },
            { message: 'a manual clock starts at a time only before it has moved or held any work' },
        );
    });

    Test.case('refuses to run backward or by a step that is not a number', function(testContext) {
        const clock = testContext.clock;
        clock.startAt(10);
        for(const step of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
            Assert.throws(
                function() {
                    clock.advance(step);
                },
                { name: 'RangeError' },
                String(step),
            );
        }
        Assert.equal(clock.nowInMilliseconds(), 10);
    });

    Test.case('runs scheduled work when it falls due, earliest first, each at its own time', function(testContext) {
        const clock = testContext.clock;
        const ran: [string, number][] = [];
        clock.schedule(function() {
            ran.push(['late', clock.nowInMilliseconds()]);
        }, 30);
        clock.schedule(function() {
            ran.push(['early', clock.nowInMilliseconds()]);
            // Work scheduled while advancing runs too, when it falls due inside the step.
            clock.schedule(function() {
                ran.push(['chained', clock.nowInMilliseconds()]);
            }, 5);
        }, 10);
        clock.advance(9);
        Assert.equal(ran, []);
        clock.advance(21);
        Assert.equal(ran, [
            ['early', 10],
            ['chained', 15],
            ['late', 30],
        ]);
        Assert.equal(clock.nowInMilliseconds(), 30);
        Assert.equal(clock.pendingCount(), 0);
    });

    Test.case(
        'runs work due at the same time in the order it was scheduled, and never cancelled work',
        function(testContext) {
            const clock = testContext.clock;
            const ran: string[] = [];
            clock.schedule(function() {
                ran.push('first');
            }, 10);
            const cancelled = clock.schedule(function() {
                ran.push('cancelled');
            }, 10);
            clock.schedule(function() {
                ran.push('second');
            }, 10);
            cancelled.cancel();
            Assert.equal(clock.pendingCount(), 2);
            clock.advance(10);
            Assert.equal(ran, ['first', 'second']);
        },
    );

    Test.case(
        'advanceAsynchronously lets a settled promise continue before the clock moves on',
        async function(testContext) {
            const clock = testContext.clock;
            const ran: number[] = [];
            const waited = new Promise<void>(function(resolve) {
                clock.schedule(resolve, 10);
            });
            void waited.then(function() {
                ran.push(clock.nowInMilliseconds());
                clock.schedule(function() {
                    ran.push(clock.nowInMilliseconds());
                }, 10);
            });
            await clock.advanceAsynchronously(25);
            Assert.equal(ran, [10, 20]);
        },
    );
});
