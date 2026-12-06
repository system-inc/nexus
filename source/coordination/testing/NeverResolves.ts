/*
 * Test support for the coordination primitives, which is why it sits beside them rather than
 * inside one of them. Same relationship as `NextEventLoopTurn.ts` in this folder: a shared test
 * helper, not a shared primitive, so no primitive imports it.
 */

/**
 * Returns a promise that never settles: it neither resolves nor rejects, for as long as the process
 * runs.
 *
 * Reach for it when a test needs work that is still in flight at the moment it looks, such as a
 * member a barrier must keep waiting on, or a task that must still be running when it is cancelled.
 * The name says what the promise is for, where an inline executor with an empty body leaves the
 * reader to work out whether the emptiness was the point.
 *
 * Nothing holds the event loop open on its behalf. A test that awaits it directly will hang, so
 * hand it to the code under test and assert on what that code does while it waits.
 *
 * @example
 * const barrier = new PromiseBarrier();
 * barrier.add(neverResolves());
 * Assert.equal(barrier.size, 1); // Still waiting, and always will be
 */
export function neverResolves<T = void>(): Promise<T> {
    return new Promise<T>(function() {
        // The executor never calls resolve or reject, and that is the whole contract: holding no
        // reference to either means nothing can ever settle this promise.
    });
}
