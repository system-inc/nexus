// Dependencies - Nexus
import type { ArgumentsWhenDataType } from '@nexus/source/types/ObjectTypes';

/**
 * What a failure is, and how one is declared.
 *
 * A failure is reported to two places under one name: to a caller, as the
 * `identifier` on the error that crosses the wire, and to us, as the identity a
 * log row is grouped by. One declaration serves both, so the answer to "what
 * failed" cannot differ depending on who is asking.
 *
 * ## Throwable and log-only are one list
 *
 * Some failures are raised and answered; others are only ever reported. A
 * notification type we have no case for is worth a row and cannot be thrown at
 * anyone, because nothing refused and there is no status to answer with.
 *
 * `statusCode` separates them, and its absence is meaningful:
 * {@link BaseErrorsInstanceInterface.error} accepts only identifiers that declare one, so
 * raising a log-only identifier does not compile.
 *
 * ## Naming
 *
 * An identifier is `PascalCase`, and named after the failure's own domain rather
 * than the layer that declares it: `AccountSessionInvalid`, not
 * `BaseAccountSessionInvalid`. A caller branching on one wants to know what
 * failed, and which package declared it changes when we move a module. A prefix
 * belongs only when it names the subject: `AppleStoreAccountSessionNotFound`
 * earns `AppleStore` because the App Store is what failed.
 *
 * `Identifier` rather than `Code`, because a code implies a number or an opaque
 * token whose meaning lives in a lookup table. These are readable at the throw,
 * at the catch, and on a row with no decoder ring.
 *
 * The machinery here is Base's and takes the prefix, like {@link BaseError}
 * beside it. The identifiers do not.
 *
 * ## What belongs in nexus
 *
 * Only failures a client outside this repository can act on, since nexus is
 * shared by both repositories. A worker or a module declares its own beside
 * its own code, in this same shape. Consistency is the shape being identical,
 * not the file being the same one.
 */
export interface BaseErrorDeclarationInterface {
    /**
     * The HTTP status this failure answers with, when it can be raised at all.
     *
     * Part of the declaration rather than chosen at the throw site, so one
     * failure cannot answer 404 in one place and 400 in another. It also
     * carries the refusal or fault line: below 500 the system worked and said
     * no, at or above it something broke.
     *
     * Absent means log-only.
     */
    readonly statusCode?: number;

    /**
     * The shape of what varies between two occurrences.
     *
     * Exists so a varying value is never formatted into a message, which
     * fragments one failure into one identity per value. Declared with
     * `typeOnly`: nothing reads the value, only its type.
     */
    readonly data?: Readonly<Record<string, unknown>>;
}

// A set of declarations, keyed by identifier.
export type BaseErrorDeclarationsType = Readonly<Record<string, BaseErrorDeclarationInterface>>;

// The identifiers a declaration set can raise, which is those declaring a status.
export type BaseThrowableIdentifierType<Declarations extends BaseErrorDeclarationsType> = {
    [Identifier in keyof Declarations]: Declarations[Identifier] extends { statusCode: number } ? Identifier : never;
}[keyof Declarations];

/**
 * The declarations as the log reads them: identifier to data shape.
 *
 * The log's vocabulary is a map from identifier straight to what that
 * identifier carries, since a log row has no status to answer with. This
 * projects one declaration set into that shape so both channels narrow against
 * the same list rather than against two lists that have to agree.
 */
export type BaseErrorLogDeclarationsType<Declarations extends BaseErrorDeclarationsType> = {
    readonly [Identifier in keyof Declarations]: Declarations[Identifier]['data'] extends Readonly<
        Record<string, unknown>
    >
        ? Declarations[Identifier]['data']
        : null;
};

// The data an identifier carries, or null when it carries none.
export type BaseErrorDataType<
    Declarations extends BaseErrorDeclarationsType,
    Identifier extends keyof Declarations,
> = Declarations[Identifier] extends { data: infer Data } ? Data : null;

/**
 * What a tier reports its failures through.
 *
 * One per tier: the framework, each module, each worker. `Base.error(...)` and
 * `Base.log.error(...)` are the same vocabulary reaching two places.
 */
export interface BaseErrorsInstanceInterface<Declarations extends BaseErrorDeclarationsType, RaisedError = Error> {
    /**
     * The failure, as an error to throw.
     *
     * Accepts only identifiers that declare a `statusCode`. The status comes
     * from the declaration and is never passed.
     *
     * The same argument shape as {@link BaseLogInstance.error} on the log
     * channel: identifier, then what varies, then what caused it. One
     * vocabulary should not need two calling conventions.
     */
    error: <Identifier extends BaseThrowableIdentifierType<Declarations>>(
        identifier: Identifier,
        ...rest: ArgumentsWhenDataType<
            BaseErrorDataType<Declarations, Identifier>,
            [data: BaseErrorDataType<Declarations, Identifier>, cause?: unknown],
            [data?: null, cause?: unknown]
        >
    ) => RaisedError;

    // Whether an identifier is one this vocabulary declares.
    declares: (identifier: string) => identifier is keyof Declarations & string;

    // The declaration for an identifier, for a boundary that needs its status.
    declarationFor: (identifier: keyof Declarations & string) => BaseErrorDeclarationInterface;
}
