// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the rate limiter module can report.
 *
 * The wire shape lives beside this file in RateLimitErrorData.ts rather than
 * with the error class. A rate limit is the module's concept, not the
 * framework's: base has no idea what a window or a quota is, and an error class
 * that declared one would be describing something it cannot raise.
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

    /**
     * A rate limiter was asked for that the settings do not configure.
     *
     * One identifier for the missing named limiter and the missing entry for
     * the running environment, with `missing` saying which: both are the same
     * deployment gap seen at two depths of the same lookup, and neither is
     * anything the caller sent. 500 for that reason. The limiter name is not
     * carried on the wire; the log row beside this one already has it.
     */
    RateLimiterNotConfigured: {
        statusCode: 500,
        data: typeOnly<{ missing: 'Limiter' | 'Environment' }>(),
    },

    /*
     * Log-only failures below: reported, never raised. No `statusCode`, because
     * nothing refused and there is no caller to answer, so
     * `RateLimiterModule.error` will not accept them.
     *
     * These were `RateLimiterModuleLogEventsType` in `RateLimiterModuleLog.ts`
     * until this merge, a second vocabulary naming the rate limiter module's
     * failures for the board while the list above named them for the wire.
     */

    /**
     * The rate-limit check itself threw, and the request was let through.
     *
     * Deliberately fail-open, which is the right call for availability and
     * exactly why it needs a row: while this fires, nothing is being limited,
     * and every protected endpoint is open at full rate with no other symptom.
     */
    RateLimitCheckFailed: {},

    /**
     * Constructing a named rate limiter failed.
     *
     * Rethrown, unlike the check above, so the caller sees it. `limiterName`
     * is what varies and points straight at the misconfigured entry.
     */
    RateLimiterCreateFailed: { data: typeOnly<{ limiterName: string }>() },
} as const satisfies BaseErrorDeclarationsType;
