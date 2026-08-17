import { typeOnly } from '../../utilities/type/Types';
import type { BaseErrorDeclarationsType } from '../../api/errors/BaseErrorIdentifier';

/**
 * The failures the email modules can report.
 *
 * Sending and suppression, address verification, engagement tracking, and the
 * feedback surface that shares their delivery path.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `errors/BaseErrorIdentifier` for why.
 */
export const EmailModuleErrors = {
    // Email

    /**
     * An email could not be sent because the address is suppressed.
     *
     * Previously thrown as a bare `'EMAIL_SUPPRESSION_ERROR'` string literal
     * that belonged to no union at all, which typechecked only because the
     * field was typed `string`.
     */
    EmailAddressSuppressed: {
        statusCode: 422,
        data: typeOnly<{ toAddress: string; blockReason: string }>(),
    },

    /*
     * The identifiers below replace bare `HttpErrors.notFound()` /
     * `forbidden()` / `unauthorized()` calls that carried nothing at all: no
     * message, no identifier, only a status. A client received a number and had
     * to guess which of the several checks in a handler had refused it, and the
     * board could not tell two of them apart.
     */

    // Email verification

    /**
     * No email verification exists for the session, or for the code presented.
     *
     * One identifier for both lookups because they have the same cause from the
     * caller's side: the verification they are trying to complete is not there.
     */
    EmailVerificationNotFound: { statusCode: 404, data: null },

    /**
     * An email verification exists but has not been completed.
     *
     * 403 rather than 404: the verification is real, the caller simply has not
     * finished it, and a client that retries the lookup on this one loops.
     */
    EmailVerificationIncomplete: { statusCode: 403, data: null },

    /**
     * An email verification exists but is no longer pending, so it cannot be
     * attempted again.
     *
     * Distinct from {@link EmailVerificationIncomplete}, which is the opposite
     * direction: that one has not been finished, this one already has.
     */
    EmailVerificationNotPending: { statusCode: 403, data: null },

    // A tracked email link carried no destination to redirect to.
    EmailEngagementLinkUrlMissing: { statusCode: 400, data: null },

    /**
     * A submitted email address was not a valid address.
     *
     * The address itself is not carried. These routes are public, so the value
     * is attacker-controlled and it is the submission rather than something we
     * need in order to know what refused.
     */
    EmailAddressInvalid: { statusCode: 400, data: null },

    /**
     * Suppressing an address was refused because it belongs to an account.
     *
     * An account's own preferences are managed through the account, so this
     * asks for the wrong mutation rather than for something forbidden. The
     * address is not carried: this is a privileged route, but the value is
     * still the caller's submission and it is what would fragment the row.
     */
    EmailAddressBelongsToAccount: { statusCode: 409, data: null },

    // Email engagement and examples

    /**
     * A tracked email link pointed somewhere outside the redirect allow-list.
     *
     * Fail-secure: without this the endpoint is an open-redirect proxy from a
     * consumer domain to anywhere. The target stays out of `data` because it is
     * attacker-supplied and putting it on a row is how a probe gets its payload
     * logged verbatim.
     */
    EmailEngagementRedirectTargetNotAllowed: { statusCode: 403, data: null },

    // No example email matches the identifier given.
    ExampleEmailNotFound: { statusCode: 404, data: null },

    // Feedback

    // No feedback record matches the identifier given.
    FeedbackNotFound: { statusCode: 404, data: null },
} as const satisfies BaseErrorDeclarationsType;
