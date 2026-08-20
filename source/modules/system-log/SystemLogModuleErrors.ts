// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

// The failures the system log module can report.
export const SystemLogModuleErrors = {
    // No system log issue matches the identifier given.
    SystemLogIssueNotFound: { statusCode: 404 },

    /**
     * A fingerprint is claimed by a hash row whose issue does not resolve.
     *
     * A replica that has the hash row and not yet the issue row looks exactly
     * like a genuinely broken mapping from here. Either way the unique index
     * has already refused a second issue for this fingerprint, so the write
     * cannot proceed. Kept a throw deliberately: swallowing it would record
     * the occurrence nowhere while reporting success. The fingerprint is not
     * carried, since it is a hash of caller-influenced content.
     */
    SystemLogFingerprintIssueUnresolvable: { statusCode: 500 },

    /*
     * Log-only failures below: reported, never raised. No `statusCode`, because
     * nothing refused and there is no caller to answer, so
     * `SystemLogModule.error` will not accept them.
     *
     * These were `SystemLogModuleLogEventsType` in `SystemLogModuleLog.ts`
     * until this merge, a second vocabulary naming the system-log module's
     * failures for the board while the list above named them for the wire.
     *
     * ## Why a logging subsystem reporting its own failures does not loop
     *
     * This is the one place that shape is worth thinking about rather than
     * assuming, so here is the reasoning written down.
     *
     * Everything declared here fires after the row is already inserted. Triage
     * runs on a row that exists, and notification runs after triage decided the
     * issue was worth telling someone about. So reporting one of these writes a
     * second, different row, a notification failure rather than the original
     * fault, and that row's own notification either succeeds or fails silently
     * on the next pass. It converges rather than compounds.
     *
     * The failure that would loop is the insert itself failing, and that one is
     * deliberately absent from this vocabulary. A row that cannot be written
     * cannot report that it could not be written; that failure surfaces in the
     * worker's own trace, which a human reads in the dashboard, and the tail
     * consumer's loop guard keeps it from arriving back here.
     *
     * ## Why these are worth rows at all
     *
     * The notification pair is the same shape: an issue crossed a threshold,
     * the system decided a human should hear about it, and the telling failed.
     * The issue is on the board either way, so nothing is lost about the
     * original fault. What is lost is the push, and the person who would have
     * acted on it does not know they were meant to. Silence here is a board
     * nobody looks at.
     */

    /**
     * An issue was triaged as worth an email and the email did not send.
     *
     * `fingerprint` rather than the issue's row id, because the fingerprint
     * is what a reader searches the board by and it survives an issue being
     * resolved and reopening.
     */
    SystemLogNotificationEmailFailed: { data: typeOnly<{ fingerprint: string }>() },

    /**
     * The same, for the Discord webhook.
     *
     * Separate from the email identifier rather than one `NotificationFailed`
     * with a channel field: the two fail for unrelated reasons (a mail
     * provider outage against a webhook URL that was rotated), and collapsing
     * them would put one issue on the board when two different things are
     * broken.
     */
    SystemLogNotificationWebhookFailed: { data: typeOnly<{ fingerprint: string }>() },

    /**
     * The scheduled digest of recent issues did not run to completion.
     *
     * A cron swallowing this is indistinguishable from a quiet day, which is
     * the worse of the two readings: nobody notices a report that stopped
     * arriving.
     */
    SystemLogReportFailed: {},

    /**
     * The report schedule named a cron the parser rejects.
     *
     * 500 and boot-time: `onCreate` throws before the worker serves anything and
     * nothing catches it, so a bad expression takes the whole worker down rather
     * than one call. Declared rather than bare because that failure still runs
     * on Cloudflare and reaches the trace stream, where the expression belongs in
     * data instead of minting one identity per typo.
     */
    SystemLogReportScheduleCronInvalid: {
        statusCode: 500,
        data: typeOnly<{ cronExpression: string }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
