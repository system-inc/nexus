/*
 * Waiting: for a fixed span, for a growing one, for a random one, or until something is true.
 *
 * `delay` is the primitive the others are built on. `backoff` grows the wait with each attempt
 * so a failing dependency is not hammered, `randomSleep` spreads callers out so they do not
 * retry in lockstep, and `waitUntil` polls a condition and rejects when it runs out of time.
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
    jitter = true,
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
    jitter = true,
): Promise<void> {
    return delay(backoffNext(attempt, minimumMilliseconds, maximumMilliseconds, jitter));
}

/**
 * Awaits a promise for a random amount of time between the specified
 * minimum and maximum values (in milliseconds).
 */
export function randomSleep(minimumMilliseconds = 100, maximumMilliseconds = 10000): Promise<void> {
    const duration = Math.random() * (maximumMilliseconds - minimumMilliseconds) + minimumMilliseconds;
    return delay(duration);
}

export const DefaultWaitUntilTimeoutInMilliseconds = 5_000;
export const DefaultWaitUntilIntervalInMilliseconds = 10;

export interface WaitUntilOptionsInterface {
    // How long to keep asking before rejecting. Default DefaultWaitUntilTimeoutInMilliseconds.
    timeoutInMilliseconds?: number;
    // How long to wait between asks. Default DefaultWaitUntilIntervalInMilliseconds.
    intervalInMilliseconds?: number;
    // What is being waited for, named in the timeout's message so a failure says which wait it was.
    description?: string;
}

/**
 * Polls a condition until it returns a truthy value, and resolves with that value. Rejects when the
 * timeout passes first, never giving up silently, and rejects with the condition's own error when it
 * throws or rejects, since a broken condition will not heal by being asked again. The condition is
 * asked once more at the deadline, so a wait never times out on a condition that was already true.
 *
 * Returning the value lets a caller wait for something and keep it in one step.
 *
 * @example
 * await waitUntil(() => server.isListening, { description: 'the server to listen' });
 * const row = await waitUntil(() => database.find(id), { timeoutInMilliseconds: 30_000 });
 */
export async function waitUntil<Value>(
    condition: () => Value | Promise<Value>,
    options: WaitUntilOptionsInterface = {},
): Promise<Value> {
    const timeoutInMilliseconds = options.timeoutInMilliseconds ?? DefaultWaitUntilTimeoutInMilliseconds;
    const intervalInMilliseconds = options.intervalInMilliseconds ?? DefaultWaitUntilIntervalInMilliseconds;
    const deadline = Date.now() + timeoutInMilliseconds;
    while(true) {
        // Read the clock before asking, so an ask that itself takes past the deadline still gets its answer heard.
        const isLastAsk = Date.now() >= deadline;
        const value = await condition();
        if(value) return value;
        if(isLastAsk) {
            throw new Error(
                `Timed out after ${timeoutInMilliseconds} ms waiting for ${options.description ?? 'a condition'}`,
            );
        }
        await delay(Math.min(intervalInMilliseconds, Math.max(0, deadline - Date.now())));
    }
}
