// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The failures the DiscordWebhook module can report.
 *
 * `statusCode` present means the failure can be raised; absent means it can only
 * be reported.
 */
export const DiscordWebhookModuleErrors = {
    /**
     * A declared webhook has no token in this environment.
     *
     * 500 and provider-time: the providers are built before any request exists,
     * and continuing would register a webhook that silently fails every post.
     * The configuration name is data because it is the fix, and because bare it
     * was interpolated twice into one sentence, minting an identity per webhook.
     */
    DiscordWebhookTokenMissing: {
        statusCode: 500,
        data: typeOnly<{ configurationName: string; environmentVariableName: string }>(),
    },

    // Log-only failures below: reported, never raised.
    /**
     * A caller named a webhook configuration this worker does not have.
     *
     * The message is dropped and no row is written, so the notification
     * simply never happened and nothing records that it was attempted.
     * `configName` is the whole diagnosis: it is almost always a worker
     * missing a config another worker has.
     */
    // eslint-disable-next-line nexus/consistency-no-abbreviated-identifier -- Base's DiscordWebhookDeliveryService, in its own repository, writes this key; renaming it here alone breaks that build.
    DiscordWebhookConfigNotFound: { data: typeOnly<{ configName: string }>() },

    /**
     * The request to Discord threw before any response came back.
     *
     * Distinct from a non-2xx, which the message log records in full. This
     * path stores a synthetic 500 with no error text, so the row that
     * survives says a send failed and cannot say why.
     */
    // eslint-disable-next-line nexus/consistency-no-abbreviated-identifier -- Base's DiscordWebhookDeliveryService, in its own repository, writes this key; renaming it here alone breaks that build.
    DiscordWebhookRequestFailed: { data: typeOnly<{ configName: string }>() },
} as const satisfies BaseErrorDeclarationsType;
