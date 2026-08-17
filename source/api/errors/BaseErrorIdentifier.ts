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

/**
 * The names a failure can have, and the shape of what each one carries.
 *
 * ## One name, two channels
 *
 * A failure is reported twice: once to whoever called us, as the `identifier` on
 * the error that crosses the wire, and once to us, as the identifier on the row
 * that lands on the board. Those used to be two vocabularies. `BaseLog` declared
 * `PascalCase` names for the board, and a separate set of `SCREAMING_SNAKE`
 * constants named the same failures for the wire, and nothing checked that the
 * two agreed. Nothing could: they had no overlap anywhere in the codebase, so
 * the duplication was invisible until a file needed both.
 *
 * They are one thing now, and this is where it is written down. An identifier
 * declared here is the string a caller branches on and the identity a row is
 * grouped by, which means the answer to "what failed" cannot differ depending on
 * who is asking.
 *
 * ## Why `Identifier` rather than `Code`
 *
 * `Code` implies a number, or an opaque token whose meaning lives in a lookup
 * table somewhere else. These are neither. `AccountSessionInvalid` is a name,
 * readable at the point it is thrown, at the point it is caught, and in a log
 * row with no decoder ring. The vocabulary matches the log's because it is the
 * log's.
 *
 * ## Why `PascalCase`
 *
 * The same reason every other declared name in the kingdom is: it reads as a
 * name rather than as shouting, and the string literal types elsewhere already
 * spell values this way. `SCREAMING_SNAKE_CASE` is reserved for values that
 * mirror an external system's grammar, and nothing outside our own two repos
 * defines these.
 *
 * ## Why this lives in nexus
 *
 * The API throws them and the web app branches on them, so they cross a
 * repository boundary and nexus is the only floor both stand on. They were
 * previously defined five times: in base's foundation, in three base modules, in
 * this file's neighbor, and again in the web app's structure. Those copies had
 * already drifted, each holding identifiers the others lacked.
 *
 * ## What belongs here, and what does not
 *
 * Only failures a client outside this repository can act on. A worker or a
 * module declares its own identifiers beside its own code, in the same shape,
 * because nothing across the boundary will ever branch on them. Consistency is
 * the shape being identical, not the file being the same one.
 *
 * ## The `Base` prefix, and what an identifier is named after
 *
 * Two different names, and only one of them takes the prefix.
 *
 * The machinery here is Base's, so it is spelled `BaseError…` like
 * {@link BaseError} beside it, {@link BaseLog}, and `BaseWorker`. A reader
 * seeing `BaseErrorDeclarationInterface` in a worker knows immediately that the
 * shape came from the floor rather than from the code they are reading.
 *
 * The identifiers themselves are named after the failure's own domain, never
 * after the layer that declares them: `AccountSessionInvalid`, not
 * `BaseAccountSessionInvalid`. The prefix would be answering a question nobody
 * asks. A caller branching on an identifier wants to know what failed, and the
 * identifier is the only place that can say so; which package it was declared
 * in is our business and changes when we move a module. Names that survive
 * refactors describe the thing, not its current address.
 *
 * The one place a prefix belongs in an identifier is when it names the system
 * the failure is about: `AppleStoreAccountSessionNotFound` earns `AppleStore`
 * because the App Store is the subject, not because a worker folder is.
 */

/**
 * What an identifier carries when it is reported.
 *
 * `statusCode` is part of the declaration rather than chosen at the throw site,
 * so one failure cannot answer 404 in one place and 400 in another. It is also
 * what separates a refusal from a fault: anything below 500 is the system
 * working and saying no, which is a warning on the board, and anything at or
 * above it is something that broke. That distinction used to be re-derived by
 * every boundary that caught an error.
 *
 * `data` is the shape of what varies between two occurrences. It exists so a
 * varying value is never formatted into a message: a token interpolated into
 * prose fragments one failure into forty identities on the board, which is the
 * failure mode the log vocabulary was written to prevent.
 */
export interface BaseErrorDeclarationInterface {
    // The HTTP status this failure answers with, and the refusal/fault line.
    readonly statusCode: number;

    // The shape of what varies between occurrences. `null` when nothing does.
    readonly data: Readonly<Record<string, unknown>> | null;
}

/**
 * A set of declarations, keyed by identifier.
 *
 * Written as a value with `as const satisfies`, not as a type. `BaseLog`
 * declares its vocabulary type-only and gives the reason: its runtime object was
 * "a runtime object nothing ever read". This one is read. Every boundary that
 * catches an error looks up `statusCode` to answer the caller and to decide
 * whether the row is a refusal or a fault, so the declarations have to survive
 * to runtime or that lookup needs a second structure to read from, and a second
 * structure is a second list that drifts.
 *
 * `satisfies` rather than a type annotation is what makes both halves work at
 * once: the object is checked against this shape, and `as const` keeps each
 * `statusCode` as its own literal, so a boundary reading one gets `403` rather
 * than `number`.
 */
export type BaseErrorDeclarationsType = Readonly<Record<string, BaseErrorDeclarationInterface>>;

/**
 * The data an identifier carries, for a call site to be checked against.
 *
 * Reads the phantom type off the declaration. See the note on `data` in
 * {@link BaseErrorIdentifiers} for why the value is null and the type is not.
 */
export type BaseErrorDataForType<
    Declarations extends BaseErrorDeclarationsType,
    Identifier extends keyof Declarations,
> = Declarations[Identifier]['data'];

/**
 * Every identifier the API can report to a caller, from one object.
 *
 * The declarations are authored per subject: the framework's own in
 * `base/BaseErrors`, and a module's beside that module under `modules/`. That
 * split is what keeps each file describable, and it is the whole reason this
 * file no longer holds a hundred and forty eight declarations under a name
 * claiming they were all Base's.
 *
 * They are composed back into one object here because a call site should not
 * have to know which file declared the failure it is raising.
 * `BaseError.raise(BaseErrorIdentifiers, BaseErrorIdentifierKeys.ProfileNotFound)`
 * reads the same whether the identifier came from the account module or the
 * router, and moving a declaration between files does not touch a single
 * caller.
 *
 * Nine files to author in, one object to use.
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

/**
 * Fails to compile if two declaration files declare the same identifier.
 *
 * The spread above is silent about collisions: the last one wins, and both a
 * duplicated name and a disagreeing status pass every check we run. A planted
 * `PostNotFound` at 418 in the support module compiled clean and answered 418.
 * That is the failure this whole vocabulary exists to prevent, arriving through
 * the back door, so it is worth a mechanism rather than a convention.
 *
 * Each entry below is `never` unless that file's identifiers are disjoint from
 * every file spread before it, which is what makes a duplicate a type error at
 * the point it is introduced rather than a silent overwrite at runtime.
 *
 * The identifier namespace is flat by design, which is what lets a name mean
 * something alone on a row with no file path attached. This is the cost of
 * that, paid once here.
 */
type IdentifiersAreDisjoint<Declared, AlreadyDeclared> =
    Extract<keyof Declared, keyof AlreadyDeclared> extends never ? true : never;

export const noDuplicateIdentifiers: [
    IdentifiersAreDisjoint<typeof AccountModuleErrors, typeof BaseErrors>,
    IdentifiersAreDisjoint<typeof ChatModuleErrors, typeof BaseErrors & typeof AccountModuleErrors>,
    IdentifiersAreDisjoint<
        typeof ContactModuleErrors,
        typeof BaseErrors & typeof AccountModuleErrors & typeof ChatModuleErrors
    >,
    IdentifiersAreDisjoint<
        typeof EmailModuleErrors,
        typeof BaseErrors & typeof AccountModuleErrors & typeof ChatModuleErrors & typeof ContactModuleErrors
    >,
    IdentifiersAreDisjoint<
        typeof FileStorageModuleErrors,
        typeof BaseErrors &
            typeof AccountModuleErrors &
            typeof ChatModuleErrors &
            typeof ContactModuleErrors &
            typeof EmailModuleErrors
    >,
    IdentifiersAreDisjoint<
        typeof NotificationModuleErrors,
        typeof BaseErrors &
            typeof AccountModuleErrors &
            typeof ChatModuleErrors &
            typeof ContactModuleErrors &
            typeof EmailModuleErrors &
            typeof FileStorageModuleErrors
    >,
    IdentifiersAreDisjoint<
        typeof PostModuleErrors,
        typeof BaseErrors &
            typeof AccountModuleErrors &
            typeof ChatModuleErrors &
            typeof ContactModuleErrors &
            typeof EmailModuleErrors &
            typeof FileStorageModuleErrors &
            typeof NotificationModuleErrors
    >,
    IdentifiersAreDisjoint<
        typeof SupportModuleErrors,
        typeof BaseErrors &
            typeof AccountModuleErrors &
            typeof ChatModuleErrors &
            typeof ContactModuleErrors &
            typeof EmailModuleErrors &
            typeof FileStorageModuleErrors &
            typeof NotificationModuleErrors &
            typeof PostModuleErrors
    >,
    IdentifiersAreDisjoint<
        typeof SystemLogModuleErrors,
        typeof BaseErrors &
            typeof AccountModuleErrors &
            typeof ChatModuleErrors &
            typeof ContactModuleErrors &
            typeof EmailModuleErrors &
            typeof FileStorageModuleErrors &
            typeof NotificationModuleErrors &
            typeof PostModuleErrors &
            typeof SupportModuleErrors
    >,
    IdentifiersAreDisjoint<
        typeof RateLimiterModuleErrors,
        typeof BaseErrors &
            typeof AccountModuleErrors &
            typeof ChatModuleErrors &
            typeof ContactModuleErrors &
            typeof EmailModuleErrors &
            typeof FileStorageModuleErrors &
            typeof NotificationModuleErrors &
            typeof PostModuleErrors &
            typeof SupportModuleErrors &
            typeof SystemLogModuleErrors
    >,
] = [true, true, true, true, true, true, true, true, true, true];

/**
 * The identifier of any failure Base can report.
 *
 * This is the type the `identifier` field carries, so a value outside the
 * declared set does not compile. The field used to be `string`, which is how a
 * bare `'EMAIL_SUPPRESSION_ERROR'` reached the wire without ever being declared.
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
