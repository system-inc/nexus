import { typeOnly } from '../../utilities/type/Types';
import type { BaseErrorDeclarationsType } from './BaseErrorIdentifier';

/**
 * The failures the framework itself can report.
 *
 * Routing, request validation, web sockets, the database layer, and the generic
 * shapes that belong to no single module: a lookup with no arguments, a record
 * still referenced by another, a time range the wrong way round. These are raised
 * by base's own machinery rather than by anything built on it.
 *
 * A module's failures live beside that module under `modules/`. The test is
 * whether the failure knows what a Profile or a Post is; these do not.
 *
 * The shape is `BaseErrorIdentifiers`': one identifier, one status, one data
 * shape, all declared once. See `errors/BaseErrorIdentifier` for why.
 */
export const BaseErrors = {
    // Authorization

    // Request validation

    /**
     * An argument did not satisfy its validation constraints.
     *
     * `validationErrors` carries the per-field detail, which is what a form
     * needs to mark individual inputs rather than show one banner.
     */
    ArgumentValidationFailed: {
        statusCode: 400,
        data: typeOnly<{ validationErrors: readonly unknown[] }>(),
    },

    // A value could not be deserialized into the shape the handler declared.
    RequestDeserializationFailed: { statusCode: 400, data: null },

    /**
     * A value was the wrong type for the parameter it was passed to.
     *
     * `parameterName` is the name the route declared, which is ours rather
     * than the caller's, so it names the input to mark without writing a
     * submitted value onto the row.
     */
    RequestArgumentTypeInvalid: {
        statusCode: 400,
        data: typeOnly<{ parameterName: string }>(),
    },

    // Limits

    /**
     * A record cannot be deleted while other rows still reference it.
     *
     * Raised for an access role that is still assigned and for an entitlement
     * still held by profiles, which are one rule: clear the dependents first.
     * `recordType` says which, so a client can name the right cleanup step.
     */
    RecordInUse: {
        statusCode: 422,
        data: typeOnly<{ recordType: string }>(),
    },

    /**
     * A lookup was given none of the alternative arguments it accepts.
     *
     * `accepted` carries the names, which is the part that varies between
     * call sites and is exactly what fragmented this into one spelling per
     * lookup before it was declared.
     */
    LookupArgumentsMissing: {
        statusCode: 422,
        data: typeOnly<{ accepted: readonly string[] }>(),
    },

    // An expiry was given a time that has already passed.
    ExpirationDateNotInFuture: { statusCode: 422, data: null },

    /**
     * A time range started at or after it ended.
     *
     * Distinct from {@link ExpirationDateNotInFuture}, which is one time
     * against now: here the two bounds are only wrong relative to each other,
     * and either one alone would have been fine.
     */
    TimeRangeInvalid: { statusCode: 400, data: null },

    // Routing

    /**
     * No route answers the request.
     *
     * The router's catch-all, and the one identifier here a client is most
     * likely to see. Separate from every resource-specific `…NotFound` on
     * purpose: those mean the route ran and found nothing, this means there was
     * no route.
     */
    RouteNotFound: { statusCode: 404, data: null },

    // Web sockets

    /**
     * No web socket delegate is registered for the path.
     *
     * A deployment or wiring fault seen as a 404 by the caller: the path looks
     * like a socket endpoint and nothing is listening on it.
     */
    WebSocketDelegateNotFound: { statusCode: 404, data: null },

    // A request reached a web socket route without an `Upgrade: websocket` header.
    WebSocketUpgradeRequired: { statusCode: 426, data: null },

    // A socket upgrade was not authorized by the delegate.
    WebSocketUpgradeUnauthorized: { statusCode: 401, data: null },

    // A web socket operation this service does not implement was requested.
    WebSocketOperationNotImplemented: { statusCode: 501, data: null },

    /**
     * A socket identifier header was absent or named a different path than the
     * route it arrived on.
     *
     * One identifier because both mean the header cannot be trusted to name
     * this connection, and neither tells the caller anything they can act on
     * beyond reconnecting.
     */
    WebSocketIdentifierInvalid: { statusCode: 400, data: null },

    /**
     * The durable object backing a socket could not be found.
     *
     * The socket is known and its backing object is not, which is a different
     * failure from {@link WebSocketDelegateNotFound} and worth its own name:
     * one is wiring, this one is state that went missing.
     */
    WebSocketDurableObjectNotFound: { statusCode: 404, data: null },

    // Querying and sorting

    /**
     * A sort key is not one the query supports.
     *
     * `accepted` carries the allowed keys, which is the part that varies
     * between the post and sub-topic orderings and is exactly what spelled one
     * failure two ways before it was declared. The rejected key is the
     * caller's own string and is not carried back.
     */
    SortKeyUnsupported: {
        statusCode: 400,
        data: typeOnly<{ accepted: readonly string[] }>(),
    },

    /**
     * A filter used an operator the field does not support.
     *
     * `accepted` names the operators the field does take, so a client can
     * correct the query rather than guess which of several filters refused.
     */
    FilterOperatorUnsupported: {
        statusCode: 400,
        data: typeOnly<{ field: string; accepted: readonly string[] }>(),
    },

    /**
     * A submitted field ran past its length limit.
     *
     * Carries the shape of the failure rather than the content that failed,
     * so a rejected title does not put the caller's string on the board.
     */
    FieldTooLong: {
        statusCode: 400,
        data: typeOnly<{ field: string; limit: number; length: number }>(),
    },

    /**
     * A content format outside the accepted set was submitted.
     *
     * `accepted` names the formats, which is the part a client needs and the
     * part that stays ours rather than theirs.
     */
    ContentFormatInvalid: {
        statusCode: 400,
        data: typeOnly<{ accepted: readonly string[] }>(),
    },

    // Request and RPC framing

    /**
     * A request body was not the shape the endpoint expects.
     *
     * Raised by the RPC dispatcher for a body that is not JSON and for JSON
     * that is not an RPC call, and by the web socket RPC driver for a
     * non-string body. One identifier because a caller can do nothing
     * different with the distinction, and splitting a parse failure from a
     * shape failure would say which half of the envelope we got far enough to
     * read.
     */
    RequestBodyMalformed: { statusCode: 400, data: null },

    /**
     * A required argument was absent.
     *
     * `parameterName` is the name the route declared, which is ours rather
     * than the caller's, so it is safe to carry and is what lets a client mark
     * the missing input instead of showing one banner for every parameter.
     * Separate from {@link RequestArgumentTypeInvalid}, which is a value that
     * arrived and was the wrong type.
     */
    RequestArgumentMissing: {
        statusCode: 400,
        data: typeOnly<{ parameterName: string }>(),
    },

    // Data interaction

    /**
     * No database matches the identifier given, or this deployment does not
     * expose it.
     *
     * Deliberately merged: splitting them would let a caller walk the
     * identifier space to learn which databases exist behind the allowlist.
     */
    DatabaseNotFound: { statusCode: 404, data: null },

    /**
     * No table matches the name given within the database.
     *
     * 422 rather than 404 because the database resolved and the request is
     * well formed, so the caller named something that is not there rather than
     * reaching a route that does not exist.
     */
    DatabaseTableNotFound: { statusCode: 422, data: null },

    /**
     * A column named in a filter, an ordering, or a metric is not on the
     * table.
     *
     * One identifier for all three because the fact is identical and prose was
     * the only thing separating five spellings of it. The submitted name is
     * not carried: the caller sent it and it is what a probe would vary.
     */
    DatabaseColumnNotFound: { statusCode: 422, data: null },

    // Durable objects and namespaces

    /**
     * A durable object namespace was not named, or is not one this deployment
     * exposes.
     *
     * Covers an omitted namespace where several are configured and a namespace
     * outside the allowlist. Merged so a caller cannot use the difference to
     * discover which namespaces a deployment runs.
     */
    DurableObjectNamespaceUnavailable: { statusCode: 400, data: null },

    /**
     * A lookup was given more than one of the alternative arguments it
     * accepts.
     *
     * The mirror of {@link LookupArgumentsMissing}, and separate from it
     * because the remedy is the opposite: drop one rather than supply one.
     * `accepted` names the alternatives, which is the part that varies between
     * call sites.
     */
    LookupArgumentsAmbiguous: {
        statusCode: 400,
        data: typeOnly<{ accepted: readonly string[] }>(),
    },

    // System log issues
} as const satisfies BaseErrorDeclarationsType;
