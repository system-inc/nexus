// Dependencies - Nexus
import { BackoffTask } from '@nexus/source/coordination/BackoffTask';
import { neverResolves } from '@nexus/source/coordination/testing/NeverResolves';
import { Assert } from '@nexus/source/errors/Assert';
import type { TestContext } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';

// The task id every test that reads a log line or an error message names, so the line is known in full.
const taskId = 'test-uuid-123';

// A writer that keeps every log line a task writes, each as its message and the values after it, so a test can read
// them and none reach the console.
interface KeptOutputInterface {
    readonly write: (message: string, ...optionalParameters: unknown[]) => void;
    readonly lines: unknown[][];
}

function keptOutput(): KeptOutputInterface {
    const lines: unknown[][] = [];
    return {
        write: function(message, ...optionalParameters) {
            lines.push([message, ...optionalParameters]);
        },
        lines,
    };
}

// A task that fails on its first attempts, one error for each message given, and succeeds with 'success' after.
function taskFailingFirst(testContext: TestContext, failureMessages: readonly string[]) {
    let attempts = 0;
    return testContext.fake(function(): Promise<string> {
        const failureMessage = failureMessages[attempts];
        attempts += 1;
        return failureMessage === undefined ? Promise.resolve('success') : Promise.reject(new Error(failureMessage));
    });
}

// A task that fails with the error on every attempt.
function taskAlwaysFailing(testContext: TestContext, error: Error) {
    return testContext.fake(function(): Promise<string> {
        return Promise.reject(error);
    });
}

Test.group('BackoffTask', function() {
    Test.group('constructor', function() {
        Test.case('creates task with default options', function(testContext) {
            const task = taskFailingFirst(testContext, []);
            const backoffTask = new BackoffTask(task);

            // With no id given, each task takes a random UUID of its own.
            Assert.matches(
                backoffTask.taskId,
                /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
            );
            Assert.notEqual(new BackoffTask(task).taskId, backoffTask.taskId);
        });

        Test.case('creates task with custom options', function(testContext) {
            const task = taskFailingFirst(testContext, []);
            const backoffTask = new BackoffTask(task, {
                taskId: 'custom-id',
                maximumBackoff: 5000,
                maximumAttempts: 5,
                initialBackoff: 500,
                logLevel: 'debug',
            });

            Assert.equal(backoffTask.taskId, 'custom-id');
        });
    });

    Test.group('static run method', function() {
        Test.case('creates and runs task successfully', async function(testContext) {
            const task = taskFailingFirst(testContext, []);

            const result = await BackoffTask.run(task, {
                taskId,
                clock: testContext.clock,
                output: keptOutput().write,
            });

            Assert.equal(result, 'success');
            Assert.count(task.calls, 1);
        });
    });

    Test.group('run method', function() {
        Test.case('succeeds on first attempt', async function(testContext) {
            const task = taskFailingFirst(testContext, []);
            const backoffTask = new BackoffTask(task, {
                taskId,
                clock: testContext.clock,
                output: keptOutput().write,
            });

            const result = await backoffTask.run();

            Assert.equal(result, 'success');
            Assert.count(task.calls, 1);
        });

        Test.case('retries on failure and eventually succeeds', async function(testContext) {
            const clock = testContext.clock;
            const task = taskFailingFirst(testContext, ['Attempt 1 failed']);
            const backoffTask = new BackoffTask(task, {
                taskId,
                initialBackoff: 100,
                clock,
                output: keptOutput().write,
            });

            const resultPromise = backoffTask.run();

            // Run out the backoff delay after the first attempt fails
            await clock.advanceAsynchronously(100);

            const result = await resultPromise;

            Assert.equal(result, 'success');
            Assert.count(task.calls, 2);
        });

        Test.case('fails after max attempts', async function(testContext) {
            const clock = testContext.clock;
            const task = taskAlwaysFailing(testContext, new Error('Task failed'));
            const backoffTask = new BackoffTask(task, {
                taskId,
                maximumAttempts: 2,
                initialBackoff: 100,
                clock,
                output: keptOutput().write,
            });

            const rejection = Assert.rejects(backoffTask.run(), { message: /Task failed/u });

            // Run out the backoff delay after the first attempt fails
            await clock.advanceAsynchronously(100);

            await rejection;
            Assert.count(task.calls, 2);
        });

        Test.case('throws error if already running', async function(testContext) {
            const task = testContext.fake(function() {
                return neverResolves<string>();
            });
            const backoffTask = new BackoffTask(task, {
                taskId,
                clock: testContext.clock,
                output: keptOutput().write,
            });

            // Purposefully not awaiting to test concurrent run
            void backoffTask.run();

            await Assert.rejects(backoffTask.run(), { message: /Task is already running/u });
        });

        Test.case('calculates backoff correctly', async function(testContext) {
            const clock = testContext.clock;
            const task = taskFailingFirst(testContext, ['Attempt 1 failed', 'Attempt 2 failed']);
            const backoffTask = new BackoffTask(task, {
                taskId,
                initialBackoff: 100,
                maximumAttempts: 3,
                clock,
                output: keptOutput().write,
            });

            const resultPromise = backoffTask.run();

            // First backoff should be 100ms (1 * 100): nothing is retried a millisecond before it ends
            await clock.advanceAsynchronously(99);
            Assert.count(task.calls, 1);
            await clock.advanceAsynchronously(1);
            Assert.count(task.calls, 2);

            // Second backoff should be 200ms (2 * 100)
            await clock.advanceAsynchronously(199);
            Assert.count(task.calls, 2);
            await clock.advanceAsynchronously(1);
            Assert.count(task.calls, 3);

            const result = await resultPromise;
            Assert.equal(result, 'success');
        });

        Test.case('respects max backoff', async function(testContext) {
            const clock = testContext.clock;
            const task = taskFailingFirst(testContext, ['Attempt 1 failed']);
            const backoffTask = new BackoffTask(task, {
                taskId,
                initialBackoff: 1000,
                maximumBackoff: 500,
                maximumAttempts: 2,
                clock,
                output: keptOutput().write,
            });

            const resultPromise = backoffTask.run();

            // Should be capped at maximumBackoff of 500, not the initial 1000
            await clock.advanceAsynchronously(499);
            Assert.count(task.calls, 1);
            await clock.advanceAsynchronously(1);
            Assert.count(task.calls, 2);

            const result = await resultPromise;
            Assert.equal(result, 'success');
        });
    });

    Test.group('interrupt method', function() {
        Test.case('interrupts running task', async function(testContext) {
            const clock = testContext.clock;
            let attempts = 0;
            const task = testContext.fake(function(): Promise<string> {
                attempts += 1;
                return attempts === 1 ? Promise.reject(new Error('Attempt 1 failed')) : neverResolves<string>();
            });
            const backoffTask = new BackoffTask(task, {
                taskId,
                maximumAttempts: 3,
                initialBackoff: 100,
                clock,
                output: keptOutput().write,
            });

            const resultPromise = backoffTask.run();

            // Let the first attempt fail, so the task is in its backoff delay
            await clock.advanceAsynchronously(0);

            // Interrupt during delay (before timer completes)
            backoffTask.interrupt();

            await Assert.rejects(resultPromise, { message: /Task was interrupted: test-uuid-123/u });
            Assert.count(task.calls, 1);
        });

        Test.case('clears timeout when interrupting', async function(testContext) {
            const clock = testContext.clock;
            const task = taskAlwaysFailing(testContext, new Error('Failed'));
            const backoffTask = new BackoffTask(task, {
                taskId,
                maximumAttempts: 2,
                initialBackoff: 100,
                clock,
                output: keptOutput().write,
            });

            const resultPromise = backoffTask.run();

            // Let the first attempt fail and start the 100ms backoff delay, stopping just short of its end
            await clock.advanceAsynchronously(99);
            Assert.equal(clock.pendingCount(), 1);

            // Now interrupt while delay is active
            backoffTask.interrupt();

            // The delay's timer was cleared, not left to fire
            Assert.equal(clock.pendingCount(), 0);

            await Assert.rejects(resultPromise, { message: /Task was interrupted/u });
            Assert.count(task.calls, 1);
        });
    });

    Test.group('resetAttempts method', function() {
        Test.case('resets attempt count', async function(testContext) {
            const clock = testContext.clock;
            const output = keptOutput();
            const task = taskAlwaysFailing(testContext, new Error('Failed'));
            const backoffTask = new BackoffTask(task, {
                taskId,
                maximumAttempts: 2,
                initialBackoff: 100,
                clock,
                output: output.write,
            });

            const rejection = Assert.rejects(backoffTask.run(), { message: 'Failed' });

            // Let the first attempt fail, then reset the count while the task waits to retry
            await clock.advanceAsynchronously(0);
            backoffTask.resetAttempts();

            await clock.advanceAsynchronously(200);
            await rejection;

            // The reset count is read in each log line: the attempt after the reset counts as the first again, so
            // two attempts allowed became three made.
            Assert.equal(
                output.lines.map(function(line) {
                    return line[0];
                }),
                [
                    'Task: test-uuid-123:1 Task failed: ',
                    'Task: test-uuid-123:1 Task failed: ',
                    'Task: test-uuid-123:2 Task failed: ',
                ],
            );
            Assert.count(task.calls, 3);
        });
    });

    Test.group('logging', function() {
        Test.case('logs errors by default', async function(testContext) {
            const output = keptOutput();
            const error = new Error('Task failed');
            const task = taskAlwaysFailing(testContext, error);
            const backoffTask = new BackoffTask(task, {
                taskId,
                maximumAttempts: 1,
                clock: testContext.clock,
                output: output.write,
            });

            await Assert.rejects(backoffTask.run());
            Assert.equal(output.lines, [['Task: test-uuid-123:1 Task failed: ', error]]);
        });

        Test.case('logs debug messages when logLevel is debug', async function(testContext) {
            const output = keptOutput();
            const task = taskFailingFirst(testContext, []);
            const backoffTask = new BackoffTask(task, {
                taskId,
                logLevel: 'debug',
                clock: testContext.clock,
                output: output.write,
            });

            await backoffTask.run();

            Assert.equal(output.lines, [['Task: test-uuid-123:1 Running'], ['Task: test-uuid-123:1 Task completed']]);
        });

        Test.case("doesn't log debug messages when logLevel is error", async function(testContext) {
            const output = keptOutput();
            const task = taskFailingFirst(testContext, []);
            const backoffTask = new BackoffTask(task, {
                taskId,
                logLevel: 'error',
                clock: testContext.clock,
                output: output.write,
            });

            await backoffTask.run();

            // A task that succeeds at once has no error to log, and debug lines are held back
            Assert.equal(output.lines, []);
        });

        Test.case('logs waiting message in debug mode', async function(testContext) {
            const clock = testContext.clock;
            const output = keptOutput();
            const task = taskFailingFirst(testContext, ['Attempt 1 failed']);
            const backoffTask = new BackoffTask(task, {
                taskId,
                logLevel: 'debug',
                initialBackoff: 100,
                maximumAttempts: 2,
                clock,
                output: output.write,
            });

            const resultPromise = backoffTask.run();
            await clock.advanceAsynchronously(0);

            Assert.contains(output.lines, ['Task: test-uuid-123:1 Waiting for 100ms before retrying']);

            await clock.advanceAsynchronously(100);
            await resultPromise;
        });
    });

    Test.group('edge cases', function() {
        Test.case('handles task that throws synchronously', async function(testContext) {
            const task = testContext.fake(function(): Promise<string> {
                throw new Error('Sync error');
            });
            const backoffTask = new BackoffTask(task, {
                taskId,
                maximumAttempts: 1,
                clock: testContext.clock,
                output: keptOutput().write,
            });

            await Assert.rejects(backoffTask.run(), { message: /Sync error/u });
        });

        Test.case('handles maximumAttempts of 1', async function(testContext) {
            const task = taskAlwaysFailing(testContext, new Error('Failed'));
            const backoffTask = new BackoffTask(task, {
                taskId,
                maximumAttempts: 1,
                clock: testContext.clock,
                output: keptOutput().write,
            });

            await Assert.rejects(backoffTask.run(), { message: /Failed/u });
            Assert.count(task.calls, 1);
        });

        Test.case('handles zero initial backoff', async function(testContext) {
            const clock = testContext.clock;
            const task = taskFailingFirst(testContext, ['Failed']);
            const backoffTask = new BackoffTask(task, {
                taskId,
                initialBackoff: 0,
                maximumAttempts: 2,
                clock,
                output: keptOutput().write,
            });

            const resultPromise = backoffTask.run();

            // The retry waits 0ms, so it runs without the clock moving at all
            await clock.advanceAsynchronously(0);
            Assert.count(task.calls, 2);
            Assert.equal(clock.nowInMilliseconds(), 0);

            const result = await resultPromise;
            Assert.equal(result, 'success');
        });
    });
});
