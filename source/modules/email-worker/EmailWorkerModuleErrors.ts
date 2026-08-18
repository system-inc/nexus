import { typeOnly } from '@nexus/source/utilities/type/Types';
import type { BaseErrorDeclarationsType } from '@nexus/source/api/errors/BaseErrorDeclaration';

/**
 * The failures the EmailWorker module can report.
 *
 * `statusCode` present means the failure can be raised; absent means it can only
 * be reported. Most of these happen on a send path with no caller waiting on a
 * status, which is why only the lookup declares one.
 */
export const EmailWorkerModuleErrors = {
    // No example email matches the identifier given.
    ExampleEmailNotFound: { statusCode: 404 },

    /**
     * A provider refused or failed an outbound send.
     *
     * `mailerName` is what makes this one identifier rather than one per
     * integration, and `statusCode` is what separates a rejected recipient from
     * a provider outage. Neither the recipient address nor the provider's
     * response body belongs in the identity: the address is the
     * highest-cardinality field on the row and would fragment one failure into
     * one identity per customer.
     */
    EmailSendFailed: {
        data: typeOnly<{
            mailerName: string;
            emailTopic: string;
            statusCode?: number;
            failureCode?: string;
        }>(),
    },

    /**
     * The row recording a send did not persist.
     *
     * The email itself went out. What is lost is the record that it did, which
     * is what a reply is matched against, so a customer answering that message
     * opens a new ticket instead of continuing the thread.
     */
    EmailLogWriteFailed: {
        data: typeOnly<{ emailTopic: string; toAddress: string }>(),
    },

    /**
     * The tracking pixel had no `</body>` to attach itself to.
     *
     * The pixel is spliced in at index -1, which puts it before the last
     * character of the message rather than at the end, so the engagement
     * tracking for that email is wrong rather than absent. Carries no data: the
     * helper that detects it is handed a body and a token and knows nothing else
     * about the send.
     */
    EmailTrackingPixelAnchorNotFound: {},

    /**
     * An email was withheld from a recipient by the deliverability check.
     *
     * Deliberate refusal, not a fault: a suppression, a bounce history, or an
     * unsubscribe. `blockReason` is the check that fired, which is the whole
     * diagnosis when a customer says they never got something.
     */
    EmailDeliverabilityRejected: {
        data: typeOnly<{ emailTopic: string; blockReason: string }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
