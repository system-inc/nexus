/*
 * Waiting: for a fixed span, for a growing one, for a random one, or until something is true.
 *
 * `delay` is the primitive the others are built on. `backoff` grows the wait with each attempt
 * so a failing dependency is not hammered, `randomDelay` spreads callers out so they do not
 * retry in lockstep, and `waitUntil` polls a condition and rejects when it runs out of time.
 *
 * `Function.ts` next door holds the wrappers that take your function and call it differently.
 * Everything here takes a number.
 */

// Dependencies - Nexus
import { Random } from '@nexus/source/security/Random';
import type { ClockAdapterInterface, ClockTimerInterface } from '@nexus/source/time/Clock';
import { Clock } from '@nexus/source/time/Clock';

// How a delay waits.
export interface DelayOptionsInterface {
    // Where the wait is timed. Absent is the clock in effect (see Clock.ts); a test passes a clock it moves by hand.
    readonly clock?: ClockAdapterInterface;
    // Ends the wait early when aborted, and lets its timer go. A caller that needs to know whether the whole duration
    // passed reads the stop's own `aborted`, rather than catching the AbortError Node's timers/promises rejects with.
    readonly stop?: AbortSignal;
    /*
     * Whether the wait keeps the process running until it ends. Absent is true, as a timer does; false lets the process
     * end during the wait when nothing else holds it, for a wait that is only a timeout or a retry's pause, which should
     * never be why a command lingers. A clock a test passes holds nothing either way.
     */
    readonly holdsProcess?: boolean;
}

// Whether delay was handed a clock where its options go, read by the clock's schedule, which no option is named.
function isClock(
    clockOrOptions: ClockAdapterInterface | DelayOptionsInterface,
): clockOrOptions is ClockAdapterInterface {
    return 'schedule' in clockOrOptions;
}

/**
 * Waits for a duration in milliseconds, resolving rather than blocking, or until its stop is aborted. A clock may stand
 * in for the options, as `delay(1_000, clock)`.
 *
 * Reach for it with `await` when an async function needs a brief gap, such as yielding to the browser
 * before reading layout that depends on a paint.
 *
 * @example
 * await delay(200); // Continues 200ms later
 * await delay(reconnectInMilliseconds, { stop: interrupted.signal });
 * if(interrupted.signal.aborted) return;
 */
export function delay(
    durationInMilliseconds: number,
    clockOrOptions: ClockAdapterInterface | DelayOptionsInterface = {},
): Promise<void> {
    const options: DelayOptionsInterface = isClock(clockOrOptions) ? { clock: clockOrOptions } : clockOrOptions;
    if(options.stop?.aborted === true) {
        return Promise.resolve();
    }
    return new Promise(function(resolve) {
        // Each end lets the other go: the time passing takes the stop's listener off, and the stop cancels the timer. The
        // listener goes on first, so a clock that runs its work at once still finds it to take off.
        let timer: ClockTimerInterface | undefined;
        const stopped = function(): void {
            timer?.cancel();
            resolve();
        };
        options.stop?.addEventListener('abort', stopped, { once: true });
        const elapsed = function(): void {
            options.stop?.removeEventListener('abort', stopped);
            resolve();
        };
        // A clock given times the wait itself; otherwise Clock times it on the clock in effect, holding the process as
        // holdsProcess says.
        timer =
            options.clock === undefined
                ? Clock.schedule(elapsed, durationInMilliseconds, { holdsProcess: options.holdsProcess !== false })
                : options.clock.schedule(elapsed, durationInMilliseconds);
    });
}

export const DefaultBackoffMinimumInMilliseconds = 1_000;
export const DefaultBackoffMaximumInMilliseconds = 3 * 60 * 1_000; // 3 minutes

export interface BackoffNextOptionsInterface {
    // The wait before the first retry, doubled for each attempt after, and the floor no jittered wait falls below.
    // Default DefaultBackoffMinimumInMilliseconds.
    minimumInMilliseconds?: number;
    // The ceiling the doubling stops at, so a long run of failures still retries now and then. Default
    // DefaultBackoffMaximumInMilliseconds.
    maximumInMilliseconds?: number;
    // Whether to shorten each wait to a random 50% to 100% of itself, so callers that failed together do not retry
    // together. Default true.
    jitter?: boolean;
    // Where the jitter's randomness comes from. Default the random in effect (see Random.ts); a test passes one that
    // answers what it chooses.
    random?: () => number;
}

/**
 * How long the given attempt, counted from 1, waits before it retries: the minimum doubled for each attempt after the
 * first, capped at the maximum, then jittered and held between the two.
 *
 * @example
 * backoffNext(3, { jitter: false }); // 4000
 */
export function backoffNext(attempt: number, options: BackoffNextOptionsInterface = {}): number {
    const minimumInMilliseconds = options.minimumInMilliseconds ?? DefaultBackoffMinimumInMilliseconds;
    const maximumInMilliseconds = options.maximumInMilliseconds ?? DefaultBackoffMaximumInMilliseconds;
    if(attempt < 1) {
        throw new Error('Attempt number must be at least 1.');
    }
    if(minimumInMilliseconds > maximumInMilliseconds) {
        throw new Error('Minimum delay must be less than or equal to maximum delay.');
    }

    // Calculate exponential backoff time (2^attempt * minimum)
    let backoffInMilliseconds = Math.min(minimumInMilliseconds * 2 ** (attempt - 1), maximumInMilliseconds);

    // Apply jitter by randomizing between 50% and 100% of the backoff time
    if(options.jitter ?? true) {
        const random = options.random ?? Random.fraction;
        backoffInMilliseconds = Math.floor(backoffInMilliseconds * (0.5 + random() * 0.5));
    }

    return Math.min(Math.max(backoffInMilliseconds, minimumInMilliseconds), maximumInMilliseconds);
}

export interface BackoffOptionsInterface extends BackoffNextOptionsInterface {
    // Where the wait is timed. Default the clock in effect; a test passes a clock it moves by hand.
    clock?: ClockAdapterInterface;
}

/**
 * Waits as long as `backoffNext` answers for the attempt, counted from 1, so each retry of a failing call waits
 * about twice as long as the last.
 *
 * @example
 * await backoff(attempt, { maximumInMilliseconds: 30_000 });
 */
export function backoff(attempt: number, options: BackoffOptionsInterface = {}): Promise<void> {
    // The options pass whole, random among them, so a test's jitter is the one the wait uses.
    return delay(backoffNext(attempt, options), options.clock);
}

export const DefaultRandomDelayMinimumInMilliseconds = 100;
export const DefaultRandomDelayMaximumInMilliseconds = 10_000;

export interface RandomDelayOptionsInterface {
    // The shortest the wait may be. Default DefaultRandomDelayMinimumInMilliseconds.
    minimumInMilliseconds?: number;
    // The longest the wait may be. Default DefaultRandomDelayMaximumInMilliseconds.
    maximumInMilliseconds?: number;
    // Where the wait is timed. Default the clock in effect; a test passes a clock it moves by hand.
    clock?: ClockAdapterInterface;
    // Where the duration's randomness comes from. Default the random in effect; a test passes one that answers what it
    // chooses.
    random?: () => number;
}

/**
 * Waits a random duration between the minimum and the maximum, so callers started together spread out.
 *
 * @example
 * await randomDelay({ minimumInMilliseconds: 1_000, maximumInMilliseconds: 2_000 });
 */
export function randomDelay(options: RandomDelayOptionsInterface = {}): Promise<void> {
    const minimumInMilliseconds = options.minimumInMilliseconds ?? DefaultRandomDelayMinimumInMilliseconds;
    const maximumInMilliseconds = options.maximumInMilliseconds ?? DefaultRandomDelayMaximumInMilliseconds;
    const random = options.random ?? Random.fraction;
    const durationInMilliseconds = random() * (maximumInMilliseconds - minimumInMilliseconds) + minimumInMilliseconds;
    return delay(durationInMilliseconds, options.clock);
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
    // Where the time is read and the waits between asks are timed. Default the clock in effect; a test passes a clock it
    // moves by hand.
    clock?: ClockAdapterInterface;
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
    const clock = options.clock ?? Clock;
    // The deadline is on elapsed time, so the machine setting its clock neither ends the wait early nor holds it open.
    const deadlineInMilliseconds = clock.elapsedInMilliseconds() + timeoutInMilliseconds;
    while(true) {
        // Read the clock before asking, so an ask that itself takes past the deadline still gets its answer heard.
        const isLastAsk = clock.elapsedInMilliseconds() >= deadlineInMilliseconds;
        const value = await condition();
        if(value) return value;
        if(isLastAsk) {
            throw new Error(
                `Timed out after ${timeoutInMilliseconds} ms waiting for ${options.description ?? 'a condition'}`,
            );
        }
        await delay(
            Math.min(intervalInMilliseconds, Math.max(0, deadlineInMilliseconds - clock.elapsedInMilliseconds())),
            clock,
        );
    }
}
