/*
 * Trying a call again when it fails, waiting longer before each try, until it succeeds or the tries run out.
 *
 * The call answers an outcome, `{ outcome: 'Success', ... }` or `{ outcome: 'Failure', message, ... }` (see
 * Outcome.ts), as every call that can fail for an ordinary reason does, and retry answers the same: the first success,
 * or the last failure once no try is left or isRetryable says a failure will not heal. Running out of tries is itself
 * an ordinary failure, so retry answers it rather than throwing, and the caller reads the failure's own fields.
 *
 * Nothing thrown is retried. A call that answers outcomes throws only when the code is wrong, a bug (see Bug.ts) or a
 * caller's defect, and asking again would only hide it, so a throw goes on up at once as the same error. A call that
 * still throws for ordinary failures is turned into one that answers them before it is handed here. The platform's
 * fetch says an unreachable server with a TypeError, which is a bug's kind; Http.requestResponse and its siblings
 * (protocols/Http.ts) answer it as a failure, which is the shape retry takes.
 *
 * The waits are Delay.ts's backoff: each one about twice the last, on the clock in effect, so a test with a manual
 * clock runs every try without waiting.
 */

// Dependencies - Nexus
import type { BackoffOptionsInterface } from '@nexus/source/coordination/Delay';
import { backoffNext, delay } from '@nexus/source/coordination/Delay';
import type { OutcomeFailureShapeType, OutcomeResultShapeType } from '@nexus/source/errors/Outcome';

// How many times a call is tried in all, the first try among them, when retry is told no number.
export const DefaultRetryAttempts = 3;

// How retry tries, what it tries again, and how long it waits between tries.
export interface RetryOptionsInterface<Failure extends OutcomeFailureShapeType> extends BackoffOptionsInterface {
    // How many times the call is tried in all, the first try among them: a whole number of at least 1. Default
    // DefaultRetryAttempts.
    readonly attempts?: number;
    // Whether a failure may heal if asked again, such as a server that couldn't be reached, rather than one that says
    // the same every time, such as a request the server refused. Default every failure is retried.
    readonly isRetryable?: (failure: Failure) => boolean;
    // Hears each failure that will be tried again, with the try it ended, counted from 1, and the wait before the next,
    // so a caller can log it or keep its message. The last failure is not heard here; retry answers it.
    readonly onRetry?: (failure: Failure, attempt: number, waitInMilliseconds: number) => void;
}

// Whether a result is a failure, narrowed to the failures the call answers.
function isFailure<Result extends OutcomeResultShapeType>(
    result: Result,
): result is Extract<Result, { readonly outcome: 'Failure' }> {
    return result.outcome === 'Failure';
}

/**
 * Calls the operation, with the try counted from 1, and calls it again after a failure isRetryable takes, waiting as
 * backoff waits, until it succeeds or the attempts run out. Answers the first success, or the last failure.
 *
 * @example
 * const answer = await retry(
 *     function() {
 *         return Http.requestResponse(url, request);
 *     },
 *     {
 *         attempts: 3,
 *         isRetryable: function(failure) {
 *             return failure.failure === 'Unreachable';
 *         },
 *         minimumInMilliseconds: 300,
 *         maximumInMilliseconds: 1_000,
 *     },
 * );
 * if(answer.outcome === 'Failure') return answer;
 */
export async function retry<Result extends OutcomeResultShapeType>(
    operation: (attempt: number) => Result | Promise<Result>,
    options: RetryOptionsInterface<Extract<Result, { readonly outcome: 'Failure' }>> = {},
): Promise<Result> {
    const attempts = options.attempts ?? DefaultRetryAttempts;
    if(!Number.isInteger(attempts) || attempts < 1) {
        throw new RangeError(`attempts must be a whole number of at least 1, got ${attempts}`);
    }
    for(let attempt = 1; ; attempt++) {
        const result = await operation(attempt);
        if(!isFailure(result) || attempt >= attempts || options.isRetryable?.(result) === false) {
            return result;
        }
        // The wait is worked out before onRetry hears the failure, so what it is told is what retry then waits.
        const waitInMilliseconds = backoffNext(attempt, options);
        options.onRetry?.(result, attempt, waitInMilliseconds);
        await delay(waitInMilliseconds, { clock: options.clock });
    }
}
