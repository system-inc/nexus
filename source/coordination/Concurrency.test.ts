// Dependencies - Nexus
import {
    runConcurrently,
    runSequentially,
    runSequentiallyWhile,
    runWithConcurrencyLimit,
} from '@nexus/source/coordination/Concurrency';

// Lets every promise callback already queued run, so the test can observe what has started.
function flushPromiseCallbacks(): Promise<void> {
    return new Promise(function(resolve) {
        setImmediate(resolve);
    });
}

// An operation each test can release by hand, recording which items started and how many ran at once.
function createControlledOperation() {
    const started: number[] = [];
    const releases = new Map<number, PromiseWithResolvers<string>>();
    let inFlight = 0;
    let largestInFlight = 0;

    async function operation(item: number): Promise<string> {
        started.push(item);
        inFlight++;
        largestInFlight = Math.max(largestInFlight, inFlight);
        const release = Promise.withResolvers<string>();
        releases.set(item, release);
        try {
            return await release.promise;
        }
        finally {
            inFlight--;
        }
    }

    return {
        operation,
        started,
        resolve(item: number): void {
            releases.get(item)?.resolve(`result ${item}`);
        },
        reject(item: number, error: Error): void {
            releases.get(item)?.reject(error);
        },
        largestInFlight(): number {
            return largestInFlight;
        },
    };
}

describe('Concurrency', function() {
    describe('runWithConcurrencyLimit', function() {
        it('returns results in item order, not completion order', async function() {
            const controlled = createControlledOperation();
            const running = runWithConcurrencyLimit([1, 2, 3], 3, controlled.operation);
            await flushPromiseCallbacks();

            controlled.resolve(3);
            controlled.resolve(1);
            controlled.resolve(2);

            expect(await running).toEqual(['result 1', 'result 2', 'result 3']);
        });

        it('never runs more operations at once than the limit', async function() {
            const controlled = createControlledOperation();
            const running = runWithConcurrencyLimit([1, 2, 3, 4, 5], 2, controlled.operation);
            await flushPromiseCallbacks();
            expect(controlled.started).toEqual([1, 2]);

            controlled.resolve(2);
            await flushPromiseCallbacks();
            expect(controlled.started).toEqual([1, 2, 3]);

            controlled.resolve(1);
            controlled.resolve(3);
            await flushPromiseCallbacks();
            controlled.resolve(4);
            controlled.resolve(5);

            expect(await running).toEqual(['result 1', 'result 2', 'result 3', 'result 4', 'result 5']);
            expect(controlled.largestInFlight()).toBe(2);
        });

        it('starts nothing new after a failure, lets in-flight work finish, then rejects', async function() {
            const controlled = createControlledOperation();
            const running = runWithConcurrencyLimit([1, 2, 3, 4], 2, controlled.operation);
            let settled = false;
            const outcome = running.then(
                function() {
                    settled = true;
                    return 'resolved';
                },
                function(error: unknown) {
                    settled = true;
                    return error instanceof Error ? error.message : 'not an error';
                },
            );
            await flushPromiseCallbacks();

            controlled.reject(1, new Error('first failed'));
            await flushPromiseCallbacks();
            // Item 2 is still running, so the call has not settled, and items 3 and 4 never started.
            expect(settled).toBe(false);
            expect(controlled.started).toEqual([1, 2]);

            controlled.resolve(2);
            expect(await outcome).toBe('first failed');
            expect(controlled.started).toEqual([1, 2]);
        });

        it('passes each item its index', async function() {
            const indexes = await runWithConcurrencyLimit(['a', 'b', 'c'], 2, async function(item, index) {
                return `${item}${index}`;
            });
            expect(indexes).toEqual(['a0', 'b1', 'c2']);
        });

        it('resolves to an empty array for no items', async function() {
            expect(
                await runWithConcurrencyLimit([], 3, async function() {
                    return 1;
                }),
            ).toEqual([]);
        });

        it('refuses a limit that is not a positive integer', async function() {
            const concurrencyLimits = [0, -1, 1.5, Number.NaN];
            const outcomes = await Promise.all(
                concurrencyLimits.map(function(concurrencyLimit) {
                    return runWithConcurrencyLimit([1], concurrencyLimit, async function() {
                        return 1;
                    }).then(
                        function() {
                            return 'resolved';
                        },
                        function(error: unknown) {
                            return error instanceof Error ? error.message : 'not an error';
                        },
                    );
                }),
            );
            expect(outcomes).toEqual(
                concurrencyLimits.map(function(concurrencyLimit) {
                    return `Concurrency limit must be a positive integer, received ${concurrencyLimit}.`;
                }),
            );
        });
    });

    describe('runSequentially', function() {
        it('starts each item only after the previous one resolved, in order', async function() {
            const controlled = createControlledOperation();
            const running = runSequentially([1, 2, 3], controlled.operation);
            await flushPromiseCallbacks();
            expect(controlled.started).toEqual([1]);

            controlled.resolve(1);
            await flushPromiseCallbacks();
            expect(controlled.started).toEqual([1, 2]);

            controlled.resolve(2);
            await flushPromiseCallbacks();
            controlled.resolve(3);

            expect(await running).toEqual(['result 1', 'result 2', 'result 3']);
            expect(controlled.largestInFlight()).toBe(1);
        });

        it('stops at the first failure, as an awaiting loop would', async function() {
            const controlled = createControlledOperation();
            const running = runSequentially([1, 2, 3], controlled.operation);
            const outcome = running.then(
                function() {
                    return 'resolved';
                },
                function(error: unknown) {
                    return error instanceof Error ? error.message : 'not an error';
                },
            );
            await flushPromiseCallbacks();

            controlled.resolve(1);
            await flushPromiseCallbacks();
            controlled.reject(2, new Error('second failed'));

            expect(await outcome).toBe('second failed');
            expect(controlled.started).toEqual([1, 2]);
        });
    });

    describe('runSequentiallyWhile', function() {
        it('asks before each item, in order, with the results so far, and runs one at a time', async function() {
            const controlled = createControlledOperation();
            const asked: [number, string[]][] = [];
            const running = runSequentiallyWhile([1, 2, 3], controlled.operation, function(index, resultsSoFar) {
                asked.push([index, [...resultsSoFar]]);
                return true;
            });
            await flushPromiseCallbacks();
            expect(controlled.started).toEqual([1]);

            controlled.resolve(1);
            await flushPromiseCallbacks();
            expect(controlled.started).toEqual([1, 2]);

            controlled.resolve(2);
            await flushPromiseCallbacks();
            controlled.resolve(3);

            expect(await running).toEqual({ results: ['result 1', 'result 2', 'result 3'], stopped: false });
            expect(asked).toEqual([
                [0, []],
                [1, ['result 1']],
                [2, ['result 1', 'result 2']],
            ]);
            expect(controlled.largestInFlight()).toBe(1);
        });

        it('stops before the item it is told not to run, never starting it or any after it', async function() {
            const controlled = createControlledOperation();
            const running = runSequentiallyWhile([1, 2, 3, 4], controlled.operation, function(index) {
                return index < 2;
            });
            await flushPromiseCallbacks();
            controlled.resolve(1);
            await flushPromiseCallbacks();
            controlled.resolve(2);

            expect(await running).toEqual({ results: ['result 1', 'result 2'], stopped: true });
            expect(controlled.started).toEqual([1, 2]);
        });

        it('stops at the first failure, asking nothing after it', async function() {
            const controlled = createControlledOperation();
            const asked: number[] = [];
            const outcome = runSequentiallyWhile([1, 2, 3], controlled.operation, function(index) {
                asked.push(index);
                return true;
            }).then(
                function() {
                    return 'resolved';
                },
                function(error: unknown) {
                    return error instanceof Error ? error.message : 'not an error';
                },
            );
            await flushPromiseCallbacks();

            controlled.resolve(1);
            await flushPromiseCallbacks();
            controlled.reject(2, new Error('second failed'));

            expect(await outcome).toBe('second failed');
            expect(controlled.started).toEqual([1, 2]);
            expect(asked).toEqual([0, 1]);
        });

        it('resolves to no results, not stopped, for no items, never asking', async function() {
            const asked: number[] = [];
            expect(
                await runSequentiallyWhile(
                    [],
                    async function() {
                        return 1;
                    },
                    function(index) {
                        asked.push(index);
                        return false;
                    },
                ),
            ).toEqual({ results: [], stopped: false });
            expect(asked).toEqual([]);
        });
    });

    describe('runConcurrently', function() {
        it('starts every item at once', async function() {
            const controlled = createControlledOperation();
            const running = runConcurrently([1, 2, 3, 4], controlled.operation);
            await flushPromiseCallbacks();
            expect(controlled.started).toEqual([1, 2, 3, 4]);

            controlled.resolve(4);
            controlled.resolve(2);
            controlled.resolve(1);
            controlled.resolve(3);
            expect(await running).toEqual(['result 1', 'result 2', 'result 3', 'result 4']);
        });

        it('waits for every other operation to settle before rejecting', async function() {
            const controlled = createControlledOperation();
            let settled = false;
            const outcome = runConcurrently([1, 2, 3], controlled.operation).then(
                function() {
                    settled = true;
                    return 'resolved';
                },
                function(error: unknown) {
                    settled = true;
                    return error instanceof Error ? error.message : 'not an error';
                },
            );
            await flushPromiseCallbacks();

            controlled.reject(2, new Error('second failed'));
            controlled.resolve(1);
            await flushPromiseCallbacks();
            expect(settled).toBe(false);

            controlled.resolve(3);
            expect(await outcome).toBe('second failed');
        });

        it('resolves to an empty array for no items', async function() {
            expect(
                await runConcurrently([], async function() {
                    return 1;
                }),
            ).toEqual([]);
        });
    });
});
