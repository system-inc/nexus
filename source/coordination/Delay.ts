/*
 * Waiting: for a fixed span, for a growing one, or for a random one.
 *
 * `delay` is the primitive the other two are built on. `backoff` grows the wait with each attempt
 * so a failing dependency is not hammered, and `randomSleep` spreads callers out so they do not
 * retry in lockstep.
 *
 * `Function.ts` next door holds the wrappers that take your function and call it differently.
 * Everything here takes a number.
 */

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
    return new Promise(function(resolve) {
        setTimeout(resolve, durationInMilliseconds);
    });
}

const defaultInitialBackoff = 1000;
const defaultMaximumBackoff = 3 * 60 * 1000; // 3 minutes

export function backoffNext(
    attempt: number,
    minimumMilliseconds: number = defaultInitialBackoff,
    maximumMilliseconds: number = defaultMaximumBackoff,
    jitter: boolean = true,
): number {
    if(attempt < 1) {
        throw new Error('Attempt number must be at least 1.');
    }
    if(minimumMilliseconds > maximumMilliseconds) {
        throw new Error('Minimum delay must be less than or equal to maximum delay.');
    }

    // Calculate exponential backoff time (2^attempt * min)
    let backoffMilliseconds = Math.min(minimumMilliseconds * 2 ** (attempt - 1), maximumMilliseconds);

    // Apply jitter by randomizing between 50% and 100% of the backoff time
    if(jitter) {
        backoffMilliseconds = Math.floor(backoffMilliseconds * (0.5 + Math.random() * 0.5));
    }

    backoffMilliseconds = Math.min(Math.max(backoffMilliseconds, minimumMilliseconds), maximumMilliseconds);

    return backoffMilliseconds;
}

/**
 * Awaits a promise for an exponentially increasing amount of time based
 * on the attempt number, with optional jitter.
 *
 * @param attempt The attempt number (starting at 1).
 * @param minimumMilliseconds The minimum delay (in milliseconds) default is 1000.
 * @param maximumMilliseconds The maximum delay (in milliseconds) default is 3 minutes.
 * @param jitter Whether to apply jitter to the delay (default is true).
 */
export function backoff(
    attempt: number,
    minimumMilliseconds: number = defaultInitialBackoff,
    maximumMilliseconds: number = defaultMaximumBackoff,
    jitter: boolean = true,
): Promise<void> {
    return delay(backoffNext(attempt, minimumMilliseconds, maximumMilliseconds, jitter));
}

/**
 * Awaits a promise for a random amount of time between the specified
 * minimum and maximum values (in milliseconds).
 */
export function randomSleep(minimumMilliseconds: number = 100, maximumMilliseconds: number = 10000): Promise<void> {
    const duration = Math.random() * (maximumMilliseconds - minimumMilliseconds) + minimumMilliseconds;
    return delay(duration);
}
