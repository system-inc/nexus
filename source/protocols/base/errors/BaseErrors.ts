// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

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

    /**
     * Two committed schema files declare the same type differently.
     *
     * The generator emits a shared type into every module that references it, so
     * the copies are expected to be byte identical. When they are not, the merge
     * that reassembles the served contract would resolve it by whichever file it
     * read first, and then compare against a schema no client actually holds.
     *
     * A generator fault rather than anything a caller sent, and worth stopping
     * for: the alternative is a verify that silently checks the wrong contract.
     */
    GraphQlDestinationTypeDiverged: {
        statusCode: 500,
        data: typeOnly<{ typeName: string }>(),
    },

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

    /**
     * A promise was rejected with nothing awaiting it, anywhere in the isolate.
     *
     * Reported by the isolate's `unhandledrejection` listener, the net under every
     * other boundary: a rejection after the response was sent, or during module
     * evaluation before any request. It has no request, container or bus, so the
     * module-scope log is its only way out. The rejection rides as the error.
     */
    IsolateUnhandledRejection: {},

    /**
     * Writing an unhandled-error envelope threw, so the failure it described went
     * unwritten.
     *
     * Usually because the error was hostile to being read: a throwing `stack`
     * getter, a revoked Proxy. The envelope writer is the capture path's last
     * step, so this row is what says a failure happened that the board could not
     * show. The error that broke the write rides as the error.
     */
    UnhandledErrorEnvelopeWriteFailed: {},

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

    /**
     * A message type arrived that no processor on this worker will handle.
     *
     * One identifier for a type absent from the decorator registry and for one
     * registered globally but left out of this worker's `processors` array,
     * because both end the same way: the batch cannot be processed and the
     * platform retries it forever until someone edits a declaration. `reason`
     * separates them, since the fix is a decorator in one case and a worker's
     * settings in the other.
     *
     * 500 because nothing about the message decides this. The producer sent a
     * type the consumer was deployed without, so the disagreement is between
     * two pieces of our own configuration. `messageType` is ours, declared at
     * the `@WorkerQueueProcessor` that should have claimed it, so it is carried
     * and is the whole diagnosis. The payload is not.
     */
    QueueProcessorNotFound: {
        statusCode: 500,
        data: typeOnly<{
            messageType: string;
            reason: 'NotRegisteredInMetadata' | 'NotRegisteredOnWorker';
        }>(),
    },

    /**
     * A queue processor implements neither `process` nor `processBatch`.
     *
     * Both are optional on the interface, so a processor with neither is
     * structurally valid and would ack nothing and throw nothing, silently
     * dropping the whole batch. Raised so the platform retries instead and the
     * misconfiguration is visible.
     *
     * 500 for the same reason as {@link QueueProcessorNotFound}: the processor
     * class is ours. `processorName` is the class name, which is what names the
     * file to open.
     */
    QueueProcessorMethodsMissing: {
        statusCode: 500,
        data: typeOnly<{ processorName: string }>(),
    },

    /**
     * A `@Provider` names a factory method its class does not have.
     *
     * The decorator records the method name and the container calls it back by
     * that name, so the two are only checked against each other at resolve
     * time. A rename that misses the decorator, or a decorator copied between
     * classes, leaves a name pointing at nothing.
     *
     * 500 for the same reason as {@link QueueProcessorMethodsMissing}: the
     * class is ours and no request can change which methods it declares. Both
     * names are carried because the pair is the diagnosis, one naming the file
     * to open and the other the method that is not in it.
     */
    InjectionProviderMethodMissing: {
        statusCode: 500,
        data: typeOnly<{ className: string; methodName: string }>(),
    },

    /**
     * A matched route names a handler its service does not have.
     *
     * Distinct from {@link RouteNotFound}, and the distinction is the whole
     * point: there a request arrived for a path nothing serves, which is the
     * caller's mistake and a 404. Here the router matched a route we
     * registered and then could not call what the route named, which is ours.
     *
     * Reachable because the handler is dispatched by name off the service
     * instance, so the registration and the method are only compared when a
     * request arrives. `serviceName` names the class and `handlerName` the
     * method that is missing from it.
     */
    RouteHandlerMissing: {
        statusCode: 500,
        data: typeOnly<{ serviceName: string; handlerName: string }>(),
    },

    /**
     * A queue could not be reached to submit the messages buffered for it.
     *
     * 500 for both: the binding name comes from our own source and the platform
     * is where we chose to run, so there is nothing a caller can send that
     * changes either. `reason` separates a binding the deployment never made
     * from a platform with no queue support at all, because one is fixed in
     * `wrangler.toml` and the other is not fixable there at all.
     *
     * Raised rather than reported. The producer batches messages and drains
     * them per queue, and the throw is what marks that queue failed so `drain`
     * surfaces it to the caller; swallowing it would report a successful drain
     * for messages that were never sent.
     */
    QueueBindingUnavailable: {
        statusCode: 500,
        data: typeOnly<{
            queueBinding: string;
            reason: 'BindingMissing' | 'PlatformUnsupported';
            platformType: string | null;
        }>(),
    },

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

    /**
     * A socket id named no open connection on this isolate.
     *
     * The throwable sibling of {@link WebSocketConnectionMissing}, which is
     * log-only because it fires where an event is being delivered and there is
     * nobody to answer. This one fires where a caller asked for the socket and
     * is waiting: 404 because the connection is genuinely absent, and a caller
     * that reconnects gets a working one.
     */
    WebSocketConnectionNotFound: { statusCode: 404, data: typeOnly<{ socketId: string }>() },

    /**
     * A websocket operation was reached on a platform that has no transport for it.
     *
     * 501 rather than 500: nothing broke, this build simply has no branch for
     * the platform it is running on, which is a gap in the code rather than a
     * fault at runtime. `platform` is Cloudflare's own closed set, so it groups.
     */
    WebSocketPlatformUnsupported: { statusCode: 501, data: typeOnly<{ platform: string }>() },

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
     * An entity reached the ORM with no table metadata on it or any ancestor.
     *
     * Almost always a missing decorator, and fatal wherever it lands. Raised by
     * `ormRequireTable`, which every repository method calls, so it fires on the
     * request path rather than while the schema is being described.
     */
    OrmMetadataNotFound: {
        statusCode: 500,
        data: typeOnly<{ entityName: string }>(),
    },

    /**
     * A truncate was refused because the entity is not marked truncatable.
     *
     * A guard rather than a fault: full-table wipes are opt-in per entity, so
     * reaching this means code asked to empty a table nobody said could be
     * emptied. The table is ours, so it is carried.
     */
    OrmTableNotTruncatable: {
        statusCode: 500,
        data: typeOnly<{ tableName: string }>(),
    },

    /**
     * A truncate was refused because its caller did not pass `confirm: true`.
     *
     * The flag exists so every full-table wipe spells out its intent at the
     * call site; the type demands it, and this is the same demand at runtime,
     * for a caller the type cannot see (JavaScript, or a cast past it). The
     * table is ours, so it is carried.
     */
    OrmTruncateNotConfirmed: {
        statusCode: 500,
        data: typeOnly<{ tableName: string }>(),
    },

    /*
     * The ORM query path below. Every one of these is a 500: the schema, the
     * entity metadata, and the query builder all come from our own source, so
     * a disagreement between them is our fault and there is nothing a caller
     * can send that would fix it. They read like unreachable invariants and
     * mostly are, but they sit on the request path with a caller waiting, so
     * each one is named rather than left as prose in a thrown Error.
     *
     * Table and column names are carried in `data` because they are ours: they
     * come from the schema and the entity decorators, never from the request.
     * Row ids, filter values, and generated SQL are not carried.
     */

    /**
     * A table name resolved against the Drizzle schema and came back empty.
     *
     * One identifier across every CRUD method that looks a table up, because
     * the fact is identical wherever it surfaces and `tableName` is the whole
     * diagnosis. Distinct from {@link DatabaseTableNotFound}, which is a
     * caller naming a table in a data-explorer request; this one is our own
     * metadata and our own schema disagreeing.
     */
    OrmTableNotFound: {
        statusCode: 500,
        data: typeOnly<{ tableName: string }>(),
    },

    /**
     * A property key did not resolve to a column on the Drizzle table.
     *
     * Collapsed across filtering, ordering, selecting, arithmetic updates, and
     * the time-series builders: each one refuses rather than silently dropping
     * the key, which would return confidently wrong rows. `operation` says
     * which surface refused, so one identifier still separates a bad `order by`
     * from a bad `select` on the board.
     */
    OrmColumnNotFound: {
        statusCode: 500,
        data: typeOnly<{
            tableName: string;
            columnName: string;
            operation: 'Filter' | 'Order' | 'Select' | 'Arithmetic' | 'TimeSeries' | 'MappedJoin';
        }>(),
    },

    /**
     * A schema entry resolved to a `relations()` object rather than a table.
     *
     * The schema map holds both, and handing a relations entry to `.insert()`
     * or `.update()` fails inside the driver instead of here. Separate from
     * {@link OrmTableNotFound}: the name is present, it just does not name
     * something queryable.
     */
    OrmSchemaEntryNotTable: {
        statusCode: 500,
        data: typeOnly<{ tableName: string }>(),
    },

    /**
     * Drizzle's relational query API has no entry for the table.
     *
     * The table exists in the schema but `db.query.<table>` is absent, which
     * means the schema was built without the relational config the find path
     * needs. A wiring fault rather than a missing table, so it does not reuse
     * {@link OrmTableNotFound}.
     */
    OrmTableQueryUnavailable: {
        statusCode: 500,
        data: typeOnly<{ tableName: string }>(),
    },

    /**
     * A relation could not be compiled into a query or hydrated back out.
     *
     * One identifier for the several ways a relation declaration comes up
     * short, because they share a cause: the decorators on the two entities do
     * not agree. `reason` separates them. `NotDeclared` is a property asked for
     * as a relation that no `@OrmRelation` declares; `TargetMetadataMissing` is
     * a relation whose target class carries no `@OrmTable`; `InverseMissing` is
     * a one-to-many whose named inverse is absent or is not a many-to-one on
     * the target.
     */
    OrmRelationInvalid: {
        statusCode: 500,
        data: typeOnly<{
            entityName: string;
            propertyKey: string;
            reason: 'NotDeclared' | 'TargetMetadataMissing' | 'InverseMissing';
        }>(),
    },

    /**
     * A mapped join's parent column reference could not be resolved.
     *
     * Covers a named parent column absent from the parent table and a join
     * reaching for a parent it was never given. One identifier because both
     * mean the correlation cannot be emitted, and the subquery would otherwise
     * be built against nothing.
     */
    OrmMappedJoinParentInvalid: {
        statusCode: 500,
        data: typeOnly<{
            entityName: string;
            columnName: string | null;
            reason: 'ColumnNotFound' | 'ParentMissing';
        }>(),
    },

    /**
     * A mapped join's `where` used a filter the subquery builder cannot emit.
     *
     * The composite and subquery filters (`and`, `or`, `not`, `exists`,
     * `notExists`) have no raw-SQL form here. `filterType` is our own closed
     * set, so it groups cleanly.
     */
    OrmMappedJoinFilterUnsupported: {
        statusCode: 500,
        data: typeOnly<{ filterType: string }>(),
    },

    /**
     * Hydration was handed an entity class with no `@OrmTable` metadata.
     *
     * The throwable sibling of {@link OrmMetadataNotFound}, which is log-only
     * because it fires where the registry is being read and the caller can
     * still proceed. This one fires mid-hydration with rows in hand and no way
     * to shape them, so the find that triggered it has to fail.
     */
    OrmMetadataMissing: {
        statusCode: 500,
        data: typeOnly<{ entityName: string }>(),
    },

    /**
     * A column transformer threw while converting a value.
     *
     * Raised in both directions and deliberately one identifier: the remedy is
     * the same broken transformer either way. `direction` says which, and it
     * matters for the blast radius rather than the diagnosis, since a failed
     * `FromDatabase` would otherwise hand back a still-encrypted value and a
     * failed `ToDatabase` would otherwise persist a plaintext one. The value
     * itself is never carried; the cause carries the transformer's own error.
     */
    OrmColumnTransformFailed: {
        statusCode: 500,
        data: typeOnly<{
            tableName: string;
            columnName: string;
            direction: 'FromDatabase' | 'ToDatabase';
        }>(),
    },

    /**
     * A conditional mutation was given conditions that address every row.
     *
     * 422 rather than 500, and the one exception to the note above: nothing is
     * inconsistent, the guard read the conditions and refused. An empty object,
     * or one whose every value is `undefined`, would compile to a `WHERE`-less
     * update or delete. `verb` names which call refused so the caller can find
     * it; clearing a table on purpose goes through `truncate({ confirm: true })`.
     */
    OrmConditionsUnscoped: {
        statusCode: 422,
        data: typeOnly<{ verb: 'update' | 'delete' | 'increment' | 'decrement' }>(),
    },

    /**
     * A database was used with no adapter and no adapter provider on it.
     *
     * `Unavailable` rather than `NotFound`: nothing was looked up, the
     * configuration simply never supplied one, so every query against this
     * database identifier fails the same way until it is wired.
     */
    OrmAdapterUnavailable: {
        statusCode: 500,
        data: typeOnly<{ databaseIdentifier: string }>(),
    },

    /**
     * An entity was used against a database whose schema does not include it.
     *
     * Caught here rather than as an opaque "no such table" from the driver.
     * Usually a mismatched `@InjectDatabase` / `@InjectRepository`, a module
     * routed to the wrong `databaseIdentifier`, or a shared helper carrying one
     * database's context into another's.
     */
    OrmEntityNotRegistered: {
        statusCode: 500,
        data: typeOnly<{
            entityName: string;
            databaseIdentifier: string;
        }>(),
    },

    /**
     * A write payload named something that is not one of the entity's columns.
     *
     * Drizzle maps `values` and `set` by walking the table's columns, so a
     * relation or a mistyped key is never written and the write still reports
     * success. Rejected instead. Separate from {@link OrmColumnNotFound},
     * which is a read path resolving a key it needs for SQL; this is a write
     * payload carrying a key that would be dropped.
     */
    OrmWriteColumnInvalid: {
        statusCode: 500,
        data: typeOnly<{
            tableName: string;
            propertyKey: string;
        }>(),
    },

    /**
     * An upsert had no primary key to use as its conflict target.
     *
     * One identifier for an entity that declares no primary key and for a row
     * that declares one but did not set it, because both leave the statement
     * with nothing to conflict on and would silently degrade into a plain
     * insert, duplicating rows or failing later on a constraint. `reason`
     * separates them; `insert()` is the call the caller wanted in the first
     * case.
     */
    OrmUpsertPrimaryKeyMissing: {
        statusCode: 500,
        data: typeOnly<{
            tableName: string;
            reason: 'NoPrimaryKeyDeclared' | 'NotSetOnRow';
        }>(),
    },

    /**
     * A time-series bucket was asked for on an interval the dialect has no
     * expression for.
     *
     * Reached only through the `default` arm of an otherwise exhaustive switch,
     * so it means a new `TimeInterval` was added without a bucket expression in
     * one of the dialect adapters. `interval` is our own enum, so it groups.
     */
    OrmTimeIntervalUnsupported: {
        statusCode: 500,
        data: typeOnly<{ interval: string }>(),
    },

    // Serialization

    /*
     * The serializer's failures below. Every one is a 500: the value being
     * serialized, its class, and the `@SerializableObject` decorators that
     * describe it are all our own, so a disagreement between them is our fault
     * and there is nothing a caller can send that would fix it.
     *
     * Class names and field names are carried in `data` because they come from
     * our own declarations rather than from a request. Field values are never
     * carried: a serializer sees whatever the object holds, which is exactly the
     * material that must not reach a log row.
     */

    /**
     * A value reached the serializer whose primitive type has no JSON form.
     *
     * A symbol, a function, or a bigint on a serializable field. `valueType` is
     * the `typeof` result, which is a closed set, so it groups.
     */
    SerializationTypeUnsupported: {
        statusCode: 500,
        data: typeOnly<{ valueType: string }>(),
    },

    /**
     * An object graph referred back to itself while being serialized.
     *
     * Only when the cycle policy is `error`; `omit` and `null` resolve it
     * silently and never reach here. No path is carried because a cycle is a
     * shape rather than a location, and the path would be built out of the
     * caller's own field values.
     */
    SerializationCycleDetected: { statusCode: 500 },

    /**
     * A value to serialize had no constructor, so no metadata could be looked
     * up for it.
     *
     * An `Object.create(null)` or a similar prototype-less object. Separate
     * from {@link SerializationMetadataMissing}: there the class is known and
     * undecorated, here there is no class to ask.
     */
    SerializationValueNotClassInstance: { statusCode: 500 },

    /**
     * A class reached the serializer with no `@SerializableObject` metadata.
     *
     * Almost always a missing decorator. Raised by both directions of the
     * serializer, since a class that cannot be written also cannot be read
     * back, and the remedy is the same decorator either way.
     */
    SerializationMetadataMissing: {
        statusCode: 500,
        data: typeOnly<{ className: string }>(),
    },

    /**
     * A required `@SerializableField` was absent from the instance and had no
     * default.
     *
     * Refused rather than written as a hole: an optional field or one with a
     * `defaultValue` is handled before this, so reaching here means the shape
     * on the wire would be missing something its own declaration promised.
     */
    SerializationFieldMissing: {
        statusCode: 500,
        data: typeOnly<{ className: string; fieldName: string }>(),
    },

    // Key-value storage

    /**
     * A key-value store was requested that this deployment's settings do not
     * declare.
     *
     * The factory used to write a log row and then throw a second, unnamed
     * error for the same fault, so one misconfigured store produced two
     * entries that nothing tied together. One identifier now, raised.
     *
     * `storageName` comes from a `KeyValueStorageBinding` in our own source,
     * never from a request, so it is safe to carry and is the whole diagnosis.
     * `reason` separates a store missing from the settings entirely from one
     * whose declared binding never arrived in the environment.
     */
    KeyValueStorageNotConfigured: {
        statusCode: 500,
        data: typeOnly<{
            storageName: string;
            reason: 'StoreNotDeclared' | 'BindingMissing';
        }>(),
    },

    /**
     * A key-value store's declared type cannot be served on the platform the
     * worker is running on, or is one this build has no implementation for.
     *
     * One identifier because both mean the same thing to whoever has to fix it:
     * the store's `storageType` and the runtime it landed on do not match up.
     * `storageType` and `platformType` are both our own enums, so they group.
     * `platformType` is null for a type no branch handles at all, where the
     * platform is not what refused.
     */
    KeyValueStorageTypeUnsupported: {
        statusCode: 500,
        data: typeOnly<{
            storageType: string;
            platformType: string | null;
        }>(),
    },

    // Pagination input declarations

    /*
     * The two below fire while `@PaginationInputFor` is being applied, which is
     * at import, before any request exists. 500 rather than 400 for that
     * reason: the decorator's arguments are written in our own source, so a
     * caller cannot send anything that would make the declaration valid, and
     * the process that hit one is not going to serve traffic either way.
     *
     * Class names, entity names, and column keys all come from our own
     * declarations, so all of them are carried.
     */

    /**
     * A `@PaginationInputFor` declaration did not match the entity it names.
     *
     * One identifier for every way the declaration and the entity's ORM
     * metadata disagree, because the remedy is always the same edit to the same
     * decorator. `reason` separates them: `EntityNotRegistered` is a target
     * class carrying no `@OrmTable`; `FilterColumnNotOnEntity` and
     * `OrderColumnNotOnEntity` are a listed key that is not a column, kept
     * apart because the two lists are separate arguments and the fix is in one
     * of them; `VirtualOrderColumnIsRealColumn` is a virtual key that shadows a
     * real column, which belongs in `orderColumns` instead.
     *
     * `columnName` is null for `EntityNotRegistered`, where no column was
     * reached before the entity itself was refused.
     */
    /*
     * A scalar could not read the value a client sent.
     *
     * A refusal, not a fault: the request named a Decimal or MonetaryDecimal field and supplied
     * something the scalar cannot parse, so 400 is the honest status. `scalarName` says which
     * scalar refused and `receivedType` says what arrived, which is enough for a caller to fix
     * their query without the server echoing a value that may be somebody's money.
     */
    /*
     * A class was registered into a settings slot without the decorator that slot requires.
     *
     * Raised while the manifest is being built, before any request exists, so nobody is waiting
     * on a response when it fires. It is still a fault rather than a refusal: the worker cannot
     * serve correctly with a half-registered class, and the operator needs to see which slot and
     * which class rather than reading it out of a message.
     */
    DecoratorMissingOnRegisteredClass: {
        statusCode: 500,
        data: typeOnly<{
            slot: string;
            decoratorName: string;
            classNames: string[];
        }>(),
    },

    GraphQlScalarInputInvalid: {
        statusCode: 400,
        data: typeOnly<{
            scalarName: 'Decimal' | 'MonetaryDecimal';
            receivedType: string;
        }>(),
    },

    /*
     * A scalar was handed a value it cannot serialize on the way out.
     *
     * The mirror of the refusal above, and a fault rather than a refusal: a resolver returned
     * something that is not the type its field declares, so the caller did nothing wrong and 500
     * is correct. Reaching this means a resolver and its schema disagree.
     */
    GraphQlScalarOutputInvalid: {
        statusCode: 500,
        data: typeOnly<{
            scalarName: 'Decimal' | 'MonetaryDecimal';
            receivedType: string;
        }>(),
    },

    PaginationInputDeclarationInvalid: {
        statusCode: 500,
        data: typeOnly<{
            inputName: string;
            entityName: string;
            columnName: string | null;
            reason:
                | 'EntityNotRegistered'
                | 'FilterColumnNotOnEntity'
                | 'OrderColumnNotOnEntity'
                | 'VirtualOrderColumnIsRealColumn';
        }>(),
    },

    /**
     * Two `@PaginationInputFor` classes generate the same GraphQL type names.
     *
     * Caught at the second declaration rather than at schema build, where
     * graphql reports `Schema must contain uniquely named types` and names
     * neither site. Both class names are carried, which is the whole point:
     * the fix is renaming one of them, and the row has to say which two.
     */
    PaginationInputNamePrefixClaimed: {
        statusCode: 500,
        data: typeOnly<{
            inputName: string;
            ownerName: string;
            baseName: string;
        }>(),
    },

    // Worker runtime

    /**
     * The worker is running on a platform it has no delegate for.
     *
     * Reached through the `default` arm of an otherwise exhaustive switch, so
     * it means a `PlatformType` was added without a delegate beside it.
     * `platformType` is our own enum, so it groups.
     */
    WorkerPlatformUnsupported: {
        statusCode: 500,
        data: typeOnly<{ platformType: string }>(),
    },

    /**
     * A GraphQL request arrived at a worker whose settings declare no GraphQL.
     *
     * One identifier for settings with no `graphql` block and for a block that
     * names no provider type, because both leave the dispatcher with nothing to
     * build and the remedy is the same file. `reason` separates them.
     */
    WorkerGraphQlNotConfigured: {
        statusCode: 500,
        data: typeOnly<{ reason: 'SettingsMissing' | 'ProviderTypeMissing' }>(),
    },

    /**
     * Deferred actions were run against a global or worker container.
     *
     * They belong to one request and are disposed with it, so running them on a
     * long-lived scope would drain another request's queue and dispose a
     * container the worker still needs. `containerScope` names which one, and
     * it is our own closed set.
     */
    WorkerDeferredActionsScopeInvalid: {
        statusCode: 500,
        data: typeOnly<{ containerScope: string }>(),
    },

    // Durable Object migrations

    /**
     * A Durable Object's SQLite migration did not apply.
     *
     * The runner fails fast and rethrows, so the request that triggered it
     * fails and the next access retries from the same migration. That makes a
     * stuck object look like an intermittently failing endpoint rather than a
     * migration problem, which is why the migration itself needs to be on the
     * board by name.
     *
     * Raised rather than only reported: the runner logged this and then threw a
     * second, unnamed error carrying the same fact, so one failed migration
     * wrote two entries and only one of them was greppable. The throw carries
     * the identifier now, and the driver's own error rides along as the cause.
     */
    OrmDurableMigrationFailed: {
        statusCode: 500,
        data: typeOnly<{ migrationTag: string }>(),
    },

    /**
     * A migration the journal lists could not be read out of the source.
     *
     * The journal and the generated migration map are written together, so one
     * naming an entry the other cannot supply means the build that produced
     * them is incomplete. `reason` separates an index with no SQL at all from
     * SQL that would not split into statements. Nothing is applied either way:
     * the runner reads every entry before it opens a transaction.
     */
    OrmDurableMigrationSourceUnreadable: {
        statusCode: 500,
        data: typeOnly<{
            migrationTag: string;
            reason: 'SqlMissing' | 'SqlUnparsable';
        }>(),
    },

    /**
     * A Durable Object's applied ledger names migrations the source journal no
     * longer lists, outside Development.
     *
     * In Development the runner wipes and reapplies, which is what makes
     * iterating on one unlocked migration bearable. Anywhere else locked
     * migrations are append-only, so drift is an integrity fault and the boot
     * has to stop rather than guess. The drifted tags are our own journal
     * labels, so they are carried.
     */
    OrmDurableMigrationJournalDrifted: {
        statusCode: 500,
        data: typeOnly<{ driftedTags: readonly string[] }>(),
    },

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

    /**
     * An RPC client was asked for a service the worker does not declare.
     *
     * 500 because the name comes from our own code rather than a request: a
     * service is named at the injection site, so a missing one is a worker
     * declaration that never listed it.
     */
    RpcClientServiceNotDeclared: {
        statusCode: 500,
        data: typeOnly<{ missing: 'Service' | 'EnvironmentSettings' | 'Host' }>(),
    },

    /**
     * The encryption keys this worker needs were absent or unusable.
     *
     * 500 for all three: `ENCRYPTION_KEYS` is deployment configuration, so a
     * caller cannot send anything that fixes an unset, unparsable, or empty
     * one. Raised from a constructor, so the container fails to build the
     * service and every request needing it fails identically.
     *
     * One identifier because all three mean the same thing to whoever fixes
     * it, that the variable is not right, and `reason` separates them for the
     * board. Nothing derived from the value is carried: the parse error rides
     * along as the cause, and no key, key fragment, or length reaches `data`.
     */
    EncryptionKeysUnavailable: {
        statusCode: 500,
        data: typeOnly<{ reason: 'NotConfigured' | 'Unparsable' | 'Empty' }>(),
    },

    /**
     * An object store bucket could not be reached.
     *
     * 500 for all three: the bucket is named by our own code, the binding is
     * deployment configuration, and the platform is where we chose to run. None
     * of them is something a caller can send differently. `missing` separates a
     * bucket the worker never declared from one it declared and never bound,
     * because the fix is in a different file.
     */
    ObjectStoreBucketUnavailable: {
        statusCode: 500,
        data: typeOnly<{ missing: 'BucketDeclaration' | 'RuntimeBinding' | 'PlatformSupport' }>(),
    },

    /**
     * A filter named an operator, or gave it a value, that it cannot use.
     *
     * 400 because both come off the caller's query: `In` and `NotIn` need an
     * array, and an operator outside the set is one they invented. `operator`
     * is ours and bounded; the value they sent is not carried.
     */
    OrmFilterOperatorInvalid: {
        statusCode: 400,
        data: typeOnly<{ reason: 'ValueNotArray' | 'OperatorUnknown' }>(),
    },
    // Runtime bindings

    /**
     * A durable object or container namespace named in our own source is not a
     * live binding in this deployment's environment.
     *
     * 500 rather than 400: the namespace string is written at the provider's
     * `create` call, never sent by a caller, so nothing a caller does changes
     * the outcome. Distinct from {@link DurableObjectNamespaceUnavailable},
     * which is a caller naming a namespace in a request and is deliberately
     * vague so the identifier space cannot be walked; this one is ours and
     * carries the name, because the name is what identifies the missing entry
     * in `wrangler.toml`.
     *
     * `bindingKind` separates the two providers, which read the same
     * environment and fail the same way but are fixed in different blocks.
     */
    RuntimeBindingUnavailable: {
        statusCode: 500,
        data: typeOnly<{
            namespace: string;
            bindingKind: 'DurableObject' | 'Container' | 'ForwardingWorker';
        }>(),
    },

    // Execution context

    /**
     * `waitUntil()` was called a second time on one execution context.
     *
     * The context holds a single promise slot and hands it back to the caller
     * when there is no platform context to register it with, so a second call
     * would drop the first promise's work on the floor without any sign. 500
     * because the two calls are both in our own source.
     */
    ExecutionContextWaitUntilRepeated: { statusCode: 500 },

    /**
     * An `ExecutionContext` member with no meaning off Cloudflare was called.
     *
     * `DetachedExecutionContext` is the Node stand-in for the context workerd
     * injects, and `passThroughOnException` and `abort` both act on an
     * invocation that does not exist there. 501 rather than 500: nothing broke,
     * this runtime simply has no implementation to offer. `operation` names
     * which member, and it is our own closed set.
     */
    ExecutionContextOperationUnsupported: {
        statusCode: 501,
        data: typeOnly<{ operation: 'passThroughOnException' | 'abort' }>(),
    },

    // GraphQL wiring

    /**
     * The GraphQL server could not be built or dispatched to.
     *
     * One identifier for the ways the GraphQL layer is mis-declared rather than
     * mis-called, because each one means the same thing to whoever fixes it:
     * the wiring in our own source is incomplete. `reason` separates them.
     * `NoResolvers` is a configuration whose resolver list is empty, so the
     * server has nothing to serve; `MiddlewareReturnedResponse` is handler
     * middleware returning a `Response` on a path that can only carry a throw;
     * `ResolverMetadataMissing` is an operation reaching the middleware with no
     * entry in the metadata storage, which means the resolver was never
     * collected.
     *
     * 500 for all three: the schema, the middleware, and the resolver registry
     * are ours, so a caller cannot send a query that makes any of them right.
     * The field name is carried for the metadata case because it is the name we
     * declared, and it is the whole diagnosis.
     */
    GraphQlWiringInvalid: {
        statusCode: 500,
        data: typeOnly<{
            reason: 'NoResolvers' | 'MiddlewareReturnedResponse' | 'ResolverMetadataMissing';
            fieldName: string | null;
        }>(),
    },

    /**
     * A GraphQL middleware chain called `next()` more than once.
     *
     * The chain advances by index and refuses to go backwards, because running
     * a downstream middleware twice would run the resolver twice and let the
     * second result silently replace the first. 500: the middleware is ours.
     */
    GraphQlMiddlewareNextRepeated: { statusCode: 500 },

    /**
     * A GraphQL type declaration named something the registry cannot supply.
     *
     * One identifier for a class listed in `implements` that carries no
     * `@GraphQlInterfaceType` and for a `@GraphQlResolver` with no object type
     * to resolve, because both are the same missing decorator seen from two
     * sides. `reason` separates them and `className` is ours, declared in our
     * own source, so it names the file to open.
     *
     * 500 and not 400: these fire while the schema is being built, before any
     * request exists.
     */
    GraphQlTypeDeclarationInvalid: {
        statusCode: 500,
        data: typeOnly<{
            className: string;
            reason: 'InterfaceMetadataMissing' | 'ResolverObjectTypeMissing';
        }>(),
    },

    // Request context

    /**
     * A required request context key held no value.
     *
     * `require` is used where a middleware upstream is supposed to have set the
     * key, so an absent one means the middleware did not run rather than that
     * the caller sent something wrong. 500 for that reason. `keyIdentifier` is
     * declared at module scope in our own source, so it is carried.
     */
    RequestContextKeyMissing: {
        statusCode: 500,
        data: typeOnly<{ keyIdentifier: string }>(),
    },

    /**
     * Two typed keys were created with the same name.
     *
     * Both the request context bag and the web socket connection bag are keyed
     * by name, so a duplicate would let two unrelated features overwrite each
     * other's values with no sign. Caught at creation, which is import time.
     * `keyKind` separates the two registries; `name` is written at a module
     * scope `create` in our own source.
     */
    TypedKeyNameClaimed: {
        statusCode: 500,
        data: typeOnly<{
            name: string;
            keyKind: 'RequestContext' | 'WebSocketConnection';
        }>(),
    },

    // Web socket wiring

    /**
     * A socket could not be resolved to something to deliver on.
     *
     * One identifier for a request that produced no `WebSocketConnection`, for
     * a socket id with no open socket on the durable object, and for a socket
     * whose attachment came back empty, because all three end the same way:
     * there is nothing to send to and the send has to fail rather than succeed
     * silently. `reason` separates them.
     *
     * 500 rather than 404. Unlike {@link WebSocketConnectionNotFound}, which
     * answers a caller asking after a socket, these fire on the delivery path
     * where the socket id came from our own bridge and the connection was
     * supposed to have been built already.
     */
    WebSocketTargetUnresolved: {
        statusCode: 500,
        data: typeOnly<{
            reason: 'ConnectionNotBuilt' | 'SocketNotOpen' | 'AttachmentMissing';
        }>(),
    },

    /**
     * A web socket RPC request carried a body that is not a string.
     *
     * The durable object bridge parses the body as an RPC call before
     * forwarding it, so a non-string body cannot be forwarded at all. 500: the
     * driver builds this body itself from an `RpcClient` call, so a caller
     * never supplies it.
     */
    WebSocketRpcBodyInvalid: { statusCode: 500 },

    // Access control

    /**
     * A handler carries session access decorators and no provider is
     * registered to answer them.
     *
     * Raised rather than defaulted open: the decorator is the whole point of
     * the handler being protected, so serving it with nothing to check against
     * would leave the route unenforced while looking configured. 500 because
     * the provider is registered in worker or module settings, which no request
     * touches. `handlerName` is our own class name.
     */
    SessionAccessProviderMissing: {
        statusCode: 500,
        data: typeOnly<{ handlerName: string | null }>(),
    },

    /**
     * Session access options were declared twice for the same target.
     *
     * The registry is keyed by constructor identity, so a second declaration is
     * two decorators on one class or one method rather than a name collision
     * between modules. Refused instead of merged: silently taking the last one
     * is how a `skipAuthorization` ends up shadowing a role requirement.
     * `scope` says whether the class or a method was decorated twice.
     */
    SessionAccessOptionsClaimed: {
        statusCode: 500,
        data: typeOnly<{
            targetName: string;
            methodName: string | null;
            scope: 'Class' | 'Method';
        }>(),
    },

    // Dependency injection

    /**
     * A container was built on a parent that cannot hold it.
     *
     * Only the worker container has request and container scopes beneath it, so
     * a child asked for on a global or request container would give the wrong
     * lifetime to everything resolved from it. Both scopes are our own closed
     * sets, so both are carried.
     */
    InjectionContainerScopeInvalid: {
        statusCode: 500,
        data: typeOnly<{
            parentScope: string;
            requestedScope: string;
        }>(),
    },

    /**
     * A worker-scoped class was resolved with no worker container in reach.
     *
     * The factory walks up for the worker container and refuses rather than
     * falling back to the global one, which would give a per-worker singleton a
     * process lifetime and leak one worker's state into the next.
     */
    InjectionWorkerContainerMissing: {
        statusCode: 500,
        data: typeOnly<{ className: string }>(),
    },

    /**
     * An injection token was not a kind this decorator can name.
     *
     * A `DelayedConstructor` has no stable name to build a lazy token from, and
     * an RPC service token that is neither a string, a symbol, nor a class has
     * no service name to create a client for. One identifier because both are
     * the same fault at the same moment: the token written at the injection
     * site is not one the decorator can turn into a name. `usage` separates
     * them and `tokenType` is the `typeof` result, which is a closed set.
     */
    InjectionTokenUnsupported: {
        statusCode: 500,
        data: typeOnly<{
            usage: 'LazyToken' | 'RpcClientService';
            tokenType: string;
        }>(),
    },

    /**
     * A class declared membership in two different modules.
     *
     * Membership drives token-less database resolution, so a class in two
     * modules would resolve to whichever decorator ran last and quietly point
     * its repositories at the wrong database. Both module identifiers are ours.
     */
    ModuleMembershipConflict: {
        statusCode: 500,
        data: typeOnly<{
            className: string;
            declaredModule: string;
            existingModule: string;
        }>(),
    },

    // Routing declarations

    /**
     * A route was created after `bindRoutes()` had already run.
     *
     * The router hands its table to the platform at bind, so anything created
     * afterwards is registered on nothing and answers no request while looking
     * registered.
     */
    RouterBindingClosed: { statusCode: 500 },

    /**
     * A handler carries HTTP parameter decorators and no `@HttpRoute`.
     *
     * The parameter decorators leave a placeholder route with no handler on it,
     * which would register as a broken empty `GET`. Refused at boot instead, so
     * the missing decorator is found before the worker serves. Both names are
     * ours.
     */
    RouteDeclarationIncomplete: {
        statusCode: 500,
        data: typeOnly<{
            serviceName: string;
            handlerName: string;
        }>(),
    },

    /**
     * A cron expression on a `@ScheduledExecutable` did not parse.
     *
     * Refused at import rather than at the first trigger, which is where an
     * unparseable expression would otherwise surface as a schedule that simply
     * never fires. The expression and the class are both written in our own
     * source, so both are carried.
     */
    ScheduledCronInvalid: {
        statusCode: 500,
        data: typeOnly<{
            cron: string;
            executableName: string;
        }>(),
    },

    // Queue consumer construction

    /**
     * A queue processor was constructed from a message with no container.
     *
     * The two-argument constructor exists for calling a processor directly, and
     * the container is what everything inside it resolves from, so building one
     * without it produces a processor that fails on its first injection instead
     * of here.
     */
    QueueProcessorContainerMissing: { statusCode: 500 },

    // ORM declarations and lifecycle

    /**
     * A pagination input tried to widen the columns its declaration allows.
     *
     * `allowFilterColumns` and `allowOrderColumns` narrow what
     * `@PaginationInputFor` declared; a key outside that set would let a
     * request reach a column the declaration deliberately withheld. `kind` says
     * which list refused and `columns` are our own declared keys.
     */
    PaginationInputColumnsWidened: {
        statusCode: 500,
        data: typeOnly<{
            kind: 'Filter' | 'Order';
            columns: readonly string[];
        }>(),
    },

    /**
     * A database was asked for with nothing saying which one.
     *
     * No token and no requesting class, and deliberately no worker-level
     * default to fall back on: a fallback is what silently re-points a query
     * the day a second database is added. Name it at the injection with
     * `@InjectDatabase` or `@InjectRepository`.
     */
    OrmDatabaseUnspecified: { statusCode: 500 },

    /**
     * A database injection token could not be turned into an identifier.
     *
     * The factory resolves the token from the container and falls back to
     * treating a string or symbol as the identifier itself, so reaching here
     * means the token is a class or a delayed constructor that the container
     * also declined. The resolve error rides along as the cause.
     */
    OrmDatabaseTokenUnresolved: {
        statusCode: 500,
        data: typeOnly<{ token: string }>(),
    },

    /**
     * Database credentials for a named database were not found anywhere.
     *
     * One identifier for a `DATABASES` environment variable that would not
     * parse and for a database that neither the environment nor the settings
     * name, because both leave the connection with nothing to open and both are
     * fixed in deployment configuration. `reason` separates them. The parse
     * error rides along as the cause; no credential value is carried.
     */
    OrmCredentialsUnavailable: {
        statusCode: 500,
        data: typeOnly<{
            databaseIdentifier: string | null;
            reason: 'EnvironmentUnparsable' | 'NotConfigured';
        }>(),
    },

    /**
     * A write batch was used after it had already been committed.
     *
     * The batch drains its operations at commit, so a queue or a second commit
     * afterwards would either be dropped or replay the same writes. `verb`
     * names which call refused.
     */
    OrmDeferredWriteBatchClosed: {
        statusCode: 500,
        data: typeOnly<{ verb: 'Queue' | 'Commit' }>(),
    },

    /**
     * An entity could not be reduced to the primary key a scoped write needs.
     *
     * One identifier for an entity whose declared key columns are not all set
     * and for one whose table declares no primary key at all, because both end
     * with a write that has nothing to scope by: a partial key would affect
     * sibling rows, and no key at all would affect every row. `reason`
     * separates them and `missingColumns` is empty for the second.
     */
    OrmEntityKeyIncomplete: {
        statusCode: 500,
        data: typeOnly<{
            entityName: string;
            missingColumns: readonly string[];
            reason: 'ColumnsNotSet' | 'NoPrimaryKeyDeclared';
        }>(),
    },

    /**
     * A transaction was rolled back on purpose.
     *
     * `rollback()` is declared `never` and unwinds by throwing, which is how
     * the driver learns to roll back and how the registered `onFailure`
     * callbacks get to run. It carries an identifier so the row reads as a
     * deliberate rollback rather than an unnamed fault, since a caller catching
     * this is the intended path.
     */
    OrmTransactionRolledBack: { statusCode: 500 },

    /**
     * A durable object migration is not in the locked list, outside
     * Development.
     *
     * The primary gate is the pre-flight check in `base deploy`; this is the
     * net for a deploy that bypassed it. Run `base orm migration lock` and
     * redeploy. The tags are our own journal labels.
     */
    OrmDurableMigrationUnlocked: {
        statusCode: 500,
        data: typeOnly<{ unlockedTags: readonly string[] }>(),
    },

    /**
     * An adapter binding did not resolve to the database client it names.
     *
     * The D1 binding is read from the environment by the name in our own
     * settings, so a value that is not a `D1Database` means the binding is
     * absent or points somewhere else. Distinct from
     * {@link OrmAdapterUnavailable}, which is a database with no adapter
     * configured at all; here the adapter exists and its client does not.
     */
    OrmAdapterBindingInvalid: {
        statusCode: 500,
        data: typeOnly<{
            databaseIdentifier: string;
            driver: string;
        }>(),
    },

    /**
     * An interactive transaction was requested on a driver that has none.
     *
     * D1 offers no explicit transactions. Use `writeBatch(...)` for atomic
     * batched writes, or check `supportsInteractiveTransactions` first. 501
     * rather than 500: nothing broke, the driver has no such operation.
     */
    OrmTransactionUnsupported: {
        statusCode: 501,
        data: typeOnly<{ driver: string }>(),
    },

    /**
     * A tracking entity's `toJSON` found a cycle in strict mode.
     *
     * Non-strict resolves it by skipping the repeat, which is the default; only
     * a caller that asked for strict reaches this. Separate from
     * {@link SerializationCycleDetected}, which is the `@SerializableObject`
     * serializer rather than the ORM's own entity tracking.
     */
    OrmEntityCycleDetected: { statusCode: 500 },

    // Node runtime

    /**
     * A Node worker runner was started twice.
     *
     * The second start would bind a second HTTP server to the same port and
     * leave the first one's handlers registered, so it refuses instead.
     */
    NodeWorkerAlreadyStarted: { statusCode: 500 },

    /**
     * A `WebSocket` member the Node wrapper does not implement was reached.
     *
     * The wrapper adapts a `ws` socket to the Cloudflare `WebSocket` shape, and
     * `binaryType` is fixed at `arraybuffer` while `removeEventListener` has no
     * counterpart on the underlying emitter. 501 rather than 500 for the same
     * reason as {@link ExecutionContextOperationUnsupported}: nothing broke,
     * this runtime has no branch. `operation` is our own closed set.
     */
    NodeWebSocketOperationUnsupported: {
        statusCode: 501,
        data: typeOnly<{ operation: 'setBinaryType' | 'removeEventListener' }>(),
    },

    // Serialization

    /**
     * A class reached the deserializer with no `@SerializableObject` metadata,
     * in strict mode.
     *
     * The mirror of {@link SerializationMetadataMissing} on the read path, and
     * separate because the outcome differs by mode rather than being
     * unconditional: without strict the deserializer returns undefined and the
     * caller carries on, so only a caller that asked to be told reaches this.
     */
    DeserializationMetadataMissing: {
        statusCode: 500,
        data: typeOnly<{ className: string }>(),
    },
    /**
     * A per-environment named configuration had no value for the running
     * environment and no `@default`.
     *
     * `NamedConfiguration` resolves by environment and falls back to
     * `@default`, so an empty result means neither was declared. Raised from a
     * provider, so the container fails to build rather than handing out an
     * empty base url that would surface much later as a broken link. Both the
     * configuration's name and the environment are ours, so both are carried.
     */
    NamedConfigurationValueMissing: {
        statusCode: 500,
        data: typeOnly<{
            configurationName: string;
            environmentType: string;
        }>(),
    },

    /**
     * A declared environment variable had no value in this environment.
     *
     * The key is declared, so this is not a developer forgetting to list it; it
     * is a deploy that did not carry the secret. Raised from wherever the value
     * is read, which is usually a provider, so the container fails to build
     * rather than handing out an empty credential that fails later against a
     * third party. Distinct from {@link EnvironmentVariableUndeclared}, which is
     * the code being wrong rather than the deploy.
     */
    EnvironmentVariableMissing: {
        statusCode: 500,
        data: typeOnly<{ environmentKeyIdentifier: string }>(),
    },

    /**
     * A worker read an environment variable it never declared.
     *
     * A configuration bug rather than a missing value: the deploy filter strips
     * anything undeclared, so this would otherwise survive until production,
     * where the variable is absent and the failure looks like the deploy's
     * fault. Caught at the read instead, in every environment.
     */
    EnvironmentVariableUndeclared: {
        statusCode: 500,
        data: typeOnly<{
            environmentKeyIdentifier: string;
            workerIdentifier: string;
            /*
             * What the worker does declare. Carried because the gap is the
             * diagnosis: the fix is either adding this key or removing the read,
             * and seeing the declared set is what tells a reader which.
             */
            declaredEnvironmentKeyIdentifiers: readonly string[];
        }>(),
    },

    /**
     * A service asked for the settings of a module its worker does not register.
     *
     * Resolved through the container, so it fires while something is being built
     * to serve a request. The module is data because one worker missing one
     * registration should read as one issue rather than as the service that
     * happened to ask first.
     */
    ModuleSettingsNotFound: {
        statusCode: 500,
        data: typeOnly<{ moduleIdentifier: string }>(),
    },

    /**
     * A worker was asked for "its own" database and owns none, or owns several.
     *
     * Both directions are one identifier because the caller's position is the
     * same either way: it did not name a database and the worker cannot pick
     * one. `ownedDatabaseIdentifiers` carries what it does own, which is the
     * whole diagnosis and separates the two cases on the row.
     */
    OrmOwnedDatabaseAmbiguous: {
        statusCode: 500,
        data: typeOnly<{ workerIdentifier: string; ownedDatabaseIdentifiers: readonly string[] }>(),
    },

    /**
     * A class with a token-less ORM injection names no database this worker has,
     * because the module it belongs to is not registered here.
     *
     * Either it declares no module membership at all, so nothing says which
     * database it means, or it names a module this worker never registered. A
     * module that is registered but declares no database raises
     * {@link OrmModuleDatabaseUndeclared} instead: that distinction is the whole
     * point, since the two have opposite remedies and this one used to claim both.
     */
    OrmClassDatabaseUnresolved: {
        statusCode: 500,
        data: typeOnly<{ className: string; moduleIdentifier: string | null }>(),
    },

    /**
     * A module is registered in this worker but declares no database, and one of
     * its classes asked for a token-less ORM injection.
     *
     * The registration is missing `.inDatabase(...)`, so the module is present
     * and simply has nowhere to resolve entities to. Distinct from
     * {@link OrmClassDatabaseUnresolved}, which means the module is not here at
     * all: the remedy for this one is on the registration line, and for that one
     * it is to add the module.
     *
     * Split out because a single identifier for both used to assert the module
     * was unregistered when it was registered without a database, and a live
     * energy outage was read in the wrong direction because of it.
     */
    OrmModuleDatabaseUndeclared: {
        statusCode: 500,
        data: typeOnly<{ className: string; moduleIdentifier: string }>(),
    },

    /**
     * A database identifier has no ORM settings on this worker.
     *
     * The worker configures some set of databases and this is not one of them,
     * which is a registration that never happened rather than a value that went
     * missing. Raised from the factory, so the repository never resolves.
     */
    OrmDatabaseSettingsNotFound: {
        statusCode: 500,
        data: typeOnly<{ databaseIdentifier: string; configuredDatabaseIdentifiers: readonly string[] }>(),
    },

    /**
     * The `DATABASES` environment variable does not resolve to a url.
     *
     * One identifier with a `reason` rather than five, because the caller's
     * position is identical in every case: it asked for a database and this
     * environment cannot produce a connection string. The reason is what
     * separates a typo from a cycle from an entry declaring neither half, and
     * carrying it as data keeps one broken deploy as one issue on the board.
     *
     * Reached from `OrmCredentialHelper` while a database connects, so it fires
     * in a deployed worker rather than while anything is being described.
     */
    /**
     * The worker's declaration contradicts itself, so the manifest cannot build.
     *
     * One identifier with a `reason` rather than thirteen: every case is the
     * same position for whoever hits it, which is that this worker was described
     * wrong and answers nothing until it is fixed. The reason is what separates
     * a missing decorator from a duplicate module from a database no module
     * names, and `subject` is the class or module at fault.
     *
     * It reads like build-time and is not. `Configuration` builds the manifest
     * lazily and `BaseWorkerRuntime.initialize` runs inside `handleRequest`, so
     * a bad declaration surfaces on the first request a deployed worker takes,
     * in Cloudflare's logs, identically on every request after.
     */
    WorkerDeclarationInvalid: {
        statusCode: 500,
        data: typeOnly<{
            reason:
                | 'SessionContextProviderDuplicate'
                | 'SessionContextProviderMissing'
                | 'ClassDatabaseContradictory'
                | 'ClassModuleNotRegistered'
                | 'ClassModuleDatabaseMissing'
                | 'ClassModuleMembershipMissing'
                | 'ServiceUndecorated'
                | 'ModuleNameDuplicate'
                | 'ModuleDependencyMissing'
                | 'ModuleDatabaseMissing'
                | 'InheritSchemaSourceMissing'
                | 'InheritSchemaCycle'
                | 'FieldResolverClassUndecorated'
                | 'GraphQlTypeMetadataMissing';
            subject: string;
        }>(),
    },

    DatabaseEnvironmentUrlUnresolved: {
        statusCode: 500,
        data: typeOnly<{
            reason:
                | 'AliasCycle'
                | 'EntryNotFound'
                | 'AliasTargetNotFound'
                | 'UrlAndAliasBothDeclared'
                | 'NeitherUrlNorAlias'
                | 'DuplicateEntry';
            databaseIdentifier: string;
            environmentType: string;
            configuredDatabaseIdentifiers: readonly string[];
        }>(),
    },
} as const satisfies BaseErrorDeclarationsType;
