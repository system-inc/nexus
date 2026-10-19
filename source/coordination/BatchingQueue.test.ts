// Dependencies - Nexus
import { BatchingQueue } from '@nexus/source/coordination/BatchingQueue';

describe('BatchingQueue', function() {
    // A mock with no implementation returns undefined, so its type says so. Typed `=> void`, it would be
    // passed where the queue reads the return, and void may hide a value (adamic/no-void-widening)
    let onFlushSpy: jest.MockedFunction<(items: string[]) => undefined>;

    beforeEach(function() {
        jest.useFakeTimers();
        onFlushSpy = jest.fn<undefined, [string[]]>();
    });

    afterEach(function() {
        jest.useRealTimers();
        jest.clearAllMocks();
    });

    describe('constructor', function() {
        it('should create queue with specified parameters', function() {
            const queue = new BatchingQueue(1000, onFlushSpy, 10);
            expect(queue).toBeInstanceOf(BatchingQueue);
        });

        it('should create queue without maximumBatchSize', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);
            expect(queue).toBeInstanceOf(BatchingQueue);
        });
    });

    describe('push method', function() {
        it('should add item to queue', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.push('item1');

            expect(onFlushSpy).not.toHaveBeenCalled();
        });

        it('should flush when maximumBatchSize is reached', function() {
            const queue = new BatchingQueue(1000, onFlushSpy, 2);

            queue.push('item1');
            expect(onFlushSpy).not.toHaveBeenCalled();

            queue.push('item2');
            expect(onFlushSpy).toHaveBeenCalledWith(['item1', 'item2']);
        });

        it('should reset timeout when new item is added', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.push('item1');
            jest.advanceTimersByTime(500);

            queue.push('item2');
            jest.advanceTimersByTime(500);

            // Should not flush yet as timeout was reset
            expect(onFlushSpy).not.toHaveBeenCalled();

            jest.advanceTimersByTime(500);
            expect(onFlushSpy).toHaveBeenCalledWith(['item1', 'item2']);
        });

        it('should not push items when canceled', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.cancel();
            queue.push('item1');

            jest.advanceTimersByTime(1000);
            expect(onFlushSpy).not.toHaveBeenCalled();
        });
    });

    describe('timeout flushing', function() {
        it('should flush after timeout duration', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.push('item1');
            expect(onFlushSpy).not.toHaveBeenCalled();

            jest.advanceTimersByTime(1000);
            expect(onFlushSpy).toHaveBeenCalledWith(['item1']);
        });

        it('should flush multiple items after timeout', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.push('item1');
            queue.push('item2');
            queue.push('item3');

            jest.advanceTimersByTime(1000);
            expect(onFlushSpy).toHaveBeenCalledWith(['item1', 'item2', 'item3']);
        });

        it('should handle different timeout durations', function() {
            const queue = new BatchingQueue(500, onFlushSpy);

            queue.push('item1');

            jest.advanceTimersByTime(400);
            expect(onFlushSpy).not.toHaveBeenCalled();

            jest.advanceTimersByTime(100);
            expect(onFlushSpy).toHaveBeenCalledWith(['item1']);
        });
    });

    describe('flush method', function() {
        it('should flush items immediately', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.push('item1');
            queue.push('item2');
            queue.flush();

            expect(onFlushSpy).toHaveBeenCalledWith(['item1', 'item2']);
        });

        it('should clear timeout when flushing manually', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.push('item1');
            queue.flush();

            // Advance time to see if timeout still fires
            jest.advanceTimersByTime(1000);

            expect(onFlushSpy).toHaveBeenCalledTimes(1);
        });

        it('should not flush when queue is empty', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.flush();

            expect(onFlushSpy).not.toHaveBeenCalled();
        });

        it('should clear queue after flushing', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.push('item1');
            queue.flush();
            queue.flush(); // Second flush should do nothing

            expect(onFlushSpy).toHaveBeenCalledTimes(1);
            expect(onFlushSpy).toHaveBeenCalledWith(['item1']);
        });
    });

    describe('cancel method', function() {
        it('should cancel queue and clear items', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.push('item1');
            queue.push('item2');
            queue.cancel();

            jest.advanceTimersByTime(1000);
            expect(onFlushSpy).not.toHaveBeenCalled();
        });

        it('should clear timeout when canceling', function() {
            const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.push('item1');
            queue.cancel();

            expect(clearTimeoutSpy).toHaveBeenCalled();
        });

        it('should prevent new items from being added after cancel', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.cancel();
            queue.push('item1');

            jest.advanceTimersByTime(1000);
            expect(onFlushSpy).not.toHaveBeenCalled();
        });
    });

    describe('reset method', function() {
        it('should reset canceled state', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.cancel();
            queue.reset();
            queue.push('item1');

            jest.advanceTimersByTime(1000);
            expect(onFlushSpy).toHaveBeenCalledWith(['item1']);
        });
    });

    describe('complex scenarios', function() {
        it('should handle mixed push and flush operations', function() {
            const queue = new BatchingQueue(1000, onFlushSpy, 3);

            queue.push('item1');
            queue.push('item2');

            // Manual flush
            queue.flush();
            expect(onFlushSpy).toHaveBeenNthCalledWith(1, ['item1', 'item2']);

            // Add more items
            queue.push('item3');
            queue.push('item4');
            queue.push('item5'); // Should trigger maximumBatchSize flush

            expect(onFlushSpy).toHaveBeenNthCalledWith(2, ['item3', 'item4', 'item5']);
            expect(onFlushSpy).toHaveBeenCalledTimes(2);
        });

        it('should handle rapid consecutive pushes under maximumBatchSize', function() {
            const queue = new BatchingQueue(1000, onFlushSpy, 5);

            queue.push('item1');
            queue.push('item2');
            queue.push('item3');

            jest.advanceTimersByTime(1000);
            expect(onFlushSpy).toHaveBeenCalledWith(['item1', 'item2', 'item3']);
        });

        it('should handle timeout after maximumBatchSize flush', function() {
            const queue = new BatchingQueue(1000, onFlushSpy, 2);

            // Trigger maximumBatchSize flush
            queue.push('item1');
            queue.push('item2');
            expect(onFlushSpy).toHaveBeenCalledWith(['item1', 'item2']);

            // Add new item that should flush on timeout
            queue.push('item3');
            jest.advanceTimersByTime(1000);
            expect(onFlushSpy).toHaveBeenCalledWith(['item3']);

            expect(onFlushSpy).toHaveBeenCalledTimes(2);
        });

        it('should handle multiple timeout resets', function() {
            const queue = new BatchingQueue(1000, onFlushSpy);

            queue.push('item1');
            jest.advanceTimersByTime(500);

            queue.push('item2');
            jest.advanceTimersByTime(500);

            queue.push('item3');
            jest.advanceTimersByTime(500);

            // Should not have flushed yet
            expect(onFlushSpy).not.toHaveBeenCalled();

            jest.advanceTimersByTime(500);
            expect(onFlushSpy).toHaveBeenCalledWith(['item1', 'item2', 'item3']);
        });
    });

    describe('edge cases', function() {
        it('should handle zero timeout duration', function() {
            const queue = new BatchingQueue(0, onFlushSpy);

            queue.push('item1');
            jest.advanceTimersByTime(0);

            expect(onFlushSpy).toHaveBeenCalledWith(['item1']);
        });

        it('should handle maximumBatchSize of 1', function() {
            const queue = new BatchingQueue(1000, onFlushSpy, 1);

            queue.push('item1');
            expect(onFlushSpy).toHaveBeenCalledWith(['item1']);

            queue.push('item2');
            expect(onFlushSpy).toHaveBeenCalledWith(['item2']);

            expect(onFlushSpy).toHaveBeenCalledTimes(2);
        });

        it('should handle onFlush callback throwing error', function() {
            const errorCallback = jest.fn().mockImplementation(function() {
                throw new Error('Flush error');
            });
            const queue = new BatchingQueue(1000, errorCallback);

            expect(function() {
                queue.push('item1');
                queue.flush();
            }).toThrow('Flush error');
        });

        it('should handle different data types', function() {
            const numberQueue = new BatchingQueue<number>(1000, jest.fn());
            const objectQueue = new BatchingQueue<{ id: number }>(1000, jest.fn());

            numberQueue.push(1);
            objectQueue.push({ id: 1 });

            // Should not throw errors
            expect(function() {
                numberQueue.flush();
                objectQueue.flush();
            }).not.toThrow();
        });
    });
});
