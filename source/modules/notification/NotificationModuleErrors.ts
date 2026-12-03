// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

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

    // Sending

    /**
     * A send named a binding target nothing is bound to.
     *
     * Raised both when no binding rows exist for the target at all and when the
     * rows that exist produced no sendable destination, which is one fact to
     * the caller: this notification has nowhere to go. `reason` separates the
     * two so an unconfigured target reads apart from one whose destinations all
     * lack a composer. The binding type and id are not carried: they are the
     * caller's own strings.
     */
    NotificationBindingHasNoDestinations: {
        statusCode: 404,
        data: typeOnly<{ reason: 'NoBindings' | 'NoSendableDestinations' }>(),
    },

    /**
     * A binding names a system destination this build does not implement.
     *
     * 500 rather than 400: the value is ours, written by the code that created
     * the binding, so a caller sending something different cannot avoid it. The
     * type is not carried, because a value we failed to handle is not a value we
     * should be putting on the wire.
     */
    NotificationSystemDestinationUnsupported: { statusCode: 500 },

    /**
     * A binding could not be resolved to a destination to send to.
     *
     * Raised where a binding names neither a destination nor a system type, and
     * where the system lookup returned nothing. `reason` separates them because
     * the first is a malformed row and the second is an account that has since
     * lost the address the binding pointed at.
     *
     * This is thrown per binding inside the send fan-out, where it is caught and
     * reported as {@link NotificationDeliveryFailed}. It carries a status
     * anyway: the throw is what stops the event row being marked sent, and a
     * status is what the boundary would answer with if the fan-out ever stopped
     * catching.
     */
    NotificationBindingDestinationUnresolvable: {
        statusCode: 500,
        data: typeOnly<{ reason: 'BindingHasNoTarget' | 'SystemDestinationMissing' }>(),
    },

    /**
     * A channel driver was handed a destination or a notification that is not its channel's shape.
     *
     * The notification service keys drivers by channel and hands each one the destination settings
     * read from storage and the notification its composer built, so a driver checks both before it
     * sends. A wrong shape is a fault on our side, a stored row or a composer that disagrees with the
     * channel, never the caller's, so it carries a 500 and names which input failed.
     */
    NotificationChannelInputInvalid: {
        statusCode: 500,
        data: typeOnly<{ channelType: string; input: 'Destination' | 'Notification' }>(),
    },

    /**
     * A destination was resolved but is switched off.
     *
     * Not a fault and not a caller mistake: the account turned the destination
     * off and the send simply has nowhere to land. Kept apart from
     * {@link NotificationBindingDestinationUnresolvable} for that reason, since
     * nothing here is broken or missing.
     */
    NotificationDestinationDisabled: { statusCode: 409 },

    /**
     * An outbound webhook delivery was refused by the provider.
     *
     * One identifier for Slack, Discord and the generic webhook channel: the
     * three drivers all `POST` to a caller-supplied URL and all fail the same
     * way, so splitting them would be one identity per vendor for one fact.
     * `provider` says which, and `reason` separates a throttle (retryable, the
     * provider asked us to wait) from any other rejection.
     *
     * 502 rather than 500: our side worked and a system downstream of us
     * refused. The provider's response body is not carried, because it is
     * remote text of unbounded shape and would turn one failure into one
     * identity per upstream message.
     */
    NotificationWebhookDeliveryRefused: {
        statusCode: 502,
        data: typeOnly<{
            provider: 'Slack' | 'Discord' | 'Webhook';
            reason: 'RateLimited' | 'Rejected';
        }>(),
    },

    /**
     * The SMS carrier's credentials are absent from the environment.
     *
     * 500, and not a caller mistake: the worker registered the SMS channel
     * without the three Twilio variables the module declares, so no request
     * can succeed until deployment is fixed. Which variables are missing is
     * deliberately not carried to the wire; the module's environment audit is
     * where that belongs.
     */
    SmsCredentialsNotConfigured: { statusCode: 500 },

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

    /**
     * A notification named a channel or a composer the worker never registered.
     *
     * 500 rather than a refusal: composers and channel drivers are registered by
     * decorators in our own source, so a lookup missing one means the module was
     * built without the piece that handles this notification, and nothing the
     * caller sends changes it. The notification is dropped either way, which is
     * why this is worth a row rather than a shrug.
     *
     * `missing` separates a channel with nothing registered at all from one
     * missing the composer for a single type, because the first is a module
     * wiring gap and the second is one notification type nobody wrote.
     */
    NotificationRegistrationNotFound: {
        statusCode: 500,
        data: typeOnly<{ missing: 'ChannelComposers' | 'TypeComposer' | 'ChannelDriver' }>(),
    },

    /**
     * Two composers or two channels registered under one name.
     *
     * 500 and registration-time: the decorators fill this registry at import, so
     * a duplicate takes the worker down before it serves anything rather than
     * failing one send. It runs on Cloudflare like everything else in the
     * bundle, so it earns a name, and what collided is data: bare, the row
     * grouped by an interpolated channel and type, minting one identity per pair.
     */
    NotificationRegistrationDuplicate: {
        statusCode: 500,
        data: typeOnly<{ registration: string; channel: string; notificationType?: string }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
