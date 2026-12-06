/*
 * Test support for the coordination primitives, which is why it sits beside them rather than
 * inside one of them. The primitives themselves import nothing, so that a failing semaphore test
 * is a fact about the semaphore and not about whatever it borrowed to observe itself. A shared
 * test helper is a different relationship from a shared primitive, and this folder draws that line.
 */

/**
 * Resolves on the next turn of the event loop, so work the engine has already queued gets a chance
 * to run before the caller looks at the result.
 *
 * A test that has just triggered a resolution cannot observe it on the following line: the waiting
 * side wakes up in a queue the engine only visits once the current run of code finishes. Awaiting
 * this is the pause that lets it get there.
 *
 * This yields a turn and nothing more. It makes no claim about what finished, because it cannot
 * know. If a site ever needs two turns, await it twice.
 *
 * It waits on `setImmediate` rather than a timer, so there is no clock to move and no span to
 * choose: the check phase comes after every promise continuation already queued has run, and the
 * handle is gone the moment it fires, so nothing is left open when the test ends.
 *
 * @example
 * semaphore.release();
 * await nextEventLoopTurn(); // The waiter's continuation runs here
 * Assert.equal(acquisitionOrder, [1, 2, 3]);
 */
export function nextEventLoopTurn(): Promise<void> {
    return new Promise(function(resolve) {
        setImmediate(resolve);
    });
}
