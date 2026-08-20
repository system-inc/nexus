// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the EmailCampaign module can report.
 *
 * `statusCode` present means the failure can be raised; absent means it can only
 * be reported.
 */
export const EmailCampaignModuleErrors = {
    /**
     * One attachment on a campaign email is over the per-file ceiling.
     *
     * 422 rather than 400: the request is well formed and the file is real, we
     * are declining to carry it. The size is data so the board groups every
     * oversized attachment as one failure rather than one per byte count.
     */
    EmailCampaignAttachmentTooLarge: {
        statusCode: 422,
        data: typeOnly<{ attachmentBytes: number; limitBytes: number }>(),
    },

    /**
     * The attachments together exceed what a message may carry.
     *
     * Separate from the per-file limit because the remedy differs: one file has
     * to shrink, or several have to be split across sends.
     */
    EmailCampaignAttachmentsTooLarge: {
        statusCode: 422,
        data: typeOnly<{ totalBytes: number; limitBytes: number }>(),
    },

    /**
     * Releasing held emails was asked for with neither bound.
     *
     * It has to refuse rather than fall through: the count below defaults to 1,
     * so a call with no bound would release a single arbitrary email instead of
     * the batch the caller meant.
     */
    EmailCampaignReleaseBoundMissing: { statusCode: 400 },

    /**
     * A campaign schedule named a cron the parser rejects.
     *
     * 500 and boot-time: `onCreate` throws before the worker serves anything and
     * nothing catches it, so a bad expression takes the worker down rather than
     * one call. It still runs on Cloudflare and reaches the trace stream, which
     * is why the expression is data rather than message text.
     */
    EmailCampaignScheduleCronInvalid: {
        statusCode: 500,
        data: typeOnly<{ cronExpression: string }>(),
    },

    /*
     * Log-only failures below: reported, never raised. No `statusCode`, because
     * nothing refused and there is no caller to answer, so
     * `EmailCampaignModule.error` will not accept them.
     *
     * These were `EmailCampaignModuleLogEventsType` in the module file until this
     * merge, a second vocabulary naming the same module's failures.
     */
    /**
     * A pending email was given up on and will never send.
     *
     * The end of the line for that message: the recipient never hears from
     * us, and depending on `deleteOnFailure` the row itself may be gone
     * too, which is why this needs to be a row of its own.
     *
     * `failureReason` is the provider's own text, carried as data rather
     * than formatted into the sentence. It used to be interpolated
     * alongside the email id, which would have fragmented one failure into
     * one identity per message.
     */
    PendingEmailPermanentlyFailed: {
        data: typeOnly<{
            pendingEmailId: string;
            emailTopic: string;
            failureReason: string;
        }>(),
    },

    /**
     * Sending a pending email threw outside the provider's own result.
     *
     * The provider path returns a status code; what reaches this catch is
     * everything else, so the email goes back on the queue with no
     * provider response to explain why.
     */
    PendingEmailProcessingFailed: {
        data: typeOnly<{
            pendingEmailId: string;
            emailTopic: string;
        }>(),
    },

    /**
     * The engagement record for a pending email did not persist.
     *
     * Deliberately non-fatal: the email itself already sent or already
     * failed. What is lost is the open/click tracking for that message, so
     * campaign numbers under-report with nothing marking the gap.
     * `engagementType` separates the sent record from the error record.
     */
    PendingEmailEngagementRecordFailed: {
        data: typeOnly<{
            pendingEmailId: string;
            engagementType: string;
        }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
