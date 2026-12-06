// Dependencies - Nexus
import { BatchingQueue } from '@nexus/source/coordination/BatchingQueue';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// What a queue under test flushed: the callback to hand it, typed as the queue takes it, and each batch it was called
// with, oldest first.
interface FlushRecorderInterface<Item> {
    readonly onFlush: (items: Item[]) => void | Promise<void>;
    readonly batches: Item[][];
}

function flushRecorder<Item>(): FlushRecorderInterface<Item> {
    const batches: Item[][] = [];
    return {
        onFlush: function(items) {
            batches.push(items);
        },
        batches,
    };
}

Test.group('BatchingQueue', function() {
    Test.group('constructor', function() {
        Test.case('creates queue with specified parameters', function(testContext) {
            const queue = new BatchingQueue(1000, flushRecorder<string>().onFlush, 10, testContext.clock);
            Assert.instanceOf(queue, BatchingQueue);
        });

        Test.case('creates queue without maximumBatchSize', function() {
            const queue = new BatchingQueue(1000, flushRecorder<string>().onFlush);
            Assert.instanceOf(queue, BatchingQueue);
        });
    });

    Test.group('push method', function() {
        Test.case('adds item to queue', function(testContext) {
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, testContext.clock);

            queue.push('item1');

            Assert.equal(flushes.batches, []);
        });

        Test.case('flushes when maximumBatchSize is reached', function(testContext) {
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, 2, testContext.clock);

            queue.push('item1');
            Assert.equal(flushes.batches, []);

            queue.push('item2');
            Assert.equal(flushes.batches, [['item1', 'item2']]);
        });

        Test.case('resets timeout when new item is added', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, clock);

            queue.push('item1');
            clock.advance(500);

            queue.push('item2');
            clock.advance(500);

            // Should not flush yet as timeout was reset
            Assert.equal(flushes.batches, []);

            clock.advance(500);
            Assert.equal(flushes.batches, [['item1', 'item2']]);
        });

        Test.case("doesn't push items when canceled", function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, clock);

            queue.cancel();
            queue.push('item1');

            clock.advance(1000);
            Assert.equal(flushes.batches, []);
        });
    });

    Test.group('timeout flushing', function() {
        Test.case('flushes after timeout duration', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, clock);

            queue.push('item1');
            Assert.equal(flushes.batches, []);

            clock.advance(1000);
            Assert.equal(flushes.batches, [['item1']]);
        });

        Test.case('flushes multiple items after timeout', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, clock);

            queue.push('item1');
            queue.push('item2');
            queue.push('item3');

            clock.advance(1000);
            Assert.equal(flushes.batches, [['item1', 'item2', 'item3']]);
        });

        Test.case('handles different timeout durations', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(500, flushes.onFlush, undefined, clock);

            queue.push('item1');

            clock.advance(400);
            Assert.equal(flushes.batches, []);

            clock.advance(100);
            Assert.equal(flushes.batches, [['item1']]);
        });
    });

    Test.group('flush method', function() {
        Test.case('flushes items immediately', function(testContext) {
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, testContext.clock);

            queue.push('item1');
            queue.push('item2');
            queue.flush();

            Assert.equal(flushes.batches, [['item1', 'item2']]);
        });

        Test.case('clears timeout when flushing manually', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, clock);

            queue.push('item1');
            queue.flush();
            Assert.equal(clock.pendingCount(), 0);

            // Advance time to see if timeout still fires
            clock.advance(1000);

            Assert.count(flushes.batches, 1);
        });

        Test.case("doesn't flush when queue is empty", function(testContext) {
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, testContext.clock);

            queue.flush();

            Assert.equal(flushes.batches, []);
        });

        Test.case('clears queue after flushing', function(testContext) {
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, testContext.clock);

            queue.push('item1');
            queue.flush();
            queue.flush(); // Second flush should do nothing

            Assert.equal(flushes.batches, [['item1']]);
        });
    });

    Test.group('cancel method', function() {
        Test.case('cancels queue and clears items', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, clock);

            queue.push('item1');
            queue.push('item2');
            queue.cancel();

            clock.advance(1000);
            Assert.equal(flushes.batches, []);
        });

        Test.case('clears timeout when canceling', function(testContext) {
            const clock = testContext.clock;
            const queue = new BatchingQueue(1000, flushRecorder<string>().onFlush, undefined, clock);

            queue.push('item1');
            Assert.equal(clock.pendingCount(), 1);
            queue.cancel();

            Assert.equal(clock.pendingCount(), 0);
        });

        Test.case('prevents new items from being added after cancel', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, clock);

            queue.cancel();
            queue.push('item1');

            clock.advance(1000);
            Assert.equal(flushes.batches, []);
        });
    });

    Test.group('reset method', function() {
        Test.case('resets canceled state', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, clock);

            queue.cancel();
            queue.reset();
            queue.push('item1');

            clock.advance(1000);
            Assert.equal(flushes.batches, [['item1']]);
        });
    });

    Test.group('complex scenarios', function() {
        Test.case('handles mixed push and flush operations', function(testContext) {
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, 3, testContext.clock);

            queue.push('item1');
            queue.push('item2');

            // Manual flush
            queue.flush();
            Assert.equal(flushes.batches, [['item1', 'item2']]);

            // Add more items
            queue.push('item3');
            queue.push('item4');
            queue.push('item5'); // Should trigger maximumBatchSize flush

            Assert.equal(flushes.batches, [
                ['item1', 'item2'],
                ['item3', 'item4', 'item5'],
            ]);
        });

        Test.case('handles rapid consecutive pushes under maximumBatchSize', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, 5, clock);

            queue.push('item1');
            queue.push('item2');
            queue.push('item3');

            clock.advance(1000);
            Assert.equal(flushes.batches, [['item1', 'item2', 'item3']]);
        });

        Test.case('handles timeout after maximumBatchSize flush', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, 2, clock);

            // Trigger maximumBatchSize flush
            queue.push('item1');
            queue.push('item2');
            Assert.equal(flushes.batches, [['item1', 'item2']]);

            // Add new item that should flush on timeout
            queue.push('item3');
            clock.advance(1000);
            Assert.equal(flushes.batches, [['item1', 'item2'], ['item3']]);
        });

        Test.case('handles multiple timeout resets', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, undefined, clock);

            queue.push('item1');
            clock.advance(500);

            queue.push('item2');
            clock.advance(500);

            queue.push('item3');
            clock.advance(500);

            // Should not have flushed yet
            Assert.equal(flushes.batches, []);

            clock.advance(500);
            Assert.equal(flushes.batches, [['item1', 'item2', 'item3']]);
        });
    });

    Test.group('edge cases', function() {
        Test.case('handles zero timeout duration', function(testContext) {
            const clock = testContext.clock;
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(0, flushes.onFlush, undefined, clock);

            queue.push('item1');
            clock.advance(0);

            Assert.equal(flushes.batches, [['item1']]);
        });

        Test.case('handles maximumBatchSize of 1', function(testContext) {
            const flushes = flushRecorder<string>();
            const queue = new BatchingQueue(1000, flushes.onFlush, 1, testContext.clock);

            queue.push('item1');
            Assert.equal(flushes.batches, [['item1']]);

            queue.push('item2');
            Assert.equal(flushes.batches, [['item1'], ['item2']]);
        });

        Test.case('handles onFlush callback throwing error', function(testContext) {
            const errorCallback = testContext.fake(function(): never {
                throw new Error('Flush error');
            });
            const queue = new BatchingQueue<string>(1000, errorCallback, undefined, testContext.clock);

            Assert.throws(
                function() {
                    queue.push('item1');
                    queue.flush();
                },
                { message: /Flush error/u },
            );
            Assert.count(errorCallback.calls, 1);
        });

        Test.case('handles different data types', function(testContext) {
            const clock = testContext.clock;
            const numberFlushes = flushRecorder<number>();
            const objectFlushes = flushRecorder<{ id: number }>();
            const numberQueue = new BatchingQueue(1000, numberFlushes.onFlush, undefined, clock);
            const objectQueue = new BatchingQueue(1000, objectFlushes.onFlush, undefined, clock);

            numberQueue.push(1);
            objectQueue.push({ id: 1 });

            numberQueue.flush();
            objectQueue.flush();

            Assert.equal(numberFlushes.batches, [[1]]);
            Assert.equal(objectFlushes.batches, [[{ id: 1 }]]);
        });
    });
});
