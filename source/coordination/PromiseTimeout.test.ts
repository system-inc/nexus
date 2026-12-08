// Dependencies - Nexus
import { promiseWithTimeout } from '@nexus/source/coordination/PromiseTimeout';
import { neverResolves } from '@nexus/source/coordination/testing/NeverResolves';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// How many timers the process holds open now, read from the process itself rather than from a patched setTimeout.
function openTimers(): number {
    return process.getActiveResourcesInfo().filter(function(resource) {
        return resource === 'Timeout';
    }).length;
}

Test.case('a promise that settles in time passes its value through and clears the timer', async function() {
    const timersBefore = openTimers();
    // A minute-long timeout: left running, it would hold this file's process open for a minute.
    Assert.equal(await promiseWithTimeout(Promise.resolve('answer'), 60_000, 'the answer'), 'answer');
    Assert.equal(openTimers(), timersBefore);
});

Test.case('a promise that rejects in time passes its own error through and clears the timer', async function() {
    const failure = new Error('queryA ESERVFAIL');
    const timersBefore = openTimers();
    const rejection = await Assert.rejects(promiseWithTimeout(Promise.reject(failure), 60_000, 'a lookup'));
    Assert.same(rejection, failure);
    Assert.equal(openTimers(), timersBefore);
});

Test.case('a promise that never settles rejects once the timeout passes, saying what it waited for', async function() {
    await Assert.rejects(promiseWithTimeout(neverResolves<string>(), 10, 'the DNS seed seed.example.'), {
        message: /^Timed out after 10 ms waiting for the DNS seed seed\.example\.$/,
    });
});

Test.case('a timeout that is negative or not a finite number is refused', function() {
    for(const timeoutInMilliseconds of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        Assert.throws(() => promiseWithTimeout(Promise.resolve(1), timeoutInMilliseconds, 'a value'), {
            message: /timeoutInMilliseconds must be a finite number of at least 0/,
        });
    }
});

Test.case('holds a long deadline until its clock reaches it', async function(testContext) {
    const wait = 0x8000_0000;
    const rejection = Assert.rejects(promiseWithTimeout(neverResolves(), wait, 'the answer', testContext.clock), {
        message: /Timed out after 2147483648 ms waiting for the answer/u,
    });
    await testContext.clock.advanceAsynchronously(wait - 1);
    Assert.equal(testContext.clock.pendingCount(), 1);
    await testContext.clock.advanceAsynchronously(1);
    await rejection;
    Assert.equal(testContext.clock.pendingCount(), 0);
});
