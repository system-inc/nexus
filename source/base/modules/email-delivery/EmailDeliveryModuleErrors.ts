// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/base/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the EmailWorker module can report.
 *
 * `statusCode` present means the failure can be raised; absent means it can only
 * be reported. Most of the send-path failures happen with no caller waiting on a
 * status, which is why they declare none.
 *
 * The wiring failures at the end are the other kind. They are raised out of the
 * module's providers while the worker is starting, before any request exists, so
 * their status is never answered to anyone. They declare one because raising
 * requires it, and 500 because a worker that cannot build its mailer is broken
 * rather than misused.
 */
export const EmailDeliveryModuleErrors = {
    // No example email matches the identifier given.
    ExampleEmailNotFound: { statusCode: 404 },

    /**
     * No email template is registered under the type asked for.
     *
     * One identifier for the example-email preview lookup and the real send
     * path, because both are the same miss in the same registry. 500 rather
     * than 404: templates are registered by the worker at boot from its own
     * settings, so a type with nothing behind it is a build that shipped the
     * enum without the template, and no different request would find it. The
     * type string is not carried; it reaches the send path from stored
     * campaign and notification rows.
     */
    EmailTemplateTypeNotFound: { statusCode: 500 },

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

    /*
     * Wiring failures below: raised while the module builds its providers, all
     * 500, none of them ever answered to a caller. Each one stops the worker
     * from starting, which is the point. A mailer that half-configured itself
     * would either drop mail silently or send it from the wrong place, and both
     * are worse than not booting.
     */

    /**
     * Delivery suppression was asked for in an environment that forbids it.
     *
     * The guard is an allowlist, so this fires for any environment not named on
     * it rather than for Production alone. `environmentType` is a closed set and
     * `askedBy` names which of the two switches requested it, which is the whole
     * remedy: unset the variable, or change the module's setting.
     */
    MailerDeliverySuppressionNotAllowed: {
        statusCode: 500,
        data: typeOnly<{
            environmentType: string;
            askedBy: 'EnvironmentVariable' | 'ModuleSetting';
        }>(),
    },

    /**
     * MailChannels was selected without the DomainKeys Identified Mail (DKIM) values it signs with.
     *
     * One identifier for the domain and the selector, discriminated by `field`:
     * they are set together, read from the same two places, and missing either
     * one leaves the same unsignable mailer. The private key is not here because
     * it is required rather than optional and fails in the configuration layer.
     */
    MailChannelsDkimConfigurationMissing: {
        statusCode: 500,
        data: typeOnly<{ field: 'DkimDomain' | 'DkimSelector' }>(),
    },

    /**
     * The Cloudflare mailer found no `send_email` binding to send through.
     *
     * The binding is declared in wrangler configuration rather than in code, so
     * this is the deployment and the module disagreeing about what exists. The
     * binding name is not carried: it is ours, not a caller's, and it is already
     * in the wrangler file anyone reading this row will open.
     */
    CloudflareSendEmailBindingNotFound: { statusCode: 500 },

    /**
     * The configured mailer type is not one this module can build.
     *
     * Reached only when settings name a type the provider has no branch for, so
     * it is a settings value outrunning the code rather than anything at
     * runtime. The submitted type is not carried, because it is the unbounded
     * half of the mismatch and the branch list is the bounded half.
     */
    MailerTypeUnknown: { statusCode: 500 },

    /**
     * A module URL has no value for the environment and no `@default`.
     *
     * Covers `websiteBaseUrl`, `apiBaseUrl` and `assetsBaseUrl`, which are one
     * failure with one remedy: add the environment to that setting or give it a
     * default. `settingName` is the closed set that says which, and
     * `environmentType` is the other half of the lookup that missed.
     */
    EmailWorkerUrlNotConfigured: {
        statusCode: 500,
        data: typeOnly<{
            settingName: 'websiteBaseUrl' | 'apiBaseUrl' | 'assetsBaseUrl';
            environmentType: string;
        }>(),
    },

    /**
     * Rendering or sending one template to one recipient failed, across RPC.
     *
     * 500 because the caller asked for something legitimate and our side could
     * not do it. The three fields are what the caller cannot recover on its own:
     * it already knows the name of the failure, and what it is missing is which
     * template, which recipient, and what the provider or the renderer said.
     *
     * They are data rather than an interpolated sentence for the usual reason.
     * Bare, the message carried the recipient address, so one broken template
     * minted one identity per customer it failed for.
     */
    EmailTemplateSendFailed: {
        statusCode: 500,
        data: typeOnly<{ templateType: string; toAddress: string; reason: string }>(),
    },

    /**
     * A template rendered before the email worker resolved its settings.
     *
     * 500: templates render with no module or request context, so reaching this
     * means initialization did not run or did not finish. Returning a partial
     * settings object instead would render every email with missing branding and
     * broken unsubscribe links rather than failing the render, which is why this
     * throws at all.
     */
    EmailTemplateSettingsUnavailable: { statusCode: 500 },
} as const satisfies BaseErrorDeclarationsType;
