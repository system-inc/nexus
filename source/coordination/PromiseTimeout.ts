/*
 * A deadline on a promise someone else started.
 *
 * `waitUntil` in `Delay.ts` next door gives up on a condition it keeps asking; this gives up on one
 * promise it can only wait for, such as a lookup or a request with no timeout of its own. The work
 * itself isn't cancelled, since a promise can't be: a caller that owns a way to stop it (an
 * `AbortController`, a resolver's `cancel`) stops it once the timeout rejects.
 */

// Dependencies - Nexus
import { type ClockAdapterInterface, type ClockTimerInterface, currentClock } from '@nexus/source/time/Clock';

/**
 * Settles as the promise settles, with its value or its own error, unless the timeout passes first, in
 * which case it rejects saying what it was waiting for. Its timer is cleared the moment the promise
 * settles, so a promise that answers in time leaves nothing behind to hold the process open.
 *
 * @example
 * const addresses = await promiseWithTimeout(resolver.resolve4(name), 5_000, `the DNS seed ${name}`);
 */
export function promiseWithTimeout<Value>(
    promise: Promise<Value>,
    timeoutInMilliseconds: number,
    description: string,
    clock: ClockAdapterInterface = currentClock(),
): Promise<Value> {
    if(!Number.isFinite(timeoutInMilliseconds) || timeoutInMilliseconds < 0) {
        throw new RangeError(
            `timeoutInMilliseconds must be a finite number of at least 0, got ${timeoutInMilliseconds}`,
        );
    }
    // A promise's executor runs at once, so the timer is set before the race starts and the finally can clear it
    let timer: ClockTimerInterface | undefined;
    const timeout = new Promise<never>(function(resolveNever, reject) {
        timer = clock.schedule(function() {
            reject(new Error(`Timed out after ${timeoutInMilliseconds} ms waiting for ${description}`));
        }, timeoutInMilliseconds);
    });
    return Promise.race([promise, timeout]).finally(function() {
        timer?.cancel();
    });
}
