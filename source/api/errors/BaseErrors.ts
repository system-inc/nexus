import { typeOnly } from '@nexus/source/utilities/type/Types';
import type { BaseErrorDeclarationsType } from '@nexus/source/api/errors/BaseErrorDeclaration';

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
    RequestDeserializationFailed: { statusCode: 400 },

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
    ExpirationDateNotInFuture: { statusCode: 422 },

    /**
     * A time range started at or after it ended.
     *
     * Distinct from {@link ExpirationDateNotInFuture}, which is one time
     * against now: here the two bounds are only wrong relative to each other,
     * and either one alone would have been fine.
     */
    TimeRangeInvalid: { statusCode: 400 },

    // Routing

    /**
     * No route answers the request.
     *
     * The router's catch-all, and the one identifier here a client is most
     * likely to see. Separate from every resource-specific `…NotFound` on
     * purpose: those mean the route ran and found nothing, this means there was
     * no route.
     */
    RouteNotFound: { statusCode: 404 },

    // Web sockets

    /**
     * No web socket delegate is registered for the path.
     *
     * A deployment or wiring fault seen as a 404 by the caller: the path looks
     * like a socket endpoint and nothing is listening on it.
     */
    WebSocketDelegateNotFound: { statusCode: 404 },

    // A request reached a web socket route without an `Upgrade: websocket` header.
    WebSocketUpgradeRequired: { statusCode: 426 },

    // A socket upgrade was not authorized by the delegate.
    WebSocketUpgradeUnauthorized: { statusCode: 401 },

    // A web socket operation this service does not implement was requested.
    WebSocketOperationNotImplemented: { statusCode: 501 },

    /**
     * A socket identifier header was absent or named a different path than the
     * route it arrived on.
     *
     * One identifier because both mean the header cannot be trusted to name
     * this connection, and neither tells the caller anything they can act on
     * beyond reconnecting.
     */
    WebSocketIdentifierInvalid: { statusCode: 400 },

    /**
     * The durable object backing a socket could not be found.
     *
     * The socket is known and its backing object is not, which is a different
     * failure from {@link WebSocketDelegateNotFound} and worth its own name:
     * one is wiring, this one is state that went missing.
     */
    WebSocketDurableObjectNotFound: { statusCode: 404, data: typeOnly<{ socketId: string }>() },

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
    RequestBodyMalformed: { statusCode: 400 },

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
    DatabaseNotFound: { statusCode: 404 },

    /**
     * No table matches the name given within the database.
     *
     * 422 rather than 404 because the database resolved and the request is
     * well formed, so the caller named something that is not there rather than
     * reaching a route that does not exist.
     */
    DatabaseTableNotFound: { statusCode: 422 },

    /**
     * A column named in a filter, an ordering, or a metric is not on the
     * table.
     *
     * One identifier for all three because the fact is identical. The submitted
     * name is not carried: the caller sent it and it is what a probe would vary.
     */
    DatabaseColumnNotFound: { statusCode: 422 },

    // Durable objects and namespaces

    /**
     * A durable object namespace was not named, or is not one this deployment
     * exposes.
     *
     * Covers an omitted namespace where several are configured and a namespace
     * outside the allowlist. Merged so a caller cannot use the difference to
     * discover which namespaces a deployment runs.
     */
    DurableObjectNamespaceUnavailable: { statusCode: 400 },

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

    /*
     * Log-only failures below: reported, never raised. No `statusCode`, because
     * nothing refused and there is no caller to answer, so `Base.error()` will
     * not accept them.
     *
     * These were `BaseLogEventsType` until this merge, a second vocabulary
     * naming the framework's failures for the board while the list above named
     * them for the wire. `WebSocketDurableObjectNotFound` was in both.
     */

    // Request surfaces

    /**
     * A request failed before any handler could answer it.
     *
     * Only pre-dispatch failures reach this: the router and the RPC
     * dispatcher both catch and return a response, so anything here broke
     * while building the container, rewriting the URL, or resolving the
     * surface. No operation name exists yet, which is why none is carried.
     */
    RequestHandlingFailed: {},

    /**
     * A handler threw something that is not a client error.
     *
     * The route is data because it is the only thing that separates two
     * occurrences; the error carries the rest. Kept distinct from
     * {@link RequestHandlingFailed}, which fires before a handler was ever
     * chosen.
     */
    RouteHandlerFailed: { data: typeOnly<{ route: string }>() },

    // Applying the collected response headers threw.
    ResponseHeadersFailed: {},

    // A deferred action queued during a request did not complete.
    DeferredActionFailed: {},

    // The request container did not dispose cleanly after its deferred work.
    RequestContainerDisposeFailed: {},

    // Router

    /**
     * A worker came up with a router that creates no routes.
     *
     * Not warned under the CLI, where a dummy router is the intended state.
     * Anywhere else it means the worker is running and cannot answer
     * anything.
     */
    RouterUnavailable: {},

    // `bindRoutes` ran a second time; the second call was ignored.
    RouterAlreadyInitialized: {},

    /**
     * A registered service declared no routes, so it answers nothing.
     *
     * The service name is data: it is what varies, and it is the whole
     * diagnosis.
     */
    RouterServiceRoutesNotFound: { data: typeOnly<{ serviceName: string }>() },

    /**
     * A route parameter's decorator metadata is unusable.
     *
     * `Invalid` rather than `Failed`: nothing broke, the declaration was
     * checked against what a parameter needs and declined. `reason`
     * separates the two shapes this takes (a parameter with neither name
     * nor type, a header parameter with no name) without splitting the
     * identity.
     */
    RouterParameterInvalid: { data: typeOnly<{ reason: string }>() },

    /**
     * A path parameter could not be percent-decoded, so the raw value was
     * kept.
     */
    RouterParameterDecodeFailed: { data: typeOnly<{ parameterName: string }>() },

    // RPC

    /**
     * An RPC call named a procedure this worker will not run.
     *
     * One identifier for every route to not-found — unknown in the metadata
     * registry, service not registered on this worker, procedure missing
     * from the service — because the caller sees one outcome and the
     * operator asks one question. `reason` says which of the three it was,
     * and `procedure` is what varies.
     */
    RpcProcedureNotFound: {
        data: typeOnly<{
            procedure: string;
            reason: string;
            serviceName?: string;
        }>(),
    },

    // The request body was not a well-formed remote procedure call.
    RpcRequestInvalid: {},

    /**
     * An internal-only procedure was called by something not allowed to
     * call it.
     *
     * `Rejected`, not `Failed`: the guard worked and said no. `reason`
     * carries which check refused (not an internal request, no origin
     * server, origin not in `allowedWorkers`) and `origin` carries the
     * caller, so a misconfigured service binding reads as one identity with
     * a varying origin rather than one identity per worker name.
     */
    RpcRequestRejected: {
        data: typeOnly<{
            procedure: string;
            reason: string;
            origin: string | null;
        }>(),
    },

    // The container could not build the service that owns this procedure.
    RpcServiceUnavailable: { data: typeOnly<{ procedure: string }>() },

    // A procedure threw something that is not a client error.
    RpcProcedureFailed: { data: typeOnly<{ procedure: string }>() },

    /**
     * An RPC call did not satisfy the procedure's signature.
     *
     * One identifier for a value that failed validation and for a required
     * argument that was never sent: both mean the caller and the server
     * disagree about the signature, which is one question to answer.
     * `reason` separates them, and the argument index is data rather than
     * message text because it is what varies between two occurrences of the
     * same procedure being called wrong.
     */
    RpcArgumentInvalid: {
        data: typeOnly<{
            procedure: string;
            argumentIndex: number;
            reason: string;
        }>(),
    },

    // Deserializing an RPC argument threw.
    RpcArgumentDeserializeFailed: {
        data: typeOnly<{
            procedure: string;
            argumentIndex: number;
        }>(),
    },

    // GraphQL

    /**
     * Yoga reported a fault through its own logging hook.
     *
     * Yoga hands us a variadic argument list rather than an error, so what
     * it said is flattened into `detail`. This is the one identifier here
     * whose data is prose, and it is prose we did not write: the alternative
     * is dropping what the GraphQL server was trying to tell us.
     */
    GraphQlServerFailed: { data: typeOnly<{ detail: string }>() },

    // A GraphQL argument did not satisfy its validation constraints.
    GraphQlArgumentInvalid: {},

    // A GraphQL resolver threw something that is not a client error.
    GraphQlResolverFailed: {},

    // Events

    /**
     * A deferred event could not be emitted after the response was sent.
     *
     * There is no caller left to receive this, which is the reason it is a
     * row rather than a rethrow.
     */
    EventDeferredEmitFailed: { data: typeOnly<{ eventName: string }>() },

    /**
     * One listener threw while handling an event.
     *
     * Per listener rather than per event: the other listeners still ran, so
     * the failing listener is the diagnosis and the event name alone would
     * hide which one it was.
     */
    EventListenerFailed: {
        data: typeOnly<{
            eventName: string;
            listener: string;
        }>(),
    },

    // Reporting an unhandled error to the event bus itself threw.
    UnhandledErrorReportFailed: {},

    // Queue

    /**
     * A batch of queue messages did not process; the platform will retry.
     *
     * The message type is data because one delivery carries several types
     * and only one of them broke. Reported from the consumer, which is the
     * only place that knows which type it was.
     */
    QueueMessageBatchFailed: { data: typeOnly<{ messageType: string }>() },

    /**
     * A queue delivery failed before any type could be attributed.
     *
     * Distinct from {@link QueueMessageBatchFailed}: that one names the
     * type that broke, this one fires at the surface where the consumer
     * itself, or the container it needed, is what failed.
     */
    QueueDeliveryFailed: {},

    // Scheduled

    // A scheduled run did not complete.
    ScheduledEventFailed: {},

    /**
     * A cron fired with no executable registered to answer it.
     *
     * The worker is deployed with a schedule nothing listens to, which is a
     * configuration fault that is otherwise completely silent.
     */
    ScheduledExecutableNotFound: { data: typeOnly<{ cron: string | null }>() },

    // A scheduled executable threw.
    ScheduledExecutableFailed: { data: typeOnly<{ executableName: string }>() },

    // Web sockets

    /**
     * A socket event arrived on a socket carrying no attached connection.
     *
     * There is no way to tell which delegate owns the socket, so the event
     * cannot be routed anywhere. `event` says which path hit it, because the
     * cause is the same missing attachment wherever it surfaces.
     *
     * Three paths resolve the connection and only the message path reports.
     * Close forwards nothing to a delegate that was already leaving, and the
     * error path has just logged the error it was carrying, so a second row
     * saying the socket had no attachment would double every one of those.
     *
     * `Missing` rather than `NotFound`, which its two neighbours here earn and
     * this does not: those resolve a socket to a durable object and a path to a
     * delegate, and come back empty. Nothing is looked up here. The connection
     * rides on the socket as a Cloudflare attachment, so its absence means the
     * socket arrived without one rather than that a store was consulted.
     */
    WebSocketConnectionMissing: { data: typeOnly<{ event: string }>() },

    // The transport under a socket raised an error.
    WebSocketFailed: {},

    /**
     * An error event was routed to a socket's delegate.
     *
     * Distinct from {@link WebSocketFailed}, which is the transport
     * breaking. This one covers the protocol layer, including the events
     * this service synthesizes for a message it refused (a binary frame, a
     * payload that is not a `WebSocketEvent`), so `errorType` is what
     * separates two occurrences and belongs in data.
     */
    WebSocketEventRejected: { data: typeOnly<{ errorType: string }>() },

    /**
     * A socket id already had live connections when a new one arrived; the
     * old ones were closed.
     */
    WebSocketConnectionReplaced: {
        data: typeOnly<{
            socketId: string;
            existingCount: number;
        }>(),
    },

    // A socket id resolved to more than one live socket; the first was used.
    WebSocketAmbiguous: { data: typeOnly<{ socketId: string }>() },

    // The durable object provider a delegate needs could not be built.
    WebSocketDurableObjectProviderUnavailable: {},

    // Authorizing a socket upgrade did not succeed.
    WebSocketUpgradeRejected: {
        data: typeOnly<{
            url: string;
            status: number | null;
        }>(),
    },

    // A base socket lifecycle hook rejected after the socket was accepted.
    WebSocketLifecycleHookFailed: { data: typeOnly<{ operation: string }>() },

    // Node runtime

    // A request exceeded the node server's timeout and its socket was destroyed.
    NodeRequestExpired: { data: typeOnly<{ requestTimeout: number }>() },

    // The shutdown handler threw while the process was already exiting.
    NodeShutdownFailed: { data: typeOnly<{ signal: string }>() },

    // A promise passed to a detached execution context rejected.
    DetachedWaitUntilFailed: {},

    // Configuration

    /**
     * A key-value store was requested with no binding configured for it.
     *
     * `Unavailable` rather than `Invalid`: the name is fine, the dependency
     * it names is not there.
     */
    KeyValueStorageUnavailable: { data: typeOnly<{ storageName: string }>() },

    /**
     * An entity reached the ORM with no table metadata on it or any
     * ancestor.
     *
     * Almost always a missing decorator, and almost always fatal further
     * down, so it is worth a row rather than a debug line.
     */
    OrmMetadataNotFound: { data: typeOnly<{ entityName: string }>() },

    /**
     * A Durable Object's SQLite migration did not apply.
     *
     * The runner fails fast and rethrows, so the request that triggered it
     * fails and the next access retries from the same migration. That makes
     * a stuck object look like an intermittently failing endpoint rather
     * than a migration problem, which is why the migration itself needs to
     * be on the board by name.
     */
    OrmDurableMigrationFailed: { data: typeOnly<{ migrationTag: string }>() },

    /**
     * A Durable Object holds two migration ledgers and the runner declined
     * to choose between them.
     *
     * Deliberate: resolving which is authoritative is not a decision a
     * migration runner should make silently, so it leaves both and says so.
     * A warning rather than an error because nothing broke - but the object
     * will not migrate again until a human looks.
     */
    OrmDurableMigrationLedgerAmbiguous: {
        data: typeOnly<{
            migrationsTable: string;
        }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
