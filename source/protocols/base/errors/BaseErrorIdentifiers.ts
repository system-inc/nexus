// Dependencies - Nexus
import { AccountModuleErrors } from '@nexus/source/modules/account/AccountModuleErrors';
import { ChatModuleErrors } from '@nexus/source/modules/chat/ChatModuleErrors';
import { ContactModuleErrors } from '@nexus/source/modules/contact/ContactModuleErrors';
import { DiscordWebhookModuleErrors } from '@nexus/source/modules/discord-webhook/DiscordWebhookModuleErrors';
import { DurableWorkerModuleErrors } from '@nexus/source/modules/durable-worker/DurableWorkerModuleErrors';
import { EmailCampaignModuleErrors } from '@nexus/source/modules/email-campaign/EmailCampaignModuleErrors';
import { EmailDeliveryModuleErrors } from '@nexus/source/modules/email-delivery/EmailDeliveryModuleErrors';
import { EmailEngagementApiModuleErrors } from '@nexus/source/modules/email-engagement/api/EmailEngagementApiModuleErrors';
import { EmailInboundModuleErrors } from '@nexus/source/modules/email-inbound/EmailInboundModuleErrors';
import { EmailPreferencesModuleErrors } from '@nexus/source/modules/email-preferences/EmailPreferencesModuleErrors';
import { EmailSendingModuleErrors } from '@nexus/source/modules/email-sending/EmailSendingModuleErrors';
import { FeedbackModuleErrors } from '@nexus/source/modules/feedback/FeedbackModuleErrors';
import { FileStorageApiModuleErrors } from '@nexus/source/modules/file-storage-api/FileStorageApiModuleErrors';
import { FileStorageUploadModuleErrors } from '@nexus/source/modules/file-storage-upload/FileStorageUploadModuleErrors';
import { FileStorageModuleErrors } from '@nexus/source/modules/file-storage/FileStorageModuleErrors';
import { ImageProcessingModuleErrors } from '@nexus/source/modules/image-processing/ImageProcessingModuleErrors';
import { ImageModuleErrors } from '@nexus/source/modules/image/ImageModuleErrors';
import { MetricsModuleErrors } from '@nexus/source/modules/metrics/MetricsModuleErrors';
import { NotificationModuleErrors } from '@nexus/source/modules/notification/NotificationModuleErrors';
import { PostModuleErrors } from '@nexus/source/modules/post/PostModuleErrors';
import { RateLimiterModuleErrors } from '@nexus/source/modules/rate-limiter/RateLimiterModuleErrors';
import { SupportModuleErrors } from '@nexus/source/modules/support/SupportModuleErrors';
import { SystemLogModuleErrors } from '@nexus/source/modules/system-log/SystemLogModuleErrors';
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { BaseErrors } from '@nexus/source/protocols/base/errors/BaseErrors';

/**
 * Every identifier base and its stock modules can report, from one object.
 *
 * Authored per subject, the framework's own in {@link BaseErrors} and a
 * module's beside that module under `modules/`, which is what keeps each file
 * describable. Composed here because a call site should not have to know which
 * file declared what it is raising. It is also what a client branches on, so
 * the full union has to exist in one place even though the framework itself is
 * narrowed to its own declarations.
 *
 * Many files to author in, one object to use.
 */
export const BaseErrorIdentifiers = {
    ...BaseErrors,
    ...AccountModuleErrors,
    ...ChatModuleErrors,
    ...ContactModuleErrors,
    ...DurableWorkerModuleErrors,
    ...DiscordWebhookModuleErrors,
    ...EmailCampaignModuleErrors,
    ...EmailEngagementApiModuleErrors,
    ...EmailInboundModuleErrors,
    ...EmailPreferencesModuleErrors,
    ...EmailSendingModuleErrors,
    ...EmailDeliveryModuleErrors,
    ...FeedbackModuleErrors,
    ...FileStorageApiModuleErrors,
    ...FileStorageModuleErrors,
    ...FileStorageUploadModuleErrors,
    ...ImageModuleErrors,
    ...ImageProcessingModuleErrors,
    ...MetricsModuleErrors,
    ...NotificationModuleErrors,
    ...PostModuleErrors,
    ...RateLimiterModuleErrors,
    ...SupportModuleErrors,
    ...SystemLogModuleErrors,
} as const satisfies BaseErrorDeclarationsType;

/*
 * The spread above is silent about collisions: the last one wins, so a
 * duplicated name at a disagreeing status would pass the compiler. That is the
 * failure this vocabulary exists to prevent, so it gets a mechanism rather than
 * a convention: `base verify error-identifiers` parses every declaration file
 * and fails the build when one identifier is declared twice.
 *
 * It runs across every declaration file rather than only the ones spread here,
 * which is where a duplicate is actually likely: the app and worker tiers never
 * spread together, so nothing else compares them.
 */

/**
 * The identifier of any failure Base can report.
 *
 * This is the type the `identifier` field carries, so a value outside the
 * declared set does not compile, which is what keeps an undeclared string from
 * reaching the wire.
 */
export type BaseErrorIdentifierType = keyof typeof BaseErrorIdentifiers;

/**
 * Each identifier as its own string, for comparing and for throwing.
 *
 * `BaseErrorIdentifiers.OrderNotFound` is the declaration, an object holding the
 * status and the data shape. This is the name: `BaseErrorIdentifierKeys.OrderNotFound`
 * is `'OrderNotFound'`. Both are needed and they are easy to confuse, which is
 * why they are spelled differently rather than distinguished by a property
 * access a reader has to notice.
 *
 * Derived from the declarations rather than written out, so it cannot drift and
 * an identifier cannot exist in one and not the other. A bare string literal
 * would work at a comparison and is not used: it compiles after the identifier
 * it names has been renamed or removed, and then silently matches nothing.
 */
export const BaseErrorIdentifierKeys = Object.fromEntries(
    Object.keys(BaseErrorIdentifiers).map((identifier) => [identifier, identifier]),
) as { readonly [Identifier in BaseErrorIdentifierType]: Identifier };
