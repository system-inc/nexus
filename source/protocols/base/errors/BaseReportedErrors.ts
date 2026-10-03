// Dependencies - Nexus
import type { BaseErrorDeclarationsType } from '@nexus/source/protocols/base/errors/BaseErrorDeclaration';
import { typeOnly } from '@nexus/source/types/ObjectTypes';

/**
 * The framework's reports: failures written to the system log while nobody is
 * waiting on an answer.
 *
 * Most carry no `statusCode`, so only `Base.log` can write them. The second of the
 * three files `BaseErrors` composes.
 */
export const BaseReportedErrors = {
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
} as const satisfies BaseErrorDeclarationsType;
