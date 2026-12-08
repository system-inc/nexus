// Dependencies - Nexus
import {
    createDelayedFunction,
    createDelayedUntilIdleFunction,
    createThrottledFunction,
    noOperation,
} from '@nexus/source/coordination/Function';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('noOperation', function() {
    Test.case('runs without throwing', function() {
        // A throw would fail the test.
        noOperation();
    });

    Test.case('stands in for a callback that takes arguments, without a cast', function() {
        const callback: (value: number, label: string) => void = noOperation;
        // A throw would fail the test.
        callback(1, 'one');
    });

    Test.case('swallows a rejection when used as the rejection handler', async function() {
        const swallowed = Promise.reject(new Error('Swallowed on purpose.')).catch(noOperation);
        Assert.equal(await Promise.allSettled([swallowed]), [{ status: 'fulfilled', value: undefined }]);
    });
});

Test.case('delayed, idle and throttled calls follow the given clock', async function(testContext) {
    const calls: string[] = [];
    const say = function(text: string): void {
        calls.push(text);
    };
    const delayed = createDelayedFunction(say, 10, testContext.clock);
    const idle = createDelayedUntilIdleFunction(say, 10, testContext.clock);
    const throttled = createThrottledFunction(say, 10, testContext.clock);
    delayed('scheduled');
    idle('superseded');
    idle('latest');
    throttled('leading');
    throttled('dropped');
    Assert.equal(calls, ['leading']);
    await testContext.clock.advanceAsynchronously(10);
    throttled('next');
    Assert.equal(calls, ['leading', 'scheduled', 'latest', 'next']);
    idle('flushed');
    idle.flush();
    idle('cancelled');
    idle.cancel();
    await testContext.clock.advanceAsynchronously(10);
    Assert.equal(calls, ['leading', 'scheduled', 'latest', 'next', 'flushed']);
    Assert.equal(testContext.clock.pendingCount(), 0);
});
