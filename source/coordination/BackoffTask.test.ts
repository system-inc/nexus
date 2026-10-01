// Dependencies - Nexus
import { BackoffTask } from '@nexus/source/coordination/BackoffTask';
import { neverResolves } from '@nexus/source/coordination/testing/NeverResolves';

// Mock crypto.randomUUID
Object.defineProperty(global, 'crypto', {
    value: {
        randomUUID: jest.fn(() => 'test-uuid-123'),
    },
});

describe('BackoffTask', function() {
    let consoleLogSpy: jest.SpyInstance;

    beforeEach(function() {
        jest.clearAllTimers();
        jest.useFakeTimers();
        consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
        jest.spyOn(global, 'setTimeout');
        jest.spyOn(global, 'clearTimeout');
    });

    afterEach(function() {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    describe('constructor', function() {
        it('should create task with default options', function() {
            const task = jest.fn();
            const backoffTask = new BackoffTask(task);

            expect(backoffTask.taskId).toBe('test-uuid-123');
        });

        it('should create task with custom options', function() {
            const task = jest.fn();
            const backoffTask = new BackoffTask(task, {
                taskId: 'custom-id',
                maximumBackoff: 5000,
                maximumAttempts: 5,
                initialBackoff: 500,
                logLevel: 'debug',
            });

            expect(backoffTask.taskId).toBe('custom-id');
        });
    });

    describe('static run method', function() {
        it('should create and run task successfully', async function() {
            const task = jest.fn().mockResolvedValue('success');

            const resultPromise = BackoffTask.run(task);
            await Promise.resolve(); // Allow task to start
            const result = await resultPromise;

            expect(result).toBe('success');
            expect(task).toHaveBeenCalledTimes(1);
        });
    });

    describe('run method', function() {
        it('should succeed on first attempt', async function() {
            const task = jest.fn().mockResolvedValue('success');
            const backoffTask = new BackoffTask(task);

            const resultPromise = backoffTask.run();
            await Promise.resolve(); // Allow task to start
            const result = await resultPromise;

            expect(result).toBe('success');
            expect(task).toHaveBeenCalledTimes(1);
        });

        it('should retry on failure and eventually succeed', async function() {
            const task = jest.fn().mockRejectedValueOnce(new Error('Attempt 1 failed')).mockResolvedValue('success');

            const backoffTask = new BackoffTask(task, { initialBackoff: 100 });

            const resultPromise = backoffTask.run();

            // Wait for first attempt to fail
            await Promise.resolve();

            // Advance time for backoff delay
            jest.advanceTimersByTime(100);

            const result = await resultPromise;

            expect(result).toBe('success');
            expect(task).toHaveBeenCalledTimes(2);
        });

        it('should fail after max attempts', async function() {
            const error = new Error('Task failed');
            const task = jest.fn().mockRejectedValue(error);
            const backoffTask = new BackoffTask(task, {
                maximumAttempts: 2,
                initialBackoff: 100,
            });

            const resultPromise = backoffTask.run();

            // Wait for first attempt to fail
            await Promise.resolve();

            // Advance time for backoff delay
            jest.advanceTimersByTime(100);

            await expect(resultPromise).rejects.toThrow('Task failed');
            expect(task).toHaveBeenCalledTimes(2);
        });

        it('should throw error if already running', async function() {
            const task = jest.fn().mockImplementation(neverResolves);
            const backoffTask = new BackoffTask(task);

            // Purposefully not awaiting to test concurrent run
            void backoffTask.run();

            await expect(backoffTask.run()).rejects.toThrow('Task is already running');
        });

        it('should calculate backoff correctly', async function() {
            const task = jest
                .fn()
                .mockRejectedValueOnce(new Error('Attempt 1 failed'))
                .mockRejectedValueOnce(new Error('Attempt 2 failed'))
                .mockResolvedValue('success');

            const backoffTask = new BackoffTask(task, {
                initialBackoff: 100,
                maximumAttempts: 3,
            });

            const resultPromise = backoffTask.run();

            // Wait for first attempt to fail
            await Promise.resolve();

            // First backoff should be 100ms (1 * 100)
            expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 100);

            // Advance time for first backoff and allow second attempt
            jest.advanceTimersByTime(100);
            await Promise.resolve();
            await Promise.resolve(); // Allow second attempt to fail

            // Second backoff should be 200ms (2 * 100)
            expect(setTimeout).toHaveBeenLastCalledWith(expect.any(Function), 200);

            // Advance time for second backoff
            jest.advanceTimersByTime(200);

            const result = await resultPromise;
            expect(result).toBe('success');
        });

        it('should respect max backoff', async function() {
            const task = jest.fn().mockRejectedValueOnce(new Error('Attempt 1 failed')).mockResolvedValue('success');

            const backoffTask = new BackoffTask(task, {
                initialBackoff: 1000,
                maximumBackoff: 500,
                maximumAttempts: 2,
            });

            const resultPromise = backoffTask.run();

            await jest.runOnlyPendingTimersAsync();

            // Should be capped at maximumBackoff of 500
            expect(setTimeout).toHaveBeenLastCalledWith(expect.any(Function), 500);
            await jest.runOnlyPendingTimersAsync();

            const result = await resultPromise;
            expect(result).toBe('success');
        });
    });

    describe('interrupt method', function() {
        it('should interrupt running task', async function() {
            const task = jest
                .fn()
                .mockRejectedValueOnce(new Error('Attempt 1 failed'))
                .mockImplementation(neverResolves);

            const backoffTask = new BackoffTask(task, {
                maximumAttempts: 3,
                initialBackoff: 100,
            });

            const resultPromise = backoffTask.run();

            // Wait for first attempt to fail
            await Promise.resolve();

            // Interrupt during delay (before timer completes)
            backoffTask.interrupt();

            await expect(resultPromise).rejects.toThrow('Task was interrupted: test-uuid-123');
        });

        it('should clear timeout when interrupting', async function() {
            const task = jest.fn().mockRejectedValue(new Error('Failed'));
            const backoffTask = new BackoffTask(task, {
                maximumAttempts: 2,
                initialBackoff: 100,
            });

            const resultPromise = backoffTask.run();

            // Wait for first attempt to fail and start backoff delay
            await Promise.resolve();

            // Verify setTimeout was called for the backoff
            expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 100);

            // Now interrupt while delay is active
            backoffTask.interrupt();

            // Verify clearTimeout was called (spy was set up in beforeEach)
            expect(global.clearTimeout).toHaveBeenCalled();

            await expect(resultPromise).rejects.toThrow('Task was interrupted');
        });
    });

    describe('resetAttempts method', function() {
        it('should reset attempt count', function() {
            const task = jest.fn();
            const backoffTask = new BackoffTask(task);

            // Reach through the private field via a structural cast to test
            const internals = backoffTask as unknown as {
                attemptCount: number;
            };
            internals.attemptCount = 5;

            backoffTask.resetAttempts();

            expect(internals.attemptCount).toBe(0);
        });
    });

    describe('logging', function() {
        it('should log errors by default', async function() {
            const error = new Error('Task failed');
            const task = jest.fn().mockRejectedValue(error);
            const backoffTask = new BackoffTask(task, { maximumAttempts: 1 });

            const resultPromise = backoffTask.run();
            await Promise.resolve(); // Allow task to start

            await expect(resultPromise).rejects.toThrow();
            expect(consoleLogSpy).toHaveBeenCalledWith('Task: test-uuid-123:1 Task failed: ', error);
        });

        it('should log debug messages when logLevel is debug', async function() {
            const task = jest.fn().mockResolvedValue('success');
            const backoffTask = new BackoffTask(task, { logLevel: 'debug' });

            const resultPromise = backoffTask.run();
            await Promise.resolve(); // Allow task to start
            await resultPromise;

            expect(consoleLogSpy).toHaveBeenCalledWith('Task: test-uuid-123:1 Running');
            expect(consoleLogSpy).toHaveBeenCalledWith('Task: test-uuid-123:1 Task completed');
        });

        it('should not log debug messages when logLevel is error', async function() {
            const task = jest.fn().mockResolvedValue('success');
            const backoffTask = new BackoffTask(task, { logLevel: 'error' });

            const resultPromise = backoffTask.run();
            await Promise.resolve(); // Allow task to start
            await resultPromise;

            expect(consoleLogSpy).not.toHaveBeenCalledWith('Task: test-uuid-123:1 Running');
            expect(consoleLogSpy).not.toHaveBeenCalledWith('Task: test-uuid-123:1 Task completed');
        });

        it('should log waiting message in debug mode', async function() {
            const task = jest.fn().mockRejectedValueOnce(new Error('Attempt 1 failed')).mockResolvedValue('success');

            const backoffTask = new BackoffTask(task, {
                logLevel: 'debug',
                initialBackoff: 100,
                maximumAttempts: 2,
            });

            const resultPromise = backoffTask.run();
            await jest.runOnlyPendingTimersAsync();

            expect(consoleLogSpy).toHaveBeenCalledWith('Task: test-uuid-123:1 Waiting for 100ms before retrying');

            await jest.runOnlyPendingTimersAsync();
            await resultPromise;
        });
    });

    describe('edge cases', function() {
        it('should handle task that throws synchronously', async function() {
            const task = jest.fn().mockImplementation(function() {
                throw new Error('Sync error');
            });
            const backoffTask = new BackoffTask(task, { maximumAttempts: 1 });

            const resultPromise = backoffTask.run();
            await Promise.resolve(); // Allow task to start

            await expect(resultPromise).rejects.toThrow('Sync error');
        });

        it('should handle maximumAttempts of 1', async function() {
            const task = jest.fn().mockRejectedValue(new Error('Failed'));
            const backoffTask = new BackoffTask(task, { maximumAttempts: 1 });

            const resultPromise = backoffTask.run();
            await Promise.resolve(); // Allow task to start

            await expect(resultPromise).rejects.toThrow('Failed');
            expect(task).toHaveBeenCalledTimes(1);
        });

        it('should handle zero initial backoff', async function() {
            const task = jest.fn().mockRejectedValueOnce(new Error('Failed')).mockResolvedValue('success');

            const backoffTask = new BackoffTask(task, {
                initialBackoff: 0,
                maximumAttempts: 2,
            });

            const resultPromise = backoffTask.run();

            // Wait for first attempt to fail
            await Promise.resolve();

            // Advance time for backoff delay (0ms)
            jest.advanceTimersByTime(0);

            const result = await resultPromise;

            expect(result).toBe('success');
            expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), 0);
        });
    });
});
