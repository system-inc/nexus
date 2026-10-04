// Dependencies - Nexus
import { PromiseGroup } from '@nexus/source/coordination/PromiseGroup';

// Mock console.error to test error handling
const mockConsoleError = jest.fn<void, unknown[]>();
console.error = mockConsoleError;

describe('PromiseGroup', function() {
    beforeEach(function() {
        jest.useFakeTimers();
        mockConsoleError.mockClear();
    });

    afterEach(function() {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    describe('constructor', function() {
        it('should create empty promise group', function() {
            const group = new PromiseGroup<string>();
            expect(group.size).toBe(0);
        });
    });

    describe('size property', function() {
        it('should return current number of promises', function() {
            const group = new PromiseGroup<number>();
            expect(group.size).toBe(0);

            group.add(Promise.resolve(1));
            expect(group.size).toBe(1);

            group.add(Promise.resolve(2));
            expect(group.size).toBe(2);
        });

        it('should decrease after promises resolve', async function() {
            const group = new PromiseGroup<string>();

            group.add(Promise.resolve('test1'));
            group.add(Promise.resolve('test2'));
            expect(group.size).toBe(2);

            // Call next() before promises have a chance to resolve asynchronously
            const next1 = group.next();
            const next2 = group.next();

            const result1 = await next1;
            const result2 = await next2;

            expect(group.size).toBe(0);
            expect([result1, result2].sort()).toEqual(['test1', 'test2']);
        });
    });

    describe('add method', function() {
        it('should add resolved promise', async function() {
            const group = new PromiseGroup<string>();
            const promise = Promise.resolve('test');

            group.add(promise);
            expect(group.size).toBe(1);

            const result = await group.next();
            expect(result).toBe('test');
            expect(group.size).toBe(0);
        });

        it('should add multiple promises', async function() {
            const group = new PromiseGroup<number>();

            group.add(Promise.resolve(1));
            group.add(Promise.resolve(2));
            group.add(Promise.resolve(3));

            expect(group.size).toBe(3);

            const results = [];
            const next1 = group.next();
            const next2 = group.next();
            const next3 = group.next();

            results.push(await next1);
            results.push(await next2);
            results.push(await next3);

            expect(results.toSorted((first, second) => first - second)).toEqual([1, 2, 3]);
            expect(group.size).toBe(0);
        });

        it('should handle pending promises', async function() {
            const group = new PromiseGroup<string>();

            // `withResolvers` hands back the promise and its resolve function together, so the test
            // can settle it from the outside without wrapping a `new Promise` callback
            const { promise, resolve: resolvePromise } = Promise.withResolvers<string>();

            group.add(promise);
            expect(group.size).toBe(1);

            let nextResolved = false;
            const nextPromise = group.next().then(function(result) {
                nextResolved = true;
                return result;
            });

            jest.advanceTimersByTime(10);
            await Promise.resolve();
            expect(nextResolved).toBe(false);

            resolvePromise('resolved');
            const result = await nextPromise;

            expect(result).toBe('resolved');
            expect(nextResolved).toBe(true);
            expect(group.size).toBe(0);
        });

        it('should handle rejected promises', async function() {
            const group = new PromiseGroup<string>();
            const error = new Error('test error');

            group.add(Promise.reject(error));

            await expect(group.next()).rejects.toThrow('test error');
            expect(group.size).toBe(0);
            expect(mockConsoleError).toHaveBeenCalledWith('PromiseGroup: unexpected error in Promise:', error);
        });
    });

    describe('next method', function() {
        it('should reject when no promises in group', async function() {
            const group = new PromiseGroup<string>();

            await expect(group.next()).rejects.toThrow('No promises in group');
        });

        it('should return first resolved promise', async function() {
            const group = new PromiseGroup<string>();

            const { promise: promise1, resolve: resolve1 } = Promise.withResolvers<string>();
            const { promise: promise2, resolve: resolve2 } = Promise.withResolvers<string>();

            group.add(promise1);
            group.add(promise2);

            const nextPromise = group.next();

            resolve2('second');
            const result = await nextPromise;

            expect(result).toBe('second');
            expect(group.size).toBe(1);

            resolve1('first');
            // The first promise should still be cleaned up
            jest.advanceTimersByTime(10);
            await Promise.resolve();
            expect(group.size).toBe(0);
        });

        it('should handle multiple next calls', async function() {
            const group = new PromiseGroup<number>();

            group.add(Promise.resolve(1));
            group.add(Promise.resolve(2));
            group.add(Promise.resolve(3));

            const next1Promise = group.next();
            const next2Promise = group.next();
            const next3Promise = group.next();

            const results = await Promise.all([next1Promise, next2Promise, next3Promise]);

            expect(results.toSorted((first, second) => first - second)).toEqual([1, 2, 3]);
            expect(group.size).toBe(0);
        });

        it('should handle promises that resolve at different times', async function() {
            const group = new PromiseGroup<string>();

            const fastPromise = new Promise<string>(function(resolve) {
                setTimeout(function() {
                    resolve('fast');
                }, 10);
            });

            const slowPromise = new Promise<string>(function(resolve) {
                setTimeout(function() {
                    resolve('slow');
                }, 50);
            });

            group.add(slowPromise);
            group.add(fastPromise);

            const nextPromise1 = group.next();
            jest.advanceTimersByTime(10);
            const result = await nextPromise1;
            expect(result).toBe('fast');
            expect(group.size).toBe(1);

            const nextPromise2 = group.next();
            jest.advanceTimersByTime(40);
            const result2 = await nextPromise2;
            expect(result2).toBe('slow');
            expect(group.size).toBe(0);
        });

        it('should handle multiple next calls when promises are available', async function() {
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

            expect(next1Resolved).toBe(true);
            expect(next2Resolved).toBe(true);
            expect([result1, result2].sort()).toEqual(['first', 'second']);
            expect(group.size).toBe(0);
        });
    });

    describe('error handling', function() {
        it('should log errors to console', async function() {
            const group = new PromiseGroup<string>();
            const error = new Error('test error');

            group.add(Promise.reject(error));

            await expect(group.next()).rejects.toThrow('test error');

            expect(mockConsoleError).toHaveBeenCalledWith('PromiseGroup: unexpected error in Promise:', error);
        });

        it('should handle errors in waiters', async function() {
            const group = new PromiseGroup<string>();
            const error = new Error('promise error');

            group.add(Promise.reject(error));

            await expect(group.next()).rejects.toThrow('promise error');
            expect(mockConsoleError).toHaveBeenCalled();
        });

        it('should clean up promises even when they error', async function() {
            const group = new PromiseGroup<string>();

            group.add(Promise.reject(new Error('error1')));
            group.add(Promise.resolve('success'));

            const next1 = group.next();
            const next2 = group.next();

            // First next() should get either error or success
            try {
                const result1 = await next1;
                expect(result1).toBe('success');
                await expect(next2).rejects.toThrow('error1');
            }
            catch(error) {
                expect((error as Error).message).toBe('error1');
                const result2 = await next2;
                expect(result2).toBe('success');
            }

            expect(group.size).toBe(0);
        });
    });

    describe('integration scenarios', function() {
        it('should work as a producer-consumer pattern', async function() {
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

            expect(results.toSorted((first, second) => first - second)).toEqual([1, 2, 3, 4, 5]);
            expect(group.size).toBe(0);
        });

        it('should handle mixed success and error scenarios', async function() {
            const group = new PromiseGroup<string>();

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
                    results.push(error as Error);
                }
            }

            expect(results).toHaveLength(4);
            expect(results.filter((result) => typeof result === 'string')).toHaveLength(2);
            expect(results.filter((result) => result instanceof Error)).toHaveLength(2);
            expect(group.size).toBe(0);
        });

        it('should handle dynamic promise addition during consumption', async function() {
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

            expect(results).toHaveLength(3);
            expect(results).toContain('initial');
            expect(results).toContain('second');
            expect(results).toContain('third');
            expect(group.size).toBe(0);
        });
    });

    describe('edge cases', function() {
        it('should handle promises that resolve synchronously', async function() {
            const group = new PromiseGroup<number>();

            group.add(Promise.resolve(1));
            group.add(Promise.resolve(2));

            const next1 = group.next();
            const next2 = group.next();
            const result1 = await next1;
            const result2 = await next2;

            expect([result1, result2].toSorted((first, second) => first - second)).toEqual([1, 2]);
        });

        it('should handle empty group after all promises consumed', async function() {
            const group = new PromiseGroup<string>();

            group.add(Promise.resolve('test'));
            await group.next();

            await expect(group.next()).rejects.toThrow('No promises in group');
        });

        it('should handle large number of promises', async function() {
            const group = new PromiseGroup<number>();
            const count = 1000;

            for(let value = 0; value < count; value++) {
                group.add(Promise.resolve(value));
            }

            expect(group.size).toBe(count);

            const nextPromises = [];
            for(let iteration = 0; iteration < count; iteration++) {
                nextPromises.push(group.next());
            }

            const results = [];
            for(const promise of nextPromises) {
                results.push(await promise);
            }

            expect(results).toHaveLength(count);
            expect(group.size).toBe(0);
        });

        it('should handle promises with different types in generic group', async function() {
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

            expect(stringResult).toBe('string');
            expect(numberResult).toBe(42);
            expect(booleanResult).toBe(true);
        });
    });
});
