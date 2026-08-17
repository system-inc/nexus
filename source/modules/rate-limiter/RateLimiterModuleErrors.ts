import type { BaseErrorDataInterface } from '../../api/errors/BaseError';
import { isBaseErrorData } from '../../api/errors/BaseError';
import { BaseErrorIdentifierKeys } from '../../api/errors/BaseErrorIdentifier';
import type { BaseErrorDeclarationsType } from '../../api/errors/BaseErrorIdentifier';
import { typeOnly } from '../../utilities/type/Types';

/**
 * The failures the rate limiter module can report.
 *
 * The wire shape lives here too rather than with the error class. A rate limit
 * is the module's concept, not the framework's: base has no idea what a window
 * or a quota is, and an error class that declared one would be describing
 * something it cannot raise.
 */
export const RateLimiterModuleErrors = {
    /**
     * The caller exceeded a rate limit.
     *
     * `rateLimit` carries the window, which is what lets a client wait the
     * right amount of time rather than guess.
     */
    RateLimitExceeded: {
        statusCode: 429,
        data: typeOnly<{ limit: number; remaining: number; resetAt: number; resetAfter: number }>(),
    },
} as const satisfies BaseErrorDeclarationsType;

// Information about rate limiting, as it crosses the wire.
export interface RateLimitErrorInfoInterface {
    // The maximum number of requests allowed in the current rate limit window.
    readonly limit: number;

    // The number of remaining requests in the current rate limit window.
    readonly remaining: number;

    // The timestamp (in seconds since epoch) when the rate limit will reset.
    readonly resetAt: number;

    // The number of seconds until the rate limit resets.
    readonly resetAfter: number;
}

// Interface - RateLimitErrorData
// A JSON-serializable representation of a rate limit error
export interface RateLimitErrorDataInterface extends BaseErrorDataInterface {
    readonly identifier: 'RateLimitExceeded';
    readonly extensions: {
        readonly rateLimit: RateLimitErrorInfoInterface;
    };
}

// Type Guard - isRateLimitErrorData
// Determines if the given error data is a RateLimitErrorData
export function isRateLimitErrorData(error: unknown): error is RateLimitErrorDataInterface {
    if(!isBaseErrorData(error)) {
        return false;
    }
    const rateLimitError = error as RateLimitErrorDataInterface;
    return (
        rateLimitError.identifier === BaseErrorIdentifierKeys.RateLimitExceeded &&
        typeof rateLimitError.extensions === 'object' &&
        rateLimitError.extensions !== null &&
        typeof rateLimitError.extensions.rateLimit === 'object' &&
        rateLimitError.extensions.rateLimit !== null &&
        typeof rateLimitError.extensions.rateLimit.limit === 'number' &&
        typeof rateLimitError.extensions.rateLimit.remaining === 'number' &&
        typeof rateLimitError.extensions.rateLimit.resetAt === 'number' &&
        typeof rateLimitError.extensions.rateLimit.resetAfter === 'number'
    );
}
