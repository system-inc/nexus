/*
 * Serving HTTP from this process: a test's fake of a service, or a small local server, started and closed by its caller,
 * whose handler is handed each request whole and answers a value. Node's own server hands a handler two streams, the
 * request to read and the response to write, so every test server wrote its own body loop and its own writeHead, and
 * closing one left a keep-alive connection holding the process open. Here the request's body is read before the
 * handler is called, the handler answers a status, headers and a body, and close closes every connection, so nothing
 * is left listening once it answers.
 *
 * `HttpServer` is a const typed by HttpServerInterface, so code that serves can later be handed one rather than import
 * it. A server's failures to listen are Socket's (SocketFailure.ts), since listening is a socket's.
 */

// Dependencies - Node
import * as NodeHttp from 'node:http';
import * as NodeHttps from 'node:https';
import * as NodeNet from 'node:net';
import type * as NodeStream from 'node:stream';

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { BugError, reportIfBug } from '@nexus/source/errors/Bug';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { openSocketConnection, type SocketConnectionInterface } from '@nexus/source/protocols/socket/SocketConnection';
import {
    socketAddressWords,
    socketFailureOfError,
    type SocketResultType,
} from '@nexus/source/protocols/socket/SocketFailure';
import { parseUrl } from '@nexus/source/protocols/url/Url';

// A request as the handler is handed it, its body already read whole.
export interface HttpServerRequestInterface {
    readonly method: string;
    // The request's target as sent, its query included: "/tx/abc/hex?x=1".
    readonly target: string;
    // The target's path and its query, read apart; a target that is no path, as `*`, is its own path.
    readonly path: string;
    readonly query: URLSearchParams;
    readonly headers: Headers;
    readonly body: Uint8Array;
    // The body as UTF-8, a bad sequence replaced.
    readonly text: string;
}

// What a handler answers: a status, its headers, a header sent more than once as a list, and a body.
export interface HttpServerAnswerInterface {
    readonly status: number;
    readonly headers?: Readonly<Record<string, string | readonly string[]>>;
    // Sent as it is, or as UTF-8; absent is no body.
    readonly body?: string | Uint8Array;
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

const defaultMaximumRequestBytes = 16_777_216;

// The loopback host serveOnLoopback listens on.
const loopbackHost = '127.0.0.1';

// Where a server writes what it has no caller to tell, unless its options say otherwise.
function writeFailureToConsole(text: string): void {
    console.error(text);
}

// A request's body read whole, or why it wasn't: longer than allowed, or the client gone before its end.
function readRequestBody(
    request: NodeHttp.IncomingMessage,
    maximumRequestBytes: number,
): Promise<Uint8Array | 'TooLarge' | 'Gone'> {
    return new Promise(function(resolve) {
        const pieces: Uint8Array[] = [];
        let byteCount = 0;
        let settled = false;
        function settle(result: Uint8Array | 'TooLarge' | 'Gone'): void {
            if(!settled) {
                settled = true;
                resolve(result);
            }
        }
        request.on('data', function(piece: Uint8Array) {
            byteCount += piece.length;
            if(byteCount > maximumRequestBytes) {
                settle('TooLarge');
                return;
            }
            pieces.push(piece);
        });
        request.on('end', function() {
            settle(concatenateBytes(pieces));
        });
        // A client that goes away mid-request says so here, and nothing is left to answer.
        request.on('error', function() {
            settle('Gone');
        });
        request.on('close', function() {
            settle('Gone');
        });
    });
}

// The request as the handler is handed it.
function requestOf(request: NodeHttp.IncomingMessage, body: Uint8Array): HttpServerRequestInterface {
    const target = request.url ?? '';
    // A base for the target's path, which is never sent anywhere.
    const parsed = parseUrl(target, 'http://loopback');
    const headers = new Headers();
    for(let index = 0; index + 1 < request.rawHeaders.length; index += 2) {
        const name = request.rawHeaders[index];
        const value = request.rawHeaders[index + 1];
        if(name !== undefined && value !== undefined) {
            headers.append(name, value);
        }
    }
    return {
        method: request.method ?? 'GET',
        target,
        path: parsed.outcome === 'Success' && target.startsWith('/') ? parsed.url.pathname : target,
        query: parsed.outcome === 'Success' ? parsed.url.searchParams : new URLSearchParams(),
        headers,
        body,
        text: bytesToUtf8(body),
    };
}

// Writes an answer, its headers' lists as Node takes them, and its body's length unless the handler said otherwise, so a
// client reads a whole body however simple its reader.
function writeAnswer(response: NodeHttp.ServerResponse, answer: HttpServerAnswerInterface): void {
    const body = typeof answer.body === 'string' ? utf8ToBytes(answer.body) : (answer.body ?? new Uint8Array(0));
    const headers: NodeHttp.OutgoingHttpHeaders = {};
    for(const [name, value] of Object.entries(answer.headers ?? {})) {
        headers[name] = typeof value === 'string' ? value : [...value];
    }
    const saysLength = Object.keys(headers).some(function(name) {
        return name.toLowerCase() === 'content-length' || name.toLowerCase() === 'transfer-encoding';
    });
    if(!saysLength) {
        headers['content-length'] = body.length;
    }
    response.writeHead(answer.status, headers);
    response.end(body);
}

/*
 * Listens at the address, answering each request through the handler, and answers the server once it listens, or why
 * it couldn't.
 */
function listen(
    address: { readonly host: string; readonly port: number },
    handler: HttpServerHandlerType,
    options: HttpServerOptionsInterface,
): Promise<HttpServerServeResultType> {
    const writeFailure = options.writeFailure ?? writeFailureToConsole;
    const maximumRequestBytes = options.maximumRequestBytes ?? defaultMaximumRequestBytes;
    // How the server is named in what it says: as asked, until it listens on the port it took.
    let addressWords = socketAddressWords(address);

    async function answerOne(request: NodeHttp.IncomingMessage, response: NodeHttp.ServerResponse): Promise<void> {
        const body = await readRequestBody(request, maximumRequestBytes);
        if(body === 'Gone') {
            return;
        }
        if(body === 'TooLarge') {
            writeAnswer(response, {
                status: 413,
                body: `the request is longer than ${String(maximumRequestBytes)} bytes`,
            });
            return;
        }
        try {
            writeAnswer(response, await handler(requestOf(request, body)));
        }
        catch(error) {
            // A handler's throw, or an answer Node refuses, as a status that is none, has no caller to go to: a bug is
            // written with its stack, anything else in a line.
            if(
                !reportIfBug(
                    error,
                    `answering ${request.method ?? ''} ${request.url ?? ''} at ${addressWords}`,
                    writeFailure,
                )
            ) {
                writeFailure(`answering a request at ${addressWords} failed: ${errorMessage(error)}`);
            }
            if(response.headersSent) {
                response.destroy();
            }
            else {
                response.writeHead(500);
                response.end();
            }
        }
    }

    function eachRequest(request: NodeHttp.IncomingMessage, response: NodeHttp.ServerResponse): void {
        void answerOne(request, response);
    }
    const server =
        options.tls === undefined
            ? NodeHttp.createServer(eachRequest)
            : NodeHttps.createServer({ cert: options.tls.certificate, key: options.tls.key }, eachRequest);
    const scheme = options.tls === undefined ? 'http' : 'https';

    // The connections handed to the upgrade handler, which the server no longer counts as its own, kept so close can
    // close them.
    const upgradedConnections = new Set<SocketConnectionInterface>();
    const upgrade = options.upgrade;
    async function upgradeOne(
        request: NodeHttp.IncomingMessage,
        socket: NodeStream.Duplex,
        head: Uint8Array,
        upgradeHandler: HttpServerUpgradeHandlerType,
    ): Promise<void> {
        // Node hands an upgrade the socket the request came on, plain or TLS, both a net.Socket.
        if(!(socket instanceof NodeNet.Socket)) {
            socket.destroy();
            writeFailure(`upgrading a request at ${addressWords} failed: the platform handed over no socket`);
            return;
        }
        // The bytes after the request's head, as a WebSocket client's first frame sent at once, are read first.
        if(head.length > 0) {
            socket.unshift(head);
        }
        const peerWords =
            socket.remoteAddress === undefined
                ? `a client of ${addressWords}`
                : socketAddressWords({ host: socket.remoteAddress, port: socket.remotePort ?? 0 });
        const connection = openSocketConnection(socket, peerWords, {}).connection;
        upgradedConnections.add(connection);
        socket.once('close', function() {
            upgradedConnections.delete(connection);
        });
        try {
            await upgradeHandler(requestOf(request, new Uint8Array(0)), connection);
        }
        catch(error) {
            // A handler's throw has no caller to go to: a bug is written with its stack, anything else in a line.
            if(
                !reportIfBug(
                    error,
                    `upgrading ${request.method ?? ''} ${request.url ?? ''} at ${addressWords}`,
                    writeFailure,
                )
            ) {
                writeFailure(`upgrading a request at ${addressWords} failed: ${errorMessage(error)}`);
            }
            // A handler that returns owns its connection; one that throws leaves it to be closed here.
            connection.close();
        }
    }
    if(upgrade !== undefined) {
        server.on('upgrade', function(request: NodeHttp.IncomingMessage, socket: NodeStream.Duplex, head: Uint8Array) {
            void upgradeOne(request, socket, head, upgrade);
        });
    }

    let closing: Promise<void> | undefined;
    const close = function(): Promise<void> {
        closing ??= new Promise(function(resolve) {
            server.close(function() {
                resolve();
            });
            server.closeAllConnections();
            for(const connection of upgradedConnections) {
                connection.close();
            }
        });
        return closing;
    };

    return new Promise(function(resolve, reject) {
        const failed = function(error: unknown): void {
            resolve(socketFailureOfError(error, `cannot serve ${addressWords}`));
        };
        server.once('error', failed);
        server.listen({ host: address.host, port: address.port }, function() {
            server.off('error', failed);
            const bound = server.address();
            if(bound === null || typeof bound === 'string') {
                reject(new BugError(`the server on ${addressWords} listens on no port`));
                return;
            }
            addressWords = socketAddressWords({ host: bound.address, port: bound.port });
            // A listening server says a failure of its own with an event, and has no caller to tell.
            server.on('error', function(error) {
                writeFailure(`the server at ${addressWords} failed: ${errorMessage(error)}`);
            });
            resolve({
                outcome: 'Success',
                server: { port: bound.port, origin: `${scheme}://${addressWords}`, close },
            });
        });
    });
}

async function serveOnPort(
    address: { readonly host: string; readonly port: number },
    handler: HttpServerHandlerType,
    options: HttpServerOptionsInterface = {},
): Promise<HttpServerServeResultType> {
    if(address.host === '') {
        throw new TypeError('a host to serve on must not be empty');
    }
    if(!Number.isSafeInteger(address.port) || address.port < 0 || address.port > 65_535) {
        throw new RangeError(`port must be a whole number from 0 to 65535, not ${String(address.port)}`);
    }
    if(
        options.maximumRequestBytes !== undefined &&
        (!Number.isSafeInteger(options.maximumRequestBytes) || options.maximumRequestBytes < 0)
    ) {
        throw new RangeError(
            `maximumRequestBytes must be a whole number no less than zero, not ${String(options.maximumRequestBytes)}`,
        );
    }
    // Awaited here so a refusal above rejects, as a caller awaiting the serve expects, rather than throws.
    const listened = await listen(address, handler, options);
    return listened;
}

export const HttpServer: HttpServerInterface = {
    serveOnPort,
    serveOnLoopback: function(handler, options = {}) {
        return serveOnPort({ host: loopbackHost, port: 0 }, handler, options);
    },
};
