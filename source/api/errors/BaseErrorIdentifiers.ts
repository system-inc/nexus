import { BaseErrors } from './BaseErrors';
import { AccountModuleErrors } from '../../modules/account/AccountModuleErrors';
import { ChatModuleErrors } from '../../modules/chat/ChatModuleErrors';
import { ContactModuleErrors } from '../../modules/contact/ContactModuleErrors';
import { EmailModuleErrors } from '../../modules/email/EmailModuleErrors';
import { FileStorageModuleErrors } from '../../modules/file-storage/FileStorageModuleErrors';
import { NotificationModuleErrors } from '../../modules/notification/NotificationModuleErrors';
import { PostModuleErrors } from '../../modules/post/PostModuleErrors';
import { RateLimiterModuleErrors } from '../../modules/rate-limiter/RateLimiterModuleErrors';
import { SupportModuleErrors } from '../../modules/support/SupportModuleErrors';
import { SystemLogModuleErrors } from '../../modules/system-log/SystemLogModuleErrors';
import type { BaseErrorDeclarationsType } from './BaseErrorDeclaration';

/**
 * Every identifier base and its stock modules can report, from one object.
 *
 * Authored per subject, the framework's own in {@link BaseErrors} and a
 * module's beside that module under `modules/`, which is what keeps each file
 * describable. Composed here because a call site should not have to know which
 * file declared what it is raising: `base.error('ProfileNotFound')` reads the
 * same whether the identifier came from the account module or the router, and
 * moving a declaration between files touches no caller.
 *
 * Many files to author in, one object to use.
 */
export const BaseErrorIdentifiers = {
    ...BaseErrors,
    ...AccountModuleErrors,
    ...ChatModuleErrors,
    ...ContactModuleErrors,
    ...EmailModuleErrors,
    ...FileStorageModuleErrors,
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
