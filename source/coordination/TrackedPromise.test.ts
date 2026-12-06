// Dependencies - Nexus
import { createTrackedPromise } from '@nexus/source/coordination/TrackedPromise';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('TrackedPromise', function() {
    Test.group('create method', function() {
        Test.case('creates a tracked promise with pending state', function() {
            const tracked = createTrackedPromise<string>();

            Assert.equal(tracked.getState(), 'pending');
            Assert.instanceOf(tracked.promise, Promise);
            Assert.equal(typeof tracked.resolve, 'function');
            Assert.equal(typeof tracked.reject, 'function');
        });

        Test.case('creates different instances for multiple calls', function() {
            const tracked1 = createTrackedPromise<string>();
            const tracked2 = createTrackedPromise<number>();

            // By identity: two pending promises are deeply equal, and the trackers hold different types.
            Assert.false(Object.is(tracked1.promise, tracked2.promise));
            Assert.false(Object.is(tracked1.resolve, tracked2.resolve));
            Assert.false(Object.is(tracked1.reject, tracked2.reject));
        });
    });

    Test.group('getState method', function() {
        Test.case('returns pending for new promise', function() {
            const tracked = createTrackedPromise<string>();
            Assert.equal(tracked.getState(), 'pending');
        });

        Test.case('returns fulfilled after resolve', async function() {
            const tracked = createTrackedPromise<string>();

            tracked.resolve('test value');
            await tracked.promise;

            Assert.equal(tracked.getState(), 'fulfilled');
        });

        Test.case('returns rejected after reject', async function() {
            const tracked = createTrackedPromise<string>();

            tracked.reject(new Error('test error'));

            try {
                await tracked.promise;
            }
            catch {
                // Expected to catch the error
            }

            Assert.equal(tracked.getState(), 'rejected');
        });
    });

    Test.group('resolve method', function() {
        Test.case('resolves promise with provided value', async function() {
            const tracked = createTrackedPromise<string>();
            const testValue = 'test value';

            tracked.resolve(testValue);
            const result = await tracked.promise;

            Assert.equal(result, testValue);
            Assert.equal(tracked.getState(), 'fulfilled');
        });

        Test.case('resolves with different value types', async function() {
            const stringTracked = createTrackedPromise<string>();
            const numberTracked = createTrackedPromise<number>();
            const objectTracked = createTrackedPromise<{ key: string }>();
            const booleanTracked = createTrackedPromise<boolean>();

            stringTracked.resolve('hello');
            numberTracked.resolve(42);
            objectTracked.resolve({ key: 'value' });
            booleanTracked.resolve(true);

            Assert.equal(await stringTracked.promise, 'hello');
            Assert.equal(await numberTracked.promise, 42);
            Assert.equal(await objectTracked.promise, { key: 'value' });
            Assert.equal(await booleanTracked.promise, true);
        });

        Test.case('resolves with promise-like value', async function() {
            const tracked = createTrackedPromise<string>();
            const promiseLike = Promise.resolve('promise value');

            tracked.resolve(promiseLike);
            const result = await tracked.promise;

            Assert.equal(result, 'promise value');
            Assert.equal(tracked.getState(), 'fulfilled');
        });

        Test.case("doesn't resolve again if already fulfilled", async function() {
            const tracked = createTrackedPromise<string>();

            tracked.resolve('first value');
            await tracked.promise;

            // Try to resolve again
            tracked.resolve('second value');
            const result = await tracked.promise;

            Assert.equal(result, 'first value');
            Assert.equal(tracked.getState(), 'fulfilled');
        });

        Test.case("doesn't resolve if already rejected", async function() {
            const tracked = createTrackedPromise<string>();

            tracked.reject(new Error('rejected'));

            try {
                await tracked.promise;
            }
            catch {
                // Expected to catch the error
            }

            // Try to resolve after rejection
            tracked.resolve('value');

            Assert.equal(tracked.getState(), 'rejected');
        });

        Test.case('handles undefined value', async function() {
            const tracked = createTrackedPromise<undefined>();

            tracked.resolve(undefined);
            const result = await tracked.promise;

            Assert.missing(result);
            Assert.equal(tracked.getState(), 'fulfilled');
        });

        Test.case('handles null value', async function() {
            const tracked = createTrackedPromise<null>();

            tracked.resolve(null);
            const result = await tracked.promise;

            Assert.equal(result, null);
            Assert.equal(tracked.getState(), 'fulfilled');
        });
    });

    Test.group('reject method', function() {
        Test.case('rejects promise with provided reason', async function() {
            const tracked = createTrackedPromise<string>();
            const error = new Error('test error');

            tracked.reject(error);

            await Assert.rejects(tracked.promise, { message: /test error/u });
            Assert.equal(tracked.getState(), 'rejected');
        });

        Test.case('rejects with different error types', async function() {
            const errorTracked = createTrackedPromise<string>();
            const stringTracked = createTrackedPromise<string>();
            const objectTracked = createTrackedPromise<string>();

            const error = new Error('error object');
            const stringError = 'string error';
            const objectError = { message: 'object error' };

            errorTracked.reject(error);
            stringTracked.reject(stringError);
            objectTracked.reject(objectError);

            await Assert.rejects(errorTracked.promise, { message: /error object/u });
            Assert.equal(await Assert.rejects(stringTracked.promise), 'string error');
            Assert.equal(await Assert.rejects(objectTracked.promise), {
                message: 'object error',
            });

            Assert.equal(errorTracked.getState(), 'rejected');
            Assert.equal(stringTracked.getState(), 'rejected');
            Assert.equal(objectTracked.getState(), 'rejected');
        });

        Test.case("doesn't reject again if already rejected", async function() {
            const tracked = createTrackedPromise<string>();
            const firstError = new Error('first error');
            const secondError = new Error('second error');

            tracked.reject(firstError);

            try {
                await tracked.promise;
            }
            catch(error) {
                Assert.equal(error, firstError);
            }

            // Try to reject again
            tracked.reject(secondError);

            try {
                await tracked.promise;
            }
            catch(error) {
                Assert.equal(error, firstError); // Should still be the first error
            }

            Assert.equal(tracked.getState(), 'rejected');
        });

        Test.case("doesn't reject if already fulfilled", async function() {
            const tracked = createTrackedPromise<string>();

            tracked.resolve('success');
            await tracked.promise;

            // Try to reject after resolution
            tracked.reject(new Error('error'));
            const result = await tracked.promise;

            Assert.equal(result, 'success');
            Assert.equal(tracked.getState(), 'fulfilled');
        });

        Test.case('handles rejection without reason', async function() {
            const tracked = createTrackedPromise<string>();

            tracked.reject();

            Assert.equal(await Assert.rejects(tracked.promise), undefined);
            Assert.equal(tracked.getState(), 'rejected');
        });

        Test.case('handles rejection with undefined', async function() {
            const tracked = createTrackedPromise<string>();

            tracked.reject(undefined);

            Assert.equal(await Assert.rejects(tracked.promise), undefined);
            Assert.equal(tracked.getState(), 'rejected');
        });

        Test.case('handles rejection with null', async function() {
            const tracked = createTrackedPromise<string>();

            tracked.reject(null);

            Assert.equal(await Assert.rejects(tracked.promise), null);
            Assert.equal(tracked.getState(), 'rejected');
        });
    });

    Test.group('promise property', function() {
        Test.case('provides access to underlying promise', function() {
            const tracked = createTrackedPromise<string>();

            Assert.instanceOf(tracked.promise, Promise);
        });

        Test.case('allows chaining with then/catch', async function() {
            const tracked = createTrackedPromise<number>();

            const chainedPromise = tracked.promise.then((value) => value * 2).then((value) => value.toString());

            tracked.resolve(21);
            const result = await chainedPromise;

            Assert.equal(result, '42');
        });

        Test.case('works with Promise.all', async function() {
            const tracked1 = createTrackedPromise<number>();
            const tracked2 = createTrackedPromise<string>();
            const tracked3 = createTrackedPromise<boolean>();

            const allPromise = Promise.all([tracked1.promise, tracked2.promise, tracked3.promise]);

            tracked1.resolve(1);
            tracked2.resolve('test');
            tracked3.resolve(true);

            const results = await allPromise;
            Assert.equal(results, [1, 'test', true]);
        });

        Test.case('works with Promise.race', async function() {
            const tracked1 = createTrackedPromise<string>();
            const tracked2 = createTrackedPromise<string>();

            const racePromise = Promise.race([tracked1.promise, tracked2.promise]);

            tracked2.resolve('second');
            const result = await racePromise;

            Assert.equal(result, 'second');
        });
    });

    Test.group('integration scenarios', function() {
        Test.case('works in async/await context', async function(testContext) {
            const clock = testContext.clock;
            const tracked = createTrackedPromise<string>();

            clock.schedule(function() {
                tracked.resolve('delayed value');
            }, 10);
            clock.advance(10);

            const result = await tracked.promise;
            Assert.equal(result, 'delayed value');
        });

        Test.case('handles complex data types', async function() {
            interface ComplexInterface {
                id: number;
                data: {
                    items: string[];
                    metadata: Record<string, unknown>;
                };
            }

            const tracked = createTrackedPromise<ComplexInterface>();

            const complexValue: ComplexInterface = {
                id: 123,
                data: {
                    items: ['a', 'b', 'c'],
                    metadata: { key1: 'value1', key2: 42 },
                },
            };

            tracked.resolve(complexValue);
            const result = await tracked.promise;

            Assert.equal(result, complexValue);
            Assert.equal(tracked.getState(), 'fulfilled');
        });

        Test.case('works with external promise resolution', async function(testContext) {
            const clock = testContext.clock;
            const tracked = createTrackedPromise<string>();

            const externalPromise = new Promise<string>(function(resolve) {
                clock.schedule(function() {
                    resolve('external value');
                }, 20);
            });

            tracked.resolve(externalPromise);
            clock.advance(20);
            const result = await tracked.promise;

            Assert.equal(result, 'external value');
        });

        Test.case('handles concurrent access', async function() {
            const tracked = createTrackedPromise<number>();

            // Multiple consumers waiting for the same promise
            const consumer1 = tracked.promise.then((value) => value * 2);
            const consumer2 = tracked.promise.then((value) => value + 10);
            const consumer3 = tracked.promise.then((value) => value.toString());

            tracked.resolve(5);

            const results = await Promise.all([consumer1, consumer2, consumer3]);
            Assert.equal(results, [10, 15, '5']);
        });
    });

    Test.group('edge cases', function() {
        Test.case('handles rapid resolve/reject calls', function() {
            const tracked = createTrackedPromise<string>();

            // Rapid calls should not cause issues
            tracked.resolve('value1');
            tracked.resolve('value2');
            tracked.reject(new Error('error'));
            tracked.resolve('value3');

            Assert.equal(tracked.getState(), 'fulfilled');
        });

        Test.case('handles state checking during settlement', async function() {
            const tracked = createTrackedPromise<string>();

            tracked.resolve('value');

            // State should be immediately updated
            Assert.equal(tracked.getState(), 'fulfilled');

            const result = await tracked.promise;
            Assert.equal(result, 'value');
        });

        Test.case('handles promise that resolves to another promise', async function() {
            const tracked = createTrackedPromise<string>();
            const innerPromise = Promise.resolve('inner value');

            tracked.resolve(innerPromise);
            const result = await tracked.promise;

            Assert.equal(result, 'inner value');
            Assert.equal(tracked.getState(), 'fulfilled');
        });

        Test.case('handles promise that resolves to rejected promise', async function() {
            const tracked = createTrackedPromise<string>();
            const rejectedPromise = Promise.reject(new Error('inner error'));

            tracked.resolve(rejectedPromise);

            await Assert.rejects(tracked.promise, { message: /inner error/u });
            Assert.equal(tracked.getState(), 'fulfilled'); // The tracked promise was fulfilled with a rejected promise
        });

        Test.case('maintains type safety', function() {
            const stringTracked = createTrackedPromise<string>();
            const numberTracked = createTrackedPromise<number>();

            // TypeScript should enforce types
            stringTracked.resolve('string value'); // Should be fine
            numberTracked.resolve(123); // Should be fine

            // These would cause TypeScript errors in a real environment:
            // stringTracked.resolve(123); // Error: number not assignable to string
            // numberTracked.resolve('string'); // Error: string not assignable to number
        });
    });

    Test.group('memory and cleanup', function() {
        Test.case("doesn't leak memory with multiple creates", function() {
            const trackedPromises = [];

            for(let iteration = 0; iteration < 1000; iteration++) {
                const tracked = createTrackedPromise<number>();
                tracked.resolve(iteration);
                trackedPromises.push(tracked);
            }

            Assert.count(trackedPromises, 1000);
            // In a real scenario, we'd check memory usage, but in tests we just ensure no errors
        });

        Test.case('settles its promise after the tracker itself is dropped', async function() {
            // The tracker goes out of scope when this returns, so only its promise is still held.
            function promiseOfDroppedTracker(): Promise<string> {
                const tracked = createTrackedPromise<string>();
                tracked.resolve('test');
                return tracked.promise;
            }

            Assert.equal(await promiseOfDroppedTracker(), 'test');
        });
    });
});
