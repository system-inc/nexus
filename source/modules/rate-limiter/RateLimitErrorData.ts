// Dependencies - Nexus
import type { BaseErrorDataInterface } from '@nexus/source/protocols/base/errors/BaseError';
import { isBaseErrorData } from '@nexus/source/protocols/base/errors/BaseError';
import { BaseErrorIdentifierKeys } from '@nexus/source/protocols/base/errors/BaseErrorIdentifiers';

/*
 * The rate limit error as it crosses the wire, and the guard that recognizes it.
 *
 * Kept apart from RateLimiterModuleErrors.ts because BaseErrorIdentifiers spreads
 * that declarations file at load. The guard needs BaseErrorIdentifierKeys and
 * isBaseErrorData, so declaring it there made the declarations file import back
 * into BaseErrorIdentifiers while BaseErrorIdentifiers was still evaluating.
 */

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
