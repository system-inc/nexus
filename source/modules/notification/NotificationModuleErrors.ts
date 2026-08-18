import { typeOnly } from '@nexus/source/utilities/type/Types';
import type { BaseErrorDeclarationsType } from '@nexus/source/api/errors/BaseErrorDeclaration';

/**
 * The failures the notification module can report.
 *
 * Destinations, their verification, and the webhook and SMS delivery paths.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `errors/BaseErrorIdentifier` for why.
 */
export const NotificationModuleErrors = {
    /**
     * No notification destination matches the identifier, or it is not the
     * caller's.
     *
     * Every lookup is already scoped to the account, so absent and not-yours
     * arrive at the same branch and must answer the same way. `missingCount`
     * is present for the bulk path, where the caller submitted a list and
     * needs to know some of it was rejected without being told which ids are
     * real.
     */
    NotificationDestinationNotFound: {
        statusCode: 404,
        data: typeOnly<{ missingCount: number }>(),
    },

    /**
     * A destination must be verified before it can be bound.
     *
     * One identifier for email and SMS because the remedy is the same shape in
     * both cases, and `channelType` says which verification flow to send the
     * caller into.
     */
    NotificationDestinationNotVerified: {
        statusCode: 400,
        data: typeOnly<{ channelType: string }>(),
    },

    // No notification binding matches the identifier given, or it is not the caller's.
    NotificationBindingAccessDenied: { statusCode: 403 },

    /**
     * A verification code was requested to be checked and none had been sent.
     *
     * Distinct from a wrong code: there is nothing to compare against, so the
     * remedy is to request one rather than to retype.
     */
    VerificationCodeNotSent: { statusCode: 400 },

    /**
     * A verification code was expired or did not match.
     *
     * Deliberately merged. Splitting them would tell a caller guessing codes
     * whether they had found a live one, which is the whole value of guessing.
     */
    VerificationCodeInvalid: { statusCode: 400 },

    /**
     * A verification SMS could not be delivered.
     *
     * The carrier's own message is attached as the cause rather than formatted
     * into prose, so one outage does not become one identity per failure text.
     */
    VerificationSmsSendFailed: { statusCode: 503 },

    /**
     * A webhook URL was malformed, insecure, or not the provider's.
     *
     * `provider` says which set of rules refused, so a form can show the
     * expected shape. The URL itself is the caller's submission and is not
     * carried. One identifier across unparseable, non-HTTPS and wrong-host
     * because a client can do nothing different with the distinction: the
     * remedy is always to paste the right URL.
     */
    WebhookUrlInvalid: {
        statusCode: 400,
        data: typeOnly<{ provider: string }>(),
    },

    // Email preferences

    /**
     * An unsubscribe token was unreadable or has expired.
     *
     * Deliberately merged. Splitting them would tell a caller guessing tokens
     * whether they had found a real one, which is the whole value of guessing.
     */
    UnsubscribeTokenInvalid: { statusCode: 403 },

    /**
     * A phone number was not in E.164 form.
     *
     * The number is not carried back: it is a submitted value on a route that
     * accepts arbitrary input, and the shape of the failure is the whole
     * message.
     */
    PhoneNumberFormatInvalid: { statusCode: 400 },

    /*
     * Log-only failures below: reported, never raised. No `statusCode`, because
     * nothing refused and there is no caller to answer, so
     * `NotificationModule.error` will not accept them.
     *
     * These were `NotificationModuleLogEventsType` in `NotificationModuleLog.ts`
     * until this merge, a second vocabulary naming the notification module's
     * failures for the board while the list above named them for the wire.
     */

    /**
     * A notification did not reach one of its destinations.
     *
     * Caught per binding so the other destinations still get theirs, which
     * means the caller sees a successful send while one recipient heard
     * nothing. This row is the only record of that.
     */
    NotificationDeliveryFailed: { data: typeOnly<{ bindingId: string }>() },
} as const satisfies BaseErrorDeclarationsType;
