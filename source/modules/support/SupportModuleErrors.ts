// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the support module can report.
 *
 * Tickets, their comments, and the reply flow.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `errors/BaseErrorIdentifier` for why.
 */
export const SupportModuleErrors = {
    // Support tickets

    /**
     * No support ticket matches the identifier, or it belongs to someone else.
     *
     * Deliberately merged. Ticket identifiers are guessable and splitting
     * these would let a caller walk the space to learn which tickets exist.
     */
    SupportTicketAccessDenied: { statusCode: 403 },

    // A ticket identifier was required and the request carried none.
    SupportTicketIdentifierMissing: { statusCode: 400 },

    // No support ticket comment matches the identifier given.
    SupportTicketCommentNotFound: { statusCode: 404 },

    /**
     * A ticket carries no comments where the operation needs at least one.
     *
     * Raised when replying to a ticket that has nothing to reply to and when
     * a notification needs a user comment to answer. Every ticket is created
     * with an initial comment, so this is closer to an inconsistency than a
     * refusal, and it stays a 422 because the request itself is well formed.
     */
    SupportTicketHasNoComments: { statusCode: 422 },

    /**
     * A ticket has sent no email that a reply could thread onto.
     *
     * Distinct from {@link SupportTicketHasNoComments}: comments exist, none
     * of them was ever delivered by email, so there is no message id to
     * answer.
     */
    SupportTicketHasNoEmailToReplyTo: { statusCode: 422 },

    /**
     * A comment is not in the review state the operation requires.
     *
     * Raised by approving and by editing a comment that is no longer pending.
     * The current status is not carried: it is our workflow state and a client
     * that needs it can re-read the comment.
     */
    SupportTicketCommentNotPendingReview: { statusCode: 409 },

    /**
     * A user-authored comment was marked as requiring review.
     *
     * Review is for outbound agent replies, so this asks for a state the
     * workflow has no meaning for rather than one it merely refuses.
     */
    SupportTicketCommentReviewNotApplicable: { statusCode: 409 },

    /**
     * A proactive ticket was created without a usable initial comment.
     *
     * Covers a missing initial comment and one flagged for review, which are
     * one rule from the caller's side: an agent-initiated ticket has to open
     * with a message that goes out immediately.
     */
    SupportTicketInitialCommentInvalid: { statusCode: 400 },

    /**
     * An agent-initiated ticket was created with no account context.
     *
     * A wiring fault rather than anything a caller submitted: the route that
     * reaches this is only callable by an agent, and an agent always has a
     * session.
     */
    SupportTicketAgentContextMissing: { statusCode: 500 },

    // A support ticket type outside the accepted set was submitted.
    SupportTicketTypeInvalid: { statusCode: 400 },

    /**
     * A support ticket submission was missing one or more required fields.
     *
     * `accepted` names the fields the route requires, so a form can mark the
     * empty inputs. Field names are safe to carry back; the submitted values
     * are the caller's own and are not.
     */
    SupportTicketFieldsMissing: {
        statusCode: 400,
        data: typeOnly<{ accepted: readonly string[] }>(),
    },

    /**
     * An email the operation depends on could not be sent.
     *
     * A fault, not a refusal: the ticket work already happened and the
     * notification is what broke, so a client retrying the whole mutation is
     * the wrong response and the 500 says so.
     */
    SupportEmailSendFailed: { statusCode: 500 },

    /**
     * An uploaded attachment could not be stored.
     *
     * The underlying error is attached as the cause rather than formatted into
     * a message, so one storage outage does not become one identity per file
     * name on the board.
     */
    AttachmentProcessingFailed: { statusCode: 500 },

    /*
     * Log-only failures below: reported, never raised. No `statusCode`, because
     * nothing refused and there is no caller to answer, so
     * `SupportModule.error` will not accept them.
     *
     * These were `SupportModuleLogEventsType` in `SupportModuleLog.ts` until
     * this merge, a second vocabulary naming the support module's failures for
     * the board while the list above named them for the wire.
     */

    /**
     * An inbound email carried none of the metadata processing needs.
     *
     * Missing headers, no Message-ID, or no sender in the envelope. The
     * email is dropped, so a customer wrote in and nothing was created.
     * `missingField` is what separates a SendGrid shape change from a single
     * malformed message.
     */
    SupportInboundEmailMetadataInvalid: { data: typeOnly<{ missingField: string }>() },

    /**
     * The sender address on an inbound email did not parse as an email.
     *
     * The email is dropped rather than filed under a bad address.
     */
    SupportInboundEmailAddressInvalid: { data: typeOnly<{ fromEmailAddress: string }>() },

    /**
     * SendGrid's `attachment-info` payload was not JSON.
     *
     * Processing continues with no attachment metadata, so inline images
     * lose their `cid:` mapping and render broken in the ticket.
     */
    SupportInboundEmailAttachmentInfoInvalid: {},

    /**
     * One attachment on an inbound email did not store.
     *
     * The ticket is still created; that attachment is simply absent, and
     * the customer is never told.
     */
    SupportInboundEmailAttachmentFailed: { data: typeOnly<{ attachmentName: string }>() },

    /**
     * Attachments were dropped from an inbound email.
     *
     * Plural, and distinct from the per-attachment failure above: this is
     * the summary that fires once after the loop, and it is what the
     * Discord monitor was reporting.
     */
    SupportInboundEmailAttachmentsFailed: { data: typeOnly<{ attachmentNames: string }>() },

    /**
     * A ticket attachment uploaded through the API did not store.
     *
     * Distinct from the inbound-email path, which swallows the failure;
     * here the request fails with a 500, so the customer sees it.
     */
    SupportTicketAttachmentFailed: { data: typeOnly<{ attachmentName: string }>() },

    /**
     * A support email did not reach its recipient.
     *
     * `emailKind` is what makes this one identifier rather than four: the
     * ticket-created acknowledgement, the agent outreach, and the agent
     * reply all fail the same way and want grouping, not fragmenting.
     */
    SupportEmailFailed: { data: typeOnly<{ emailKind: string; ticketIdentifier?: string }>() },

    /**
     * The locale for a ticket's creator could not be read.
     *
     * The acknowledgement email still sends, in the default locale, so the
     * customer gets a notice in the wrong language rather than no notice.
     */
    SupportTicketProfileLocaleLookupFailed: { data: typeOnly<{ profileIdentifier: string }>() },

    /**
     * A Discord notification about a ticket did not deliver.
     *
     * These carry the signal a human watches, so losing one means a ticket
     * or a customer reply landed that nobody saw. `webhookSource` keeps the
     * several senders one identifier.
     */
    SupportDiscordWebhookFailed: { data: typeOnly<{ webhookSource: string }>() },

    /**
     * Inbound email content exceeded the comment length limit and was cut.
     *
     * A warning rather than an error: the ticket is created and readable,
     * but the tail of what the customer wrote is gone, and an agent
     * answering from the visible part may be answering the wrong question.
     * `contentFormat` separates the HTML body, the plain-text body, and the
     * quoted original.
     */
    SupportInboundEmailContentTruncated: {
        data: typeOnly<{
            contentFormat: string;
            originalLength: number;
            truncatedLength: number;
            ticketIdentifier?: string;
        }>(),
    },

    /**
     * A ticket submission was refused as fraudulent.
     *
     * Deliberate refusal, not a fault in us, so a flood of these must not
     * read as the system breaking. `fraudSignal` is which heuristic fired,
     * which is the only thing that varies and the whole diagnosis when a
     * real customer is caught by one.
     */
    SupportTicketFraudRejected: { data: typeOnly<{ fraudSignal: string }>() },

    /**
     * A submitted email address was not a valid address.
     *
     * The address itself is not carried. These routes are public, so the value
     * is attacker-controlled and it is the submission rather than something we
     * need in order to know what refused.
     */
    EmailAddressInvalid: { statusCode: 400 },
} as const satisfies BaseErrorDeclarationsType;
