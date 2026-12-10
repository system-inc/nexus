// Dependencies - Nexus
import {
    runConcurrently,
    runSequentially,
    runSequentiallyWhile,
    runWithConcurrencyLimit,
} from '@nexus/source/coordination/Concurrency';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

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

Test.group('Concurrency', function() {
    Test.group('runWithConcurrencyLimit', function() {
        Test.case('returns results in item order, not completion order', async function() {
            const controlled = createControlledOperation();
            const running = runWithConcurrencyLimit([1, 2, 3], 3, controlled.operation);
            await flushPromiseCallbacks();

            controlled.resolve(3);
            controlled.resolve(1);
            controlled.resolve(2);

            Assert.equal(await running, ['result 1', 'result 2', 'result 3']);
        });

        Test.case('never runs more operations at once than the limit', async function() {
            const controlled = createControlledOperation();
            const running = runWithConcurrencyLimit([1, 2, 3, 4, 5], 2, controlled.operation);
            await flushPromiseCallbacks();
            Assert.equal(controlled.started, [1, 2]);

            controlled.resolve(2);
            await flushPromiseCallbacks();
            Assert.equal(controlled.started, [1, 2, 3]);

            controlled.resolve(1);
            controlled.resolve(3);
            await flushPromiseCallbacks();
            controlled.resolve(4);
            controlled.resolve(5);

            Assert.equal(await running, ['result 1', 'result 2', 'result 3', 'result 4', 'result 5']);
            Assert.equal(controlled.largestInFlight(), 2);
        });

        Test.case('starts nothing new after a failure, lets in-flight work finish, then rejects', async function() {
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
            Assert.equal(settled, false);
            Assert.equal(controlled.started, [1, 2]);

            controlled.resolve(2);
            Assert.equal(await outcome, 'first failed');
            Assert.equal(controlled.started, [1, 2]);
        });

        Test.case('passes each item its index', async function() {
            const indexes = await runWithConcurrencyLimit(['a', 'b', 'c'], 2, async function(item, index) {
                return `${item}${index}`;
            });
            Assert.equal(indexes, ['a0', 'b1', 'c2']);
        });

        Test.case('resolves to an empty array for no items', async function() {
            Assert.equal(
                await runWithConcurrencyLimit([], 3, async function() {
                    return 1;
                }),
                [],
            );
        });

        Test.case('refuses a limit that is not a positive integer', async function() {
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
            Assert.equal(
                outcomes,
                concurrencyLimits.map(function(concurrencyLimit) {
                    return `Concurrency limit must be a positive integer, received ${concurrencyLimit}.`;
                }),
            );
        });
    });

    Test.group('runSequentially', function() {
        Test.case('starts each item only after the previous one resolved, in order', async function() {
            const controlled = createControlledOperation();
            const running = runSequentially([1, 2, 3], controlled.operation);
            await flushPromiseCallbacks();
            Assert.equal(controlled.started, [1]);

            controlled.resolve(1);
            await flushPromiseCallbacks();
            Assert.equal(controlled.started, [1, 2]);

            controlled.resolve(2);
            await flushPromiseCallbacks();
            controlled.resolve(3);

            Assert.equal(await running, ['result 1', 'result 2', 'result 3']);
            Assert.equal(controlled.largestInFlight(), 1);
        });

        Test.case('stops at the first failure, as an awaiting loop would', async function() {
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

            Assert.equal(await outcome, 'second failed');
            Assert.equal(controlled.started, [1, 2]);
        });

        Test.case('resolves to an empty array for no items', async function() {
            Assert.equal(
                await runSequentially([], async function() {
                    return 1;
                }),
                [],
            );
        });
    });

    Test.group('runSequentiallyWhile', function() {
        Test.case('asks before each item, in order, with the results so far, and runs one at a time', async function() {
            const controlled = createControlledOperation();
            const asked: [number, string[]][] = [];
            const running = runSequentiallyWhile([1, 2, 3], controlled.operation, function(index, resultsSoFar) {
                asked.push([index, [...resultsSoFar]]);
                return true;
            });
            await flushPromiseCallbacks();
            Assert.equal(controlled.started, [1]);

            controlled.resolve(1);
            await flushPromiseCallbacks();
            Assert.equal(controlled.started, [1, 2]);

            controlled.resolve(2);
            await flushPromiseCallbacks();
            controlled.resolve(3);

            Assert.equal(await running, { results: ['result 1', 'result 2', 'result 3'], stopped: false });
            Assert.equal(asked, [
                [0, []],
                [1, ['result 1']],
                [2, ['result 1', 'result 2']],
            ]);
            Assert.equal(controlled.largestInFlight(), 1);
        });

        Test.case('stops before the item it is told not to run, never starting it or any after it', async function() {
            const controlled = createControlledOperation();
            const running = runSequentiallyWhile([1, 2, 3, 4], controlled.operation, function(index) {
                return index < 2;
            });
            await flushPromiseCallbacks();
            controlled.resolve(1);
            await flushPromiseCallbacks();
            controlled.resolve(2);

            Assert.equal(await running, { results: ['result 1', 'result 2'], stopped: true });
            Assert.equal(controlled.started, [1, 2]);
        });

        Test.case('stops at the first failure, asking nothing after it', async function() {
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

            Assert.equal(await outcome, 'second failed');
            Assert.equal(controlled.started, [1, 2]);
            Assert.equal(asked, [0, 1]);
        });

        Test.case('resolves to no results, not stopped, for no items, never asking', async function() {
            const asked: number[] = [];
            Assert.equal(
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
                { results: [], stopped: false },
            );
            Assert.equal(asked, []);
        });
    });

    Test.group('runConcurrently', function() {
        Test.case('starts every item at once', async function() {
            const controlled = createControlledOperation();
            const running = runConcurrently([1, 2, 3, 4], controlled.operation);
            await flushPromiseCallbacks();
            Assert.equal(controlled.started, [1, 2, 3, 4]);

            controlled.resolve(4);
            controlled.resolve(2);
            controlled.resolve(1);
            controlled.resolve(3);
            Assert.equal(await running, ['result 1', 'result 2', 'result 3', 'result 4']);
        });

        Test.case('waits for every other operation to settle before rejecting', async function() {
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
            Assert.equal(settled, false);

            controlled.resolve(3);
            Assert.equal(await outcome, 'second failed');
        });

        Test.case('resolves to an empty array for no items', async function() {
            Assert.equal(
                await runConcurrently([], async function() {
                    return 1;
                }),
                [],
            );
        });
    });
});
