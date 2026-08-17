/**
 * Waits for a duration in milliseconds, resolving rather than blocking.
 *
 * Reach for it with `await` when an async function needs a brief gap, such as yielding to the browser
 * before reading layout that depends on a paint.
 *
 * @example
 * await delay(200); // Continues 200ms later
 */
export function delay(durationInMilliseconds: number): Promise<void> {
    return new Promise(function (resolve) {
        setTimeout(resolve, durationInMilliseconds);
    });
}

/**
 * A delayed-until-idle function, callable like the function it wraps, carrying two controls for
 * settling the pending invocation manually.
 *
 * `flush` runs the pending invocation immediately with the most recent arguments and clears the timer.
 * Reach for it on unmount or before navigation when the trailing call needs to actually land, since a
 * cleanup that only cancels would lose the user's last few hundred milliseconds of input.
 *
 * `cancel` discards the pending invocation without running it, for when the pending value is no longer
 * relevant. Both are no-ops when no invocation is pending.
 */
export interface DelayedUntilIdleFunctionInterface<T extends (...functionArguments: never[]) => void> {
    (...functionToInvokeArguments: Parameters<T>): void;
    flush: () => void;
    cancel: () => void;
}

/**
 * Wraps a function so rapid repeat calls collapse into a single invocation, fired once the idle
 * delay has passed without further calls.
 *
 * Every call resets the timer and replaces the pending arguments, so the function fires once with the
 * most recent values seen before the caller went idle. This is the "wait until the user stops typing,
 * scrolling, or dragging" shape. Contrast `createThrottledFunction` below, which fires on the leading
 * edge and drops the rest.
 *
 * @example
 * const saveWhenIdle = createDelayedUntilIdleFunction(save, 500);
 * saveWhenIdle(draft); // Fires 500ms after the last call, not this one
 * saveWhenIdle.flush(); // Or land it now, on unmount
 */
export function createDelayedUntilIdleFunction<T extends (...functionArguments: never[]) => void>(
    functionToInvoke: T,
    idleDelayInMilliseconds: number,
): DelayedUntilIdleFunctionInterface<T> {
    // These two are the entire state machine, shared by the wrapper, the timer body, flush, and cancel.
    // timeoutHandle is non-null exactly when an invocation is pending, and pendingArguments carries what
    // that invocation would receive. They move in lockstep, so any path that ends the pending invocation
    // (timer fire, flush, cancel) must clear both.
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    let pendingArguments: Parameters<T> | null = null;

    function clearPendingTimeout() {
        if(timeoutHandle !== null) {
            clearTimeout(timeoutHandle);
            timeoutHandle = null;
        }
    }

    function delayedUntilIdle(...executedFunctionArguments: Parameters<T>) {
        // Restart the trailing-idle window, wiping the previous timer and replacing the pending
        // arguments
        clearPendingTimeout();
        pendingArguments = executedFunctionArguments;
        timeoutHandle = setTimeout(function () {
            // Snapshot and null the state before invoking, so the slot is empty while functionToInvoke
            // runs. If the wrapped function synchronously schedules a fresh call (rare, but possible
            // when the side effect feeds back into the same input) that call lands in a clean slot
            // rather than colliding with the one about to run.
            timeoutHandle = null;
            const argumentsToInvoke = pendingArguments;
            pendingArguments = null;
            if(argumentsToInvoke !== null) functionToInvoke(...argumentsToInvoke);
        }, idleDelayInMilliseconds);
    }

    // Run the pending invocation now instead of waiting out the idle window. Same snapshot-and-null
    // discipline as the timer body, so a re-entrant call cannot double-fire on leftover arguments.
    delayedUntilIdle.flush = function flush() {
        clearPendingTimeout();
        const argumentsToInvoke = pendingArguments;
        pendingArguments = null;
        if(argumentsToInvoke !== null) functionToInvoke(...argumentsToInvoke);
    };

    // Drop the pending invocation when its value is known to be stale, killing the timer and
    // discarding the queued arguments
    delayedUntilIdle.cancel = function cancel() {
        clearPendingTimeout();
        pendingArguments = null;
    };

    return delayedUntilIdle;
}

/**
 * Wraps a function so every call fires after a fixed delay, regardless of what else happens
 * meanwhile.
 *
 * Calls are not coalesced. Each one schedules its own invocation, so ten calls produce ten deferred
 * invocations. This is the "always defer this work" shape, and it is the one to avoid when the goal is
 * to reduce how often something runs. Reach for `createDelayedUntilIdleFunction` or
 * `createThrottledFunction` for that. There is no handle to cancel a scheduled invocation.
 *
 * @example
 * const notifyLater = createDelayedFunction(notify, 1000);
 * notifyLater('saved'); // Fires 1s from now
 */
export function createDelayedFunction<T extends (...functionArguments: never[]) => void>(
    functionToInvoke: T,
    delayInMilliseconds: number,
): (...functionToInvokeArguments: Parameters<T>) => void {
    return function delayed(...executedFunctionArguments: Parameters<T>) {
        setTimeout(function () {
            functionToInvoke(...executedFunctionArguments);
        }, delayInMilliseconds);
    };
}

/**
 * Wraps a function so calls are rate-limited to at most one per interval.
 *
 * The first call in a burst fires immediately and the rest of the window is dropped, which is the
 * "respond right away, but no more often than this" shape, well suited to rapid scroll or resize events
 * that must not queue a backlog.
 *
 * Dropped calls are gone rather than deferred, so the final call of a burst never lands unless it
 * happens to open a new window. Where the last value is the one that matters, reach for
 * `createDelayedUntilIdleFunction` above instead.
 *
 * @example
 * const onScroll = createThrottledFunction(measure, 100);
 * // A burst of scroll events fires measure at most once per 100ms, starting immediately
 */
export function createThrottledFunction<T extends (...functionArguments: never[]) => void>(
    functionToInvoke: T,
    throttleIntervalInMilliseconds: number,
): (...functionToInvokeArguments: Parameters<T>) => void {
    let isThrottled = false;
    return function throttled(...executedFunctionArguments: Parameters<T>) {
        if(!isThrottled) {
            functionToInvoke(...executedFunctionArguments);
            isThrottled = true;
            setTimeout(function () {
                isThrottled = false;
            }, throttleIntervalInMilliseconds);
        }
    };
}
