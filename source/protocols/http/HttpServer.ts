/*
 * Serving HTTP from this process: a test's fake of a service, or a small local server, started and closed by its caller,
 * whose handler is handed each request whole and answers a value. Node's own server hands a handler two streams, the
 * request to read and the response to write, so every test server wrote its own body loop and its own writeHead, and
 * closing one left a keep-alive connection holding the process open. Here the request's body is read before the
 * handler is called, the handler answers a status, headers and a body, and close closes every connection, so nothing
 * is left listening once it answers. A server's failures to listen are Socket's (SocketFailure.ts), since listening is
 * a socket's.
 *
 * Serving is a capability. `HttpServer` is a door: each serve asks currentHttpServer(), the server runWithHttpServer
 * handed the work, or the entered environment's (see environment/Environment.ts), NativeHttpServer
 * (NativeHttpServer.ts) in Node's, over node:http and node:https, outside every run, so code
 * that serves runs against a server of a test's making without one call site changing.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
// The native default, which stays until every entry enters an environment (#4pqzaac).
import { NativeHttpServer } from '@nexus/source/protocols/http/NativeHttpServer';
import type { SocketConnectionInterface } from '@nexus/source/protocols/socket/SocketConnection';
import type { SocketResultType } from '@nexus/source/protocols/socket/SocketFailure';

// A request as the handler is handed it, its body already read whole.
export interface HttpServerRequestInterface {
    readonly method: string;
    // The request's target as sent, its query included: "/tx/abc/hex?x=1".
    readonly target: string;
    // The target's path and its query, read apart; a target that is no path, as `*`, is its own path.
    readonly path: string;
    readonly query: URLSearchParams;
    readonly headers: Headers;
    readonly body: Uint8Array<ArrayBuffer>;
    // The body as UTF-8, a bad sequence replaced.
    readonly text: string;
}

// What a handler answers: a status, its headers, a header sent more than once as a list, and a body.
export interface HttpServerAnswerInterface {
    readonly status: number;
    readonly headers?: Readonly<Record<string, string | readonly string[]>>;
    // Sent as it is, or as UTF-8; absent is no body.
    readonly body?: string | Uint8Array | ReadableStream<Uint8Array>;
}

/*
 * Answers each request. What it throws answers 500 and is written where the server's writeFailure says, a bug with its
 * stack, since a server has no caller to throw to.
 */
export type HttpServerHandlerType = (
    request: HttpServerRequestInterface,
) => HttpServerAnswerInterface | Promise<HttpServerAnswerInterface>;

/*
 * Takes a request asking to change protocol, as a WebSocket's opening handshake does, with the connection it came on,
 * any bytes the client sent after its head already held for the connection's first read. The handler writes its own
 * answer on the connection and owns it from then on, closing it when done; the server's close closes it too. What it
 * throws closes the connection and is written where the server's writeFailure says.
 */
export type HttpServerUpgradeHandlerType = (
    request: HttpServerRequestInterface,
    connection: SocketConnectionInterface,
) => void | Promise<void>;

export interface HttpServerOptionsInterface {
    // Maximum idle lifetime of a keep-alive connection after an answer.
    readonly keepAliveTimeoutInMilliseconds?: number;
    /*
     * Where the server writes what it has no caller to tell: a handler's throw, and a failure of the server's own once
     * listening. The console's error stream unless given.
     */
    readonly writeFailure?: (text: string) => void;
    // The longest request body to read, in bytes; a longer one answers 413 without reaching the handler. 16 MiB unless
    // given.
    readonly maximumRequestBytes?: number;
    // Serves HTTPS with this certificate and private key, as PEM text, rather than HTTP.
    readonly tls?: { readonly certificate: string; readonly key: string };
    // Takes each request with an Upgrade header, as WebSocket.upgradeHandler's does, rather than the handler. Absent,
    // the handler answers an upgrade request as any other, without upgrading.
    readonly upgrade?: HttpServerUpgradeHandlerType;
}

// A server listening, closed by whoever started it.
export interface HttpServerListeningInterface {
    // The port it listens on, the one it took when asked for port 0.
    readonly port: number;
    // Where a client asks it: "http://127.0.0.1:53124", https when served over TLS.
    readonly origin: string;
    /*
     * Stops taking connections, closes every connection still open, keep-alive ones and those mid-request included, and
     * answers once the server has closed. Closing again answers the same.
     */
    readonly close: () => Promise<void>;
}

export type HttpServerServeResultType = SocketResultType<{ readonly server: HttpServerListeningInterface }>;

export interface HttpServerInterface {
    /*
     * Serves the port on the host given, its address, as '127.0.0.1' for this machine alone or '0.0.0.0' for every
     * network it is on, which is never assumed; port 0 takes a free port, which the server says.
     */
    readonly serveOnPort: (
        address: { readonly host: string; readonly port: number },
        handler: HttpServerHandlerType,
        options?: HttpServerOptionsInterface,
    ) => Promise<HttpServerServeResultType>;
    /**
     * Serves a free port on this machine's loopback, 127.0.0.1, that nothing off the machine can reach: what a test
     * starts to stand in for a service.
     *
     * @example
     * const served = requireSuccessOutcome(await HttpServer.serveOnLoopback(function(request) {
     *     return { status: 200, body: `asked for ${request.path}` };
     * }));
     * testContext.afterTest(served.server.close);
     */
    readonly serveOnLoopback: (
        handler: HttpServerHandlerType,
        options?: HttpServerOptionsInterface,
    ) => Promise<HttpServerServeResultType>;
}

const httpServers = defineCapability<HttpServerInterface>(
    'HttpServer',
    function(environment) {
        return environment.httpServer;
    },
    // The native default stays until every entry enters an environment (#4pqzaac).
    function() {
        return NativeHttpServer;
    },
);

// The server this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentHttpServer(): HttpServerInterface {
    return httpServers.current();
}

// Runs work, and everything it awaits or schedules, against server, answering what work answers.
export function runWithHttpServer<Result>(server: HttpServerInterface, work: () => Result): Result {
    return runWithEnvironment({ httpServer: server }, work);
}

// The door: each serve goes to the server in effect.
export const HttpServer: HttpServerInterface = {
    serveOnPort: function(address, handler, options) {
        return currentHttpServer().serveOnPort(address, handler, options);
    },
    serveOnLoopback: function(handler, options) {
        return currentHttpServer().serveOnLoopback(handler, options);
    },
};
