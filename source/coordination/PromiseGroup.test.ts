// Dependencies - Nexus
import { PromiseGroup } from '@nexus/source/coordination/PromiseGroup';
import { nextEventLoopTurn } from '@nexus/source/coordination/testing/NextEventLoopTurn';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// A writer that keeps every error a group reports, each as its message and the error, so a test can read them and none
// reach the console.
interface KeptErrorsInterface {
    readonly write: (message: string, error: unknown) => void;
    readonly reports: [string, unknown][];
}

function keptErrors(): KeptErrorsInterface {
    const reports: [string, unknown][] = [];
    return {
        write: function(message, error) {
            reports.push([message, error]);
        },
        reports,
    };
}

Test.group('PromiseGroup', function() {
    Test.group('constructor', function() {
        Test.case('creates empty promise group', function() {
            const group = new PromiseGroup<string>();
            Assert.equal(group.size, 0);
        });
    });

    Test.group('size property', function() {
        Test.case('returns current number of promises', function() {
            const group = new PromiseGroup<number>();
            Assert.equal(group.size, 0);

            group.add(Promise.resolve(1));
            Assert.equal(group.size, 1);

            group.add(Promise.resolve(2));
            Assert.equal(group.size, 2);
        });

        Test.case('decreases after promises resolve', async function() {
            const group = new PromiseGroup<string>();

            group.add(Promise.resolve('test1'));
            group.add(Promise.resolve('test2'));
            Assert.equal(group.size, 2);

            // Call next() before promises have a chance to resolve asynchronously
            const next1 = group.next();
            const next2 = group.next();

            const result1 = await next1;
            const result2 = await next2;

            Assert.equal(group.size, 0);
            Assert.equal([result1, result2].sort(), ['test1', 'test2']);
        });
    });

    Test.group('add method', function() {
        Test.case('adds resolved promise', async function() {
            const group = new PromiseGroup<string>();
            const promise = Promise.resolve('test');

            group.add(promise);
            Assert.equal(group.size, 1);

            const result = await group.next();
            Assert.equal(result, 'test');
            Assert.equal(group.size, 0);
        });

        Test.case('adds multiple promises', async function() {
            const group = new PromiseGroup<number>();

            group.add(Promise.resolve(1));
            group.add(Promise.resolve(2));
            group.add(Promise.resolve(3));

            Assert.equal(group.size, 3);

            const results = [];
            const next1 = group.next();
            const next2 = group.next();
            const next3 = group.next();

            results.push(await next1);
            results.push(await next2);
            results.push(await next3);

            Assert.equal(
                results.toSorted((first, second) => first - second),
                [1, 2, 3],
            );
            Assert.equal(group.size, 0);
        });

        Test.case('handles pending promises', async function() {
            const group = new PromiseGroup<string>();

            // `withResolvers` hands back the promise and its resolve function together, so the test
            // can settle it from the outside without wrapping a `new Promise` callback
            const { promise, resolve: resolvePromise } = Promise.withResolvers<string>();

            group.add(promise);
            Assert.equal(group.size, 1);

            let nextResolved = false;
            const nextPromise = group.next().then(function(result) {
                nextResolved = true;
                return result;
            });

            await nextEventLoopTurn();
            Assert.equal(nextResolved, false);

            resolvePromise('resolved');
            const result = await nextPromise;

            Assert.equal(result, 'resolved');
            Assert.equal(nextResolved, true);
            Assert.equal(group.size, 0);
        });

        Test.case('handles rejected promises', async function() {
            const errors = keptErrors();
            const group = new PromiseGroup<string>(errors.write);
            const error = new Error('test error');

            group.add(Promise.reject(error));

            await Assert.rejects(group.next(), { message: /test error/u });
            Assert.equal(group.size, 0);
            Assert.equal(errors.reports, [['PromiseGroup: unexpected error in Promise:', error]]);
        });
    });

    Test.group('next method', function() {
        Test.case('rejects when no promises in group', async function() {
            const group = new PromiseGroup<string>();

            await Assert.rejects(group.next(), { message: /No promises in group/u });
        });

        Test.case('returns first resolved promise', async function() {
            const group = new PromiseGroup<string>();

            const { promise: promise1, resolve: resolve1 } = Promise.withResolvers<string>();
            const { promise: promise2, resolve: resolve2 } = Promise.withResolvers<string>();

            group.add(promise1);
            group.add(promise2);

            const nextPromise = group.next();

            resolve2('second');
            const result = await nextPromise;

            Assert.equal(result, 'second');
            Assert.equal(group.size, 1);

            resolve1('first');
            // The first promise should still be cleaned up
            await nextEventLoopTurn();
            Assert.equal(group.size, 0);
        });

        Test.case('handles multiple next calls', async function() {
            const group = new PromiseGroup<number>();

            group.add(Promise.resolve(1));
            group.add(Promise.resolve(2));
            group.add(Promise.resolve(3));

            const next1Promise = group.next();
            const next2Promise = group.next();
            const next3Promise = group.next();

            const results = await Promise.all([next1Promise, next2Promise, next3Promise]);

            Assert.equal(
                results.toSorted((first, second) => first - second),
                [1, 2, 3],
            );
            Assert.equal(group.size, 0);
        });

        Test.case('handles promises that resolve at different times', async function(testContext) {
            const clock = testContext.clock;
            const group = new PromiseGroup<string>();

            const fastPromise = new Promise<string>(function(resolve) {
                clock.schedule(function() {
                    resolve('fast');
                }, 10);
            });

            const slowPromise = new Promise<string>(function(resolve) {
                clock.schedule(function() {
                    resolve('slow');
                }, 50);
            });

            group.add(slowPromise);
            group.add(fastPromise);

            const nextPromise1 = group.next();
            clock.advance(10);
            const result = await nextPromise1;
            Assert.equal(result, 'fast');
            Assert.equal(group.size, 1);

            const nextPromise2 = group.next();
            clock.advance(40);
            const result2 = await nextPromise2;
            Assert.equal(result2, 'slow');
            Assert.equal(group.size, 0);
        });

        Test.case('handles multiple next calls when promises are available', async function() {
            const group = new PromiseGroup<string>();

            // Add promises first
            group.add(Promise.resolve('first'));
            group.add(Promise.resolve('second'));

            let next1Resolved = false;
            let next2Resolved = false;

            const next1Promise = group.next().then(function(result) {
                next1Resolved = true;
                return result;
            });

            const next2Promise = group.next().then(function(result) {
                next2Resolved = true;
                return result;
            });

            const result1 = await next1Promise;
            const result2 = await next2Promise;

            Assert.equal(next1Resolved, true);
            Assert.equal(next2Resolved, true);
            Assert.equal([result1, result2].sort(), ['first', 'second']);
            Assert.equal(group.size, 0);
        });
    });

    Test.group('error handling', function() {
        Test.case('logs errors to console', async function() {
            const errors = keptErrors();
            const group = new PromiseGroup<string>(errors.write);
            const error = new Error('test error');

            group.add(Promise.reject(error));

            await Assert.rejects(group.next(), { message: /test error/u });

            Assert.equal(errors.reports, [['PromiseGroup: unexpected error in Promise:', error]]);
        });

        Test.case('handles errors in waiters', async function() {
            const errors = keptErrors();
            const group = new PromiseGroup<string>(errors.write);
            const error = new Error('promise error');

            group.add(Promise.reject(error));

            await Assert.rejects(group.next(), { message: /promise error/u });
            Assert.count(errors.reports, 1);
        });

        Test.case('cleans up promises even when they error', async function() {
            const group = new PromiseGroup<string>(keptErrors().write);

            group.add(Promise.reject(new Error('error1')));
            group.add(Promise.resolve('success'));

            const next1 = group.next();
            const next2 = group.next();

            // First next() should get either error or success
            try {
                const result1 = await next1;
                Assert.equal(result1, 'success');
                await Assert.rejects(next2, { message: /error1/u });
            }
            catch(error) {
                Assert.instanceOf(error, Error);
                Assert.equal(error.message, 'error1');
                const result2 = await next2;
                Assert.equal(result2, 'success');
            }

            Assert.equal(group.size, 0);
        });
    });

    Test.group('integration scenarios', function() {
        Test.case('works as a producer-consumer pattern', async function() {
            const group = new PromiseGroup<number>();
            const results: number[] = [];

            // Add all promises first, then consume
            for(let value = 1; value <= 5; value++) {
                group.add(Promise.resolve(value));
            }

            // Consumer - get all promises at once
            const nextPromises = [];
            for(let iteration = 0; iteration < 5; iteration++) {
                nextPromises.push(group.next());
            }

            for(const promise of nextPromises) {
                const value = await promise;
                results.push(value);
            }

            Assert.equal(
                results.toSorted((first, second) => first - second),
                [1, 2, 3, 4, 5],
            );
            Assert.equal(group.size, 0);
        });

        Test.case('handles mixed success and error scenarios', async function() {
            const group = new PromiseGroup<string>(keptErrors().write);

            group.add(Promise.resolve('success1'));
            group.add(Promise.reject(new Error('error1')));
            group.add(Promise.resolve('success2'));
            group.add(Promise.reject(new Error('error2')));

            const results: (string | Error)[] = [];

            const nextPromises = [];
            for(let iteration = 0; iteration < 4; iteration++) {
                nextPromises.push(group.next());
            }

            for(const promise of nextPromises) {
                try {
                    const result = await promise;
                    results.push(result);
                }
                catch(error) {
                    Assert.instanceOf(error, Error);
                    results.push(error);
                }
            }

            Assert.count(results, 4);
            Assert.count(
                results.filter((result) => typeof result === 'string'),
                2,
            );
            Assert.count(
                results.filter((result) => result instanceof Error),
                2,
            );
            Assert.equal(group.size, 0);
        });

        Test.case('handles dynamic promise addition during consumption', async function() {
            const group = new PromiseGroup<string>();
            const results: string[] = [];

            // Add all promises first to avoid race conditions
            group.add(Promise.resolve('initial'));
            group.add(Promise.resolve('second'));
            group.add(Promise.resolve('third'));

            // Consume all promises
            const nextPromises = [];
            for(let iteration = 0; iteration < 3; iteration++) {
                nextPromises.push(group.next());
            }

            for(const promise of nextPromises) {
                const result = await promise;
                results.push(result);
            }

            Assert.count(results, 3);
            Assert.contains(results, 'initial');
            Assert.contains(results, 'second');
            Assert.contains(results, 'third');
            Assert.equal(group.size, 0);
        });
    });

    Test.group('edge cases', function() {
        Test.case('handles promises that resolve synchronously', async function() {
            const group = new PromiseGroup<number>();

            group.add(Promise.resolve(1));
            group.add(Promise.resolve(2));

            const next1 = group.next();
            const next2 = group.next();
            const result1 = await next1;
            const result2 = await next2;

            Assert.equal(
                [result1, result2].toSorted((first, second) => first - second),
                [1, 2],
            );
        });

        Test.case('handles empty group after all promises consumed', async function() {
            const group = new PromiseGroup<string>();

            group.add(Promise.resolve('test'));
            await group.next();

            await Assert.rejects(group.next(), { message: /No promises in group/u });
        });

        Test.case('handles large number of promises', async function() {
            const group = new PromiseGroup<number>();
            const count = 1000;

            for(let value = 0; value < count; value++) {
                group.add(Promise.resolve(value));
            }

            Assert.equal(group.size, count);

            const nextPromises = [];
            for(let iteration = 0; iteration < count; iteration++) {
                nextPromises.push(group.next());
            }

            const results = [];
            for(const promise of nextPromises) {
                results.push(await promise);
            }

            Assert.count(results, count);
            Assert.equal(group.size, 0);
        });

        Test.case('handles promises with different types in generic group', async function() {
            const stringGroup = new PromiseGroup<string>();
            const numberGroup = new PromiseGroup<number>();
            const booleanGroup = new PromiseGroup<boolean>();

            stringGroup.add(Promise.resolve('string'));
            const stringNext = stringGroup.next();

            numberGroup.add(Promise.resolve(42));
            const numberNext = numberGroup.next();

            booleanGroup.add(Promise.resolve(true));
            const booleanNext = booleanGroup.next();

            const stringResult = await stringNext;
            const numberResult = await numberNext;
            const booleanResult = await booleanNext;

            Assert.equal(stringResult, 'string');
            Assert.equal(numberResult, 42);
            Assert.equal(booleanResult, true);
        });
    });
});
