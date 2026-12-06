// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { PromiseBarrier } from '@nexus/source/coordination/PromiseBarrier';
import { nextEventLoopTurn } from '@nexus/source/coordination/testing/NextEventLoopTurn';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('PromiseBarrier', function() {
    Test.group('constructor', function() {
        Test.case('creates empty barrier', function() {
            const barrier = new PromiseBarrier();
            Assert.equal(barrier.size, 0);
        });
    });

    Test.group('size property', function() {
        Test.case('returns current number of promises', function() {
            const barrier = new PromiseBarrier();
            Assert.equal(barrier.size, 0);

            barrier.add(Promise.resolve(1));
            Assert.equal(barrier.size, 1);

            barrier.add(Promise.resolve(2));
            Assert.equal(barrier.size, 2);
        });

        Test.case('decreases after promises settle', async function() {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve(1));
            barrier.add(Promise.resolve(2));
            Assert.equal(barrier.size, 2);

            await nextEventLoopTurn();
            Assert.equal(barrier.size, 0);
        });
    });

    Test.group('add method', function() {
        Test.case('adds resolved promise', async function() {
            const barrier = new PromiseBarrier();
            const promise = Promise.resolve('test');

            barrier.add(promise);
            Assert.equal(barrier.size, 1);

            await nextEventLoopTurn();
            Assert.equal(barrier.size, 0);
        });

        Test.case('adds rejected promise', async function() {
            const barrier = new PromiseBarrier();

            // Create a promise that's already rejected and catch it
            const promise = Promise.reject(new Error('test error')).catch(noOperation);

            barrier.add(promise);
            Assert.equal(barrier.size, 1);

            // Wait for promise to settle
            await promise;
            Assert.equal(barrier.size, 0);
        });

        Test.case('adds pending promise', async function() {
            const barrier = new PromiseBarrier();
            // `withResolvers` hands back the promise and its resolve function together, so the test
            // can settle it from the outside without wrapping a `new Promise` callback
            const { promise, resolve: resolvePromise } = Promise.withResolvers<string>();

            barrier.add(promise);
            Assert.equal(barrier.size, 1);

            await nextEventLoopTurn();
            Assert.equal(barrier.size, 1); // Still pending

            resolvePromise('resolved');
            await nextEventLoopTurn();
            Assert.equal(barrier.size, 0);
        });

        Test.case('throws error when adding after wait has resolved', async function() {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve(1));
            await barrier.wait();

            Assert.throws(
                function() {
                    barrier.add(Promise.resolve(2));
                },
                { message: /Cannot add promises after wait\(\) has resolved/u },
            );
        });

        Test.case('handles multiple promise types', async function() {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve('string'));
            barrier.add(Promise.resolve(42));
            barrier.add(Promise.resolve(true));
            barrier.add(Promise.resolve({ key: 'value' }));

            Assert.equal(barrier.size, 4);

            await nextEventLoopTurn();
            Assert.equal(barrier.size, 0);
        });
    });

    Test.group('wait method', function() {
        Test.case('resolves immediately when no promises added', async function() {
            const barrier = new PromiseBarrier();

            // Immediately: the wait settles before the event loop has turned once.
            const first = await Promise.race([
                barrier.wait().then(function() {
                    return 'resolved';
                }),
                nextEventLoopTurn().then(function() {
                    return 'still waiting';
                }),
            ]);

            Assert.equal(first, 'resolved');
        });

        Test.case('resolves when all promises settle', async function() {
            const barrier = new PromiseBarrier();

            const { promise: promise1, resolve: resolve1 } = Promise.withResolvers<string>();
            const { promise: promise2, resolve: resolve2 } = Promise.withResolvers<number>();

            barrier.add(promise1);
            barrier.add(promise2);

            let waitResolved = false;
            const waitPromise = barrier.wait().then(function() {
                waitResolved = true;
            });

            await nextEventLoopTurn();
            Assert.equal(waitResolved, false);

            resolve1('test');
            await nextEventLoopTurn();
            Assert.equal(waitResolved, false);

            resolve2(42);
            await waitPromise;
            Assert.equal(waitResolved, true);
        });

        Test.case('resolves when promises reject', async function() {
            const barrier = new PromiseBarrier();

            const { promise: pendingPromise1, reject: reject1 } = Promise.withResolvers<string>();
            const { promise: pendingPromise2, reject: reject2 } = Promise.withResolvers<number>();

            const promise1 = pendingPromise1.catch(noOperation);
            const promise2 = pendingPromise2.catch(noOperation);

            barrier.add(promise1);
            barrier.add(promise2);

            let waitResolved = false;
            const waitPromise = barrier.wait().then(function() {
                waitResolved = true;
            });

            await nextEventLoopTurn();
            Assert.equal(waitResolved, false);

            reject1(new Error('error1'));
            await nextEventLoopTurn();
            Assert.equal(waitResolved, false);

            reject2(new Error('error2'));
            await waitPromise;
            Assert.equal(waitResolved, true);
        });

        Test.case('resolves with mixed resolved and rejected promises', async function() {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve('success'));
            barrier.add(Promise.reject(new Error('failure')).catch(noOperation));

            let waitResolved = false;
            await barrier.wait().then(function() {
                waitResolved = true;
            });

            Assert.equal(waitResolved, true);
        });

        Test.case('handles promises added after wait is called', async function() {
            const barrier = new PromiseBarrier();

            const { promise: promise1, resolve: resolve1 } = Promise.withResolvers<string>();

            barrier.add(promise1);

            let waitResolved = false;
            const waitPromise = barrier.wait().then(function() {
                waitResolved = true;
            });

            // Add another promise while waiting
            const { promise: promise2, resolve: resolve2 } = Promise.withResolvers<number>();
            barrier.add(promise2);

            resolve1('test');
            await nextEventLoopTurn();
            Assert.equal(waitResolved, false);

            resolve2(42);
            await waitPromise;
            Assert.equal(waitResolved, true);
        });

        Test.case('is callable multiple times', async function() {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve(1));
            barrier.add(Promise.resolve(2));

            await barrier.wait();

            // Should resolve immediately on subsequent calls: before the event loop has turned once
            const first = await Promise.race([
                barrier.wait().then(function() {
                    return 'resolved';
                }),
                nextEventLoopTurn().then(function() {
                    return 'still waiting';
                }),
            ]);

            Assert.equal(first, 'resolved');
        });
    });

    Test.group('integration scenarios', function() {
        Test.case('coordinates multiple async operations', async function() {
            const barrier = new PromiseBarrier();
            const results: string[] = [];

            const operation1 = async function() {
                await nextEventLoopTurn();
                results.push('op1');
            };

            const operation2 = async function() {
                await nextEventLoopTurn();
                results.push('op2');
            };

            const operation3 = async function() {
                await nextEventLoopTurn();
                results.push('op3');
            };

            barrier.add(operation1());
            barrier.add(operation2());
            barrier.add(operation3());

            await barrier.wait();

            Assert.count(results, 3);
            Assert.contains(results, 'op1');
            Assert.contains(results, 'op2');
            Assert.contains(results, 'op3');
        });

        Test.case('handles dynamic promise addition', async function() {
            const barrier = new PromiseBarrier();
            const results: number[] = [];

            // Add initial promises
            barrier.add(
                Promise.resolve(1).then(function(value) {
                    results.push(value);
                }),
            );
            barrier.add(
                Promise.resolve(2).then(function(value) {
                    results.push(value);
                }),
            );

            // Add more promises synchronously to avoid race conditions
            barrier.add(
                Promise.resolve(3).then(function(value) {
                    results.push(value);
                }),
            );
            barrier.add(
                Promise.resolve(4).then(function(value) {
                    results.push(value);
                }),
            );

            await barrier.wait();

            Assert.count(results, 4);
            Assert.contains(results, 1);
            Assert.contains(results, 2);
            Assert.contains(results, 3);
            Assert.contains(results, 4);
        });

        Test.case('works with different promise types and timings', async function(testContext) {
            const clock = testContext.clock;
            const barrier = new PromiseBarrier();

            // Fast resolving promise
            barrier.add(Promise.resolve('fast'));

            // Slow resolving promise
            barrier.add(
                new Promise(function(resolve) {
                    clock.schedule(function() {
                        resolve('slow');
                    }, 50);
                }),
            );

            // Rejecting promise
            barrier.add(Promise.reject(new Error('rejected')).catch(noOperation));

            // Promise that resolves after rejection
            barrier.add(
                new Promise(function(resolve) {
                    clock.schedule(function() {
                        resolve('after-reject');
                    }, 25);
                }),
            );

            // Advance the clock to resolve all promises
            clock.advance(50);

            await barrier.wait();

            Assert.equal(barrier.size, 0);
        });
    });

    Test.group('edge cases', function() {
        Test.case('handles empty barrier wait', async function() {
            const barrier = new PromiseBarrier();

            let resolved = false;
            await barrier.wait().then(function() {
                resolved = true;
            });

            Assert.equal(resolved, true);
        });

        Test.case('handles promises that resolve synchronously', async function() {
            const barrier = new PromiseBarrier();

            // Create promises that resolve synchronously
            const promise1 = Promise.resolve(1);
            const promise2 = Promise.resolve(2);

            barrier.add(promise1);
            barrier.add(promise2);

            await barrier.wait();

            Assert.equal(barrier.size, 0);
        });

        Test.case('handles large number of promises', async function() {
            const barrier = new PromiseBarrier();

            // Add many promises
            for(let promiseIndex = 0; promiseIndex < 1000; promiseIndex++) {
                barrier.add(Promise.resolve(promiseIndex));
            }

            Assert.equal(barrier.size, 1000);

            await barrier.wait();

            Assert.equal(barrier.size, 0);
        });

        Test.case('handles promise addition race condition', async function() {
            const barrier = new PromiseBarrier();

            const { promise: promise1, resolve: resolve1 } = Promise.withResolvers<string>();

            barrier.add(promise1);

            const waitPromise = barrier.wait();

            // Resolve the promise and add a new one almost simultaneously
            resolve1('test');

            try {
                barrier.add(Promise.resolve('new'));
            }
            catch(error) {
                // This might throw if the barrier settled between resolve and add
                Assert.instanceOf(error, Error);
                Assert.equal(error.message, 'Cannot add promises after wait() has resolved');
            }

            await waitPromise;
        });

        Test.case('maintains settled state correctly', async function() {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve(1));
            await barrier.wait();

            // Barrier should be settled
            Assert.throws(function() {
                barrier.add(Promise.resolve(2));
            });

            // Multiple wait calls should still work
            await barrier.wait();
            await barrier.wait();
        });
    });
});
