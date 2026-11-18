// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import { mock, test } from 'node:test';

// Dependencies - Nexus
import { promiseWithTimeout } from '@nexus/source/coordination/PromiseTimeout';
import { neverResolves } from '@nexus/source/coordination/testing/NeverResolves';

void test('a promise that settles in time passes its value through and clears the timer', async function() {
    const clearing = mock.method(globalThis, 'clearTimeout');
    try {
        // A minute-long timeout: left running, it would hold this file's process open for a minute.
        NodeAssert.equal(await promiseWithTimeout(Promise.resolve('answer'), 60_000, 'the answer'), 'answer');
        NodeAssert.equal(clearing.mock.callCount(), 1);
    }
    finally {
        clearing.mock.restore();
    }
});

void test('a promise that rejects in time passes its own error through and clears the timer', async function() {
    const failure = new Error('queryA ESERVFAIL');
    const clearing = mock.method(globalThis, 'clearTimeout');
    try {
        await NodeAssert.rejects(promiseWithTimeout(Promise.reject(failure), 60_000, 'a lookup'), function(error) {
            return error === failure;
        });
        NodeAssert.equal(clearing.mock.callCount(), 1);
    }
    finally {
        clearing.mock.restore();
    }
});

void test('a promise that never settles rejects once the timeout passes, saying what it waited for', async function() {
    await NodeAssert.rejects(
        promiseWithTimeout(neverResolves<string>(), 10, 'the DNS seed seed.example.'),
        /^Error: Timed out after 10 ms waiting for the DNS seed seed\.example\.$/,
    );
});

void test('a timeout that is negative or not a finite number is refused', function() {
    for(const timeoutInMilliseconds of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
        NodeAssert.throws(
            () => promiseWithTimeout(Promise.resolve(1), timeoutInMilliseconds, 'a value'),
            /timeoutInMilliseconds must be a finite number of at least 0/,
        );
    }
});
