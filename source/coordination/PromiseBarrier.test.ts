import { PromiseBarrier } from '@nexus/source/coordination/PromiseBarrier';

describe('PromiseBarrier', function () {
    beforeEach(function () {
        jest.useFakeTimers();
    });

    afterEach(function () {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    describe('constructor', function () {
        it('should create empty barrier', function () {
            const barrier = new PromiseBarrier();
            expect(barrier.size).toBe(0);
        });
    });

    describe('size property', function () {
        it('should return current number of promises', function () {
            const barrier = new PromiseBarrier();
            expect(barrier.size).toBe(0);

            barrier.add(Promise.resolve(1));
            expect(barrier.size).toBe(1);

            barrier.add(Promise.resolve(2));
            expect(barrier.size).toBe(2);
        });

        it('should decrease after promises settle', async function () {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve(1));
            barrier.add(Promise.resolve(2));
            expect(barrier.size).toBe(2);

            const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 10));
            jest.advanceTimersByTime(10);
            await timeoutPromise;
            expect(barrier.size).toBe(0);
        });
    });

    describe('add method', function () {
        it('should add resolved promise', async function () {
            const barrier = new PromiseBarrier();
            const promise = Promise.resolve('test');

            barrier.add(promise);
            expect(barrier.size).toBe(1);

            const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 10));
            jest.advanceTimersByTime(10);
            await timeoutPromise;
            expect(barrier.size).toBe(0);
        });

        it('should add rejected promise', async function () {
            const barrier = new PromiseBarrier();

            // Create a promise that's already rejected and catch it
            const promise = Promise.reject(new Error('test error')).catch(() => {});

            barrier.add(promise);
            expect(barrier.size).toBe(1);

            // Wait for promise to settle
            await promise;
            expect(barrier.size).toBe(0);
        });

        it('should add pending promise', async function () {
            const barrier = new PromiseBarrier();
            let resolvePromise: (value: string) => void;
            const promise = new Promise<string>(function (resolve) {
                resolvePromise = resolve;
            });

            barrier.add(promise);
            expect(barrier.size).toBe(1);

            const timeoutPromise1 = new Promise((resolve) => setTimeout(resolve, 10));
            jest.advanceTimersByTime(10);
            await timeoutPromise1;
            expect(barrier.size).toBe(1); // Still pending

            resolvePromise!('resolved');
            const timeoutPromise2 = new Promise((resolve) => setTimeout(resolve, 10));
            jest.advanceTimersByTime(10);
            await timeoutPromise2;
            expect(barrier.size).toBe(0);
        });

        it('should throw error when adding after wait has resolved', async function () {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve(1));
            await barrier.wait();

            expect(function () {
                barrier.add(Promise.resolve(2));
            }).toThrow('Cannot add promises after wait() has resolved');
        });

        it('should handle multiple promise types', async function () {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve('string'));
            barrier.add(Promise.resolve(42));
            barrier.add(Promise.resolve(true));
            barrier.add(Promise.resolve({ key: 'value' }));

            expect(barrier.size).toBe(4);

            const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 10));
            jest.advanceTimersByTime(10);
            await timeoutPromise;
            expect(barrier.size).toBe(0);
        });
    });

    describe('wait method', function () {
        it('should resolve immediately when no promises added', async function () {
            const barrier = new PromiseBarrier();

            const startTime = Date.now();
            await barrier.wait();
            const endTime = Date.now();

            expect(endTime - startTime).toBeLessThan(10);
        });

        it('should resolve when all promises settle', async function () {
            const barrier = new PromiseBarrier();

            let resolve1: (value: string) => void;
            let resolve2: (value: number) => void;

            const promise1 = new Promise<string>(function (resolve) {
                resolve1 = resolve;
            });
            const promise2 = new Promise<number>(function (resolve) {
                resolve2 = resolve;
            });

            barrier.add(promise1);
            barrier.add(promise2);

            let waitResolved = false;
            const waitPromise = barrier.wait().then(function () {
                waitResolved = true;
            });

            const timeout1 = new Promise((resolve) => setTimeout(resolve, 10));
            jest.advanceTimersByTime(10);
            await timeout1;
            expect(waitResolved).toBe(false);

            resolve1!('test');
            const timeout2 = new Promise((resolve) => setTimeout(resolve, 10));
            jest.advanceTimersByTime(10);
            await timeout2;
            expect(waitResolved).toBe(false);

            resolve2!(42);
            await waitPromise;
            expect(waitResolved).toBe(true);
        });

        it('should resolve when promises reject', async function () {
            const barrier = new PromiseBarrier();

            let reject1: (reason: unknown) => void;
            let reject2: (reason: unknown) => void;

            const promise1 = new Promise<string>(function (resolve, reject) {
                reject1 = reject;
            }).catch(() => {});
            const promise2 = new Promise<number>(function (resolve, reject) {
                reject2 = reject;
            }).catch(() => {});

            barrier.add(promise1);
            barrier.add(promise2);

            let waitResolved = false;
            const waitPromise = barrier.wait().then(function () {
                waitResolved = true;
            });

            const timeout1 = new Promise((resolve) => setTimeout(resolve, 10));
            jest.advanceTimersByTime(10);
            await timeout1;
            expect(waitResolved).toBe(false);

            reject1!(new Error('error1'));
            const timeout2 = new Promise((resolve) => setTimeout(resolve, 10));
            jest.advanceTimersByTime(10);
            await timeout2;
            expect(waitResolved).toBe(false);

            reject2!(new Error('error2'));
            await waitPromise;
            expect(waitResolved).toBe(true);
        });

        it('should resolve with mixed resolved and rejected promises', async function () {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve('success'));
            barrier.add(Promise.reject(new Error('failure')).catch(() => {}));

            let waitResolved = false;
            await barrier.wait().then(function () {
                waitResolved = true;
            });

            expect(waitResolved).toBe(true);
        });

        it('should handle promises added after wait is called', async function () {
            const barrier = new PromiseBarrier();

            let resolve1: (value: string) => void;
            const promise1 = new Promise<string>(function (resolve) {
                resolve1 = resolve;
            });

            barrier.add(promise1);

            let waitResolved = false;
            const waitPromise = barrier.wait().then(function () {
                waitResolved = true;
            });

            // Add another promise while waiting
            let resolve2: (value: number) => void;
            const promise2 = new Promise<number>(function (resolve) {
                resolve2 = resolve;
            });
            barrier.add(promise2);

            resolve1!('test');
            const timeout3 = new Promise((resolve) => setTimeout(resolve, 10));
            jest.advanceTimersByTime(10);
            await timeout3;
            expect(waitResolved).toBe(false);

            resolve2!(42);
            await waitPromise;
            expect(waitResolved).toBe(true);
        });

        it('should be callable multiple times', async function () {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve(1));
            barrier.add(Promise.resolve(2));

            await barrier.wait();

            // Should resolve immediately on subsequent calls
            const startTime = Date.now();
            await barrier.wait();
            const endTime = Date.now();

            expect(endTime - startTime).toBeLessThan(10);
        });
    });

    describe('integration scenarios', function () {
        it('should coordinate multiple async operations', async function () {
            const barrier = new PromiseBarrier();
            const results: string[] = [];

            const operation1 = async function () {
                const timeout = new Promise((resolve) => setTimeout(resolve, 50));
                jest.advanceTimersByTime(50);
                await timeout;
                results.push('op1');
            };

            const operation2 = async function () {
                const timeout = new Promise((resolve) => setTimeout(resolve, 30));
                jest.advanceTimersByTime(30);
                await timeout;
                results.push('op2');
            };

            const operation3 = async function () {
                const timeout = new Promise((resolve) => setTimeout(resolve, 20));
                jest.advanceTimersByTime(20);
                await timeout;
                results.push('op3');
            };

            barrier.add(operation1());
            barrier.add(operation2());
            barrier.add(operation3());

            await barrier.wait();

            expect(results).toHaveLength(3);
            expect(results).toContain('op1');
            expect(results).toContain('op2');
            expect(results).toContain('op3');
        });

        it('should handle dynamic promise addition', async function () {
            const barrier = new PromiseBarrier();
            const results: number[] = [];

            // Add initial promises
            barrier.add(
                Promise.resolve(1).then(function (value) {
                    results.push(value);
                }),
            );
            barrier.add(
                Promise.resolve(2).then(function (value) {
                    results.push(value);
                }),
            );

            // Add more promises synchronously to avoid race conditions
            barrier.add(
                Promise.resolve(3).then(function (value) {
                    results.push(value);
                }),
            );
            barrier.add(
                Promise.resolve(4).then(function (value) {
                    results.push(value);
                }),
            );

            await barrier.wait();

            expect(results).toHaveLength(4);
            expect(results).toContain(1);
            expect(results).toContain(2);
            expect(results).toContain(3);
            expect(results).toContain(4);
        });

        it('should work with different promise types and timings', async function () {
            const barrier = new PromiseBarrier();

            // Fast resolving promise
            barrier.add(Promise.resolve('fast'));

            // Slow resolving promise
            barrier.add(
                new Promise(function (resolve) {
                    setTimeout(() => resolve('slow'), 50);
                }),
            );

            // Rejecting promise
            barrier.add(Promise.reject(new Error('rejected')).catch(() => {}));

            // Promise that resolves after rejection
            barrier.add(
                new Promise(function (resolve) {
                    setTimeout(() => resolve('after-reject'), 25);
                }),
            );

            // Advance timers to resolve all promises
            jest.advanceTimersByTime(50);

            await barrier.wait();

            expect(barrier.size).toBe(0);
        });
    });

    describe('edge cases', function () {
        it('should handle empty barrier wait', async function () {
            const barrier = new PromiseBarrier();

            let resolved = false;
            await barrier.wait().then(function () {
                resolved = true;
            });

            expect(resolved).toBe(true);
        });

        it('should handle promises that resolve synchronously', async function () {
            const barrier = new PromiseBarrier();

            // Create promises that resolve synchronously
            const promise1 = Promise.resolve(1);
            const promise2 = Promise.resolve(2);

            barrier.add(promise1);
            barrier.add(promise2);

            await barrier.wait();

            expect(barrier.size).toBe(0);
        });

        it('should handle large number of promises', async function () {
            const barrier = new PromiseBarrier();

            // Add many promises
            for(let promiseIndex = 0; promiseIndex < 1000; promiseIndex++) {
                barrier.add(Promise.resolve(promiseIndex));
            }

            expect(barrier.size).toBe(1000);

            await barrier.wait();

            expect(barrier.size).toBe(0);
        });

        it('should handle promise addition race condition', async function () {
            const barrier = new PromiseBarrier();

            let resolve1: (value: string) => void;
            const promise1 = new Promise<string>(function (resolve) {
                resolve1 = resolve;
            });

            barrier.add(promise1);

            const waitPromise = barrier.wait();

            // Resolve the promise and add a new one almost simultaneously
            resolve1!('test');

            try {
                barrier.add(Promise.resolve('new'));
            }
            catch(error) {
                // This might throw if the barrier settled between resolve and add
                expect((error as Error).message).toBe('Cannot add promises after wait() has resolved');
            }

            await waitPromise;
        });

        it('should maintain settled state correctly', async function () {
            const barrier = new PromiseBarrier();

            barrier.add(Promise.resolve(1));
            await barrier.wait();

            // Barrier should be settled
            expect(function () {
                barrier.add(Promise.resolve(2));
            }).toThrow();

            // Multiple wait calls should still work
            await barrier.wait();
            await barrier.wait();
        });
    });
});
