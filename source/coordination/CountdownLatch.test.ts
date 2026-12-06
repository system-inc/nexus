// Dependencies - Nexus
import { arrayFromLength } from '@nexus/source/collections/Array';
import { CountdownLatch } from '@nexus/source/coordination/CountdownLatch';
import { nextEventLoopTurn } from '@nexus/source/coordination/testing/NextEventLoopTurn';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('CountdownLatch', function() {
    Test.group('constructor', function() {
        Test.case('creates latch with initial count', function() {
            const latch = new CountdownLatch(3);
            Assert.equal(latch.getCount(), 3);
        });

        Test.case('creates latch with zero count', function() {
            const latch = new CountdownLatch(0);
            Assert.equal(latch.getCount(), 0);
        });
    });

    Test.group('getCount method', function() {
        Test.case('returns current count', function() {
            const latch = new CountdownLatch(5);
            Assert.equal(latch.getCount(), 5);
        });

        Test.case('returns updated count after countdown', function() {
            const latch = new CountdownLatch(3);

            latch.countDown();
            Assert.equal(latch.getCount(), 2);

            latch.countDown();
            Assert.equal(latch.getCount(), 1);
        });
    });

    Test.group('countDown method', function() {
        Test.case('decrements count', function() {
            const latch = new CountdownLatch(3);

            latch.countDown();
            Assert.equal(latch.getCount(), 2);

            latch.countDown();
            Assert.equal(latch.getCount(), 1);

            latch.countDown();
            Assert.equal(latch.getCount(), 0);
        });

        Test.case('allows count to go below zero', function() {
            const latch = new CountdownLatch(1);

            latch.countDown();
            Assert.equal(latch.getCount(), 0);

            latch.countDown();
            Assert.equal(latch.getCount(), -1);
        });
    });

    Test.group('wait method', function() {
        Test.case('resolves immediately for a zero initial count', async function() {
            const latch = new CountdownLatch(0);
            // A latch of 0 is already satisfied: waiting for zero operations
            // completes at once, rather than hanging forever (would time out).
            Assert.equal(await Promise.allSettled([latch.wait()]), [{ status: 'fulfilled', value: undefined }]);
        });

        Test.case('resolves when count reaches zero', async function() {
            const latch = new CountdownLatch(2);

            let resolved = false;
            const waitPromise = latch.wait().then(function() {
                resolved = true;
            });

            // Should not resolve yet
            await nextEventLoopTurn();
            Assert.equal(resolved, false);

            latch.countDown();
            await nextEventLoopTurn();
            Assert.equal(resolved, false);

            latch.countDown(); // Count reaches zero
            await waitPromise;
            Assert.equal(resolved, true);
        });

        Test.case('resolves multiple waiters when count reaches zero', async function() {
            const latch = new CountdownLatch(1);

            let resolved1 = false;
            let resolved2 = false;
            let resolved3 = false;

            const waitPromise1 = latch.wait().then(function() {
                resolved1 = true;
            });
            const waitPromise2 = latch.wait().then(function() {
                resolved2 = true;
            });
            const waitPromise3 = latch.wait().then(function() {
                resolved3 = true;
            });

            // None should resolve yet
            await nextEventLoopTurn();
            Assert.equal(resolved1, false);
            Assert.equal(resolved2, false);
            Assert.equal(resolved3, false);

            latch.countDown();

            await Promise.all([waitPromise1, waitPromise2, waitPromise3]);

            Assert.equal(resolved1, true);
            Assert.equal(resolved2, true);
            Assert.equal(resolved3, true);
        });

        Test.case('resolves new waiters immediately after count reaches zero', async function() {
            const latch = new CountdownLatch(1);

            latch.countDown(); // Count reaches zero

            let resolved = false;
            await latch.wait().then(function() {
                resolved = true;
            });

            Assert.equal(resolved, true);
        });
    });

    Test.group('integration scenarios', function() {
        Test.case('coordinates multiple async operations', async function() {
            const latch = new CountdownLatch(3);
            const results: string[] = [];

            // Simulate three async operations
            const operation1 = async function() {
                await nextEventLoopTurn();
                results.push('op1');
                latch.countDown();
            };

            const operation2 = async function() {
                await nextEventLoopTurn();
                results.push('op2');
                latch.countDown();
            };

            const operation3 = async function() {
                await nextEventLoopTurn();
                results.push('op3');
                latch.countDown();
            };

            // Start all operations
            const ops = [operation1(), operation2(), operation3()];

            // Wait for all to complete
            await latch.wait();

            // Ensure all operations completed
            await Promise.all(ops);

            Assert.count(results, 3);
            Assert.contains(results, 'op1');
            Assert.contains(results, 'op2');
            Assert.contains(results, 'op3');
            Assert.equal(latch.getCount(), 0);
        });

        Test.case('handles rapid countdown calls', async function() {
            const latch = new CountdownLatch(100);

            let resolved = false;
            const waitPromise = latch.wait().then(function() {
                resolved = true;
            });

            // Rapidly countdown
            for(let countdownIteration = 0; countdownIteration < 100; countdownIteration++) {
                latch.countDown();
            }

            await waitPromise;
            Assert.equal(resolved, true);
            Assert.equal(latch.getCount(), 0);
        });

        Test.case('works with concurrent wait and countdown operations', async function() {
            const latch = new CountdownLatch(5);
            const waitResults: boolean[] = [];

            // Start multiple waiters
            const waiters = arrayFromLength(3, (waiterIndex) =>
                latch.wait().then(function() {
                    waitResults[waiterIndex] = true;
                }),
            );

            // Countdown in a separate async context
            const countdown = async function() {
                for(let countdownIteration = 0; countdownIteration < 5; countdownIteration++) {
                    await nextEventLoopTurn();
                    latch.countDown();
                }
            };

            await Promise.all([...waiters, countdown()]);

            Assert.equal(waitResults, [true, true, true]);
            Assert.equal(latch.getCount(), 0);
        });
    });

    Test.group('edge cases', function() {
        Test.case('handles large initial counts', function() {
            const latch = new CountdownLatch(1000000);
            Assert.equal(latch.getCount(), 1000000);

            for(let countdownIteration = 0; countdownIteration < 1000000; countdownIteration++) {
                latch.countDown();
            }

            Assert.equal(latch.getCount(), 0);
        });

        Test.case('handles negative initial count', function() {
            const latch = new CountdownLatch(-5);
            Assert.equal(latch.getCount(), -5);

            latch.countDown();
            Assert.equal(latch.getCount(), -6);
        });

        Test.case('resolves immediately for a negative initial count', async function() {
            const latch = new CountdownLatch(-1);
            // Already-satisfied (count <= 0) resolves at once rather than
            // hanging. countDown still decrements the raw count as before.
            Assert.equal(await Promise.allSettled([latch.wait()]), [{ status: 'fulfilled', value: undefined }]);

            latch.countDown();
            Assert.equal(latch.getCount(), -2);
        });

        Test.case('maintains state after resolution', async function() {
            const latch = new CountdownLatch(1);

            // Countdown first, then wait
            latch.countDown();
            await latch.wait();

            Assert.equal(latch.getCount(), 0);

            // Additional countdown after resolution
            latch.countDown();
            Assert.equal(latch.getCount(), -1);

            // New waiters should still resolve immediately
            let newWaiterResolved = false;
            await latch.wait().then(function() {
                newWaiterResolved = true;
            });
            Assert.equal(newWaiterResolved, true);
        });
    });

    Test.group('promise behavior', function() {
        Test.case('returns different promise instances for wait calls (async function behavior)', async function() {
            const latch = new CountdownLatch(1);

            const promise1 = latch.wait();
            const promise2 = latch.wait();

            // Since wait() is an async function, each call returns a new promise
            Assert.notSame(promise1, promise2);

            // But both should resolve when latch counts down
            latch.countDown();
            await Promise.all([promise1, promise2]);
        });

        Test.case('creates new promise after latch is resolved and new instance created', async function() {
            const latch1 = new CountdownLatch(1);
            const promise1 = latch1.wait();

            latch1.countDown();
            await promise1;

            const latch2 = new CountdownLatch(1);
            const promise2 = latch2.wait();

            Assert.notSame(promise1, promise2);
        });
    });
});
