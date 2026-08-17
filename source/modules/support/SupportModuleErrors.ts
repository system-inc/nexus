import { typeOnly } from '../../utilities/type/Types';
import type { BaseErrorDeclarationsType } from '../../api/errors/BaseErrorIdentifier';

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
    SupportTicketAccessDenied: { statusCode: 403, data: null },

    // A ticket identifier was required and the request carried none.
    SupportTicketIdentifierMissing: { statusCode: 400, data: null },

    // No support ticket comment matches the identifier given.
    SupportTicketCommentNotFound: { statusCode: 404, data: null },

    /**
     * A ticket carries no comments where the operation needs at least one.
     *
     * Raised when replying to a ticket that has nothing to reply to and when
     * a notification needs a user comment to answer. Every ticket is created
     * with an initial comment, so this is closer to an inconsistency than a
     * refusal, and it stays a 422 because the request itself is well formed.
     */
    SupportTicketHasNoComments: { statusCode: 422, data: null },

    /**
     * A ticket has sent no email that a reply could thread onto.
     *
     * Distinct from {@link SupportTicketHasNoComments}: comments exist, none
     * of them was ever delivered by email, so there is no message id to
     * answer.
     */
    SupportTicketHasNoEmailToReplyTo: { statusCode: 422, data: null },

    /**
     * A comment is not in the review state the operation requires.
     *
     * Raised by approving and by editing a comment that is no longer pending.
     * The current status is not carried: it is our workflow state and a client
     * that needs it can re-read the comment.
     */
    SupportTicketCommentNotPendingReview: { statusCode: 409, data: null },

    /**
     * A user-authored comment was marked as requiring review.
     *
     * Review is for outbound agent replies, so this asks for a state the
     * workflow has no meaning for rather than one it merely refuses.
     */
    SupportTicketCommentReviewNotApplicable: { statusCode: 409, data: null },

    /**
     * A proactive ticket was created without a usable initial comment.
     *
     * Covers a missing initial comment and one flagged for review, which are
     * one rule from the caller's side: an agent-initiated ticket has to open
     * with a message that goes out immediately.
     */
    SupportTicketInitialCommentInvalid: { statusCode: 400, data: null },

    /**
     * An agent-initiated ticket was created with no account context.
     *
     * A wiring fault rather than anything a caller submitted: the route that
     * reaches this is only callable by an agent, and an agent always has a
     * session.
     */
    SupportTicketAgentContextMissing: { statusCode: 500, data: null },

    // A support ticket type outside the accepted set was submitted.
    SupportTicketTypeInvalid: { statusCode: 400, data: null },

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
    SupportEmailSendFailed: { statusCode: 500, data: null },

    /**
     * An uploaded attachment could not be stored.
     *
     * The underlying error is attached as the cause rather than formatted into
     * a message, so one storage outage does not become one identity per file
     * name on the board.
     */
    AttachmentProcessingFailed: { statusCode: 500, data: null },
} as const satisfies BaseErrorDeclarationsType;
