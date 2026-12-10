/*
 * The machine's own HTTP server, through node:http and node:https: the HttpServer the calls in HttpServer.ts ask
 * outside every run of runWithHttpServer, and the only code that listens for HTTP. It reads each request's body whole
 * before the handler is called, writes the handler's answer, and closes every connection when the server closes.
 */

// Dependencies - Node
import * as NodeHttp from 'node:http';
import * as NodeHttps from 'node:https';
import * as NodeNet from 'node:net';
import * as NodeStream from 'node:stream';
import * as NodeStreamPromises from 'node:stream/promises';

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { BugError } from '@nexus/source/errors/Bug';
import { reportIfBug } from '@nexus/source/errors/BugReport';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { openSocketConnection, type SocketConnectionInterface } from '@nexus/source/protocols/SocketConnection';
import { socketAddressWords, socketFailureOfError } from '@nexus/source/protocols/SocketFailure';
import { parseUrl } from '@nexus/source/protocols/Url';
import type {
    HttpServerAdapterInterface,
    HttpServerAnswerInterface,
    HttpServerHandlerType,
    HttpServerOptionsInterface,
    HttpServerRequestInterface,
    HttpServerServeResultType,
    HttpServerUpgradeHandlerType,
} from '@nexus/source/protocols/http/HttpServer';
import { nativeSocketStream } from '@nexus/source/protocols/socket/NativeSocket';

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
): Promise<Uint8Array<ArrayBuffer> | 'TooLarge' | 'Gone'> {
    return new Promise(function(resolve) {
        const pieces: Uint8Array[] = [];
        let byteCount = 0;
        let settled = false;
        function settle(result: Uint8Array<ArrayBuffer> | 'TooLarge' | 'Gone'): void {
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
function requestOf(request: NodeHttp.IncomingMessage, body: Uint8Array<ArrayBuffer>): HttpServerRequestInterface {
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
async function writeAnswer(response: NodeHttp.ServerResponse, answer: HttpServerAnswerInterface): Promise<void> {
    const body = typeof answer.body === 'string' ? utf8ToBytes(answer.body) : (answer.body ?? new Uint8Array(0));
    const headers: NodeHttp.OutgoingHttpHeaders = {};
    for(const [name, value] of Object.entries(answer.headers ?? {})) {
        headers[name] = typeof value === 'string' ? value : [...value];
    }
    const saysLength = Object.keys(headers).some(function(name) {
        return name.toLowerCase() === 'content-length' || name.toLowerCase() === 'transfer-encoding';
    });
    if('getReader' in body) {
        response.writeHead(answer.status, headers);
        if(response.destroyed || response.req.method === 'HEAD') {
            await body.cancel();
            response.end();
            return;
        }
        const reader = body.getReader();
        const cancel = function(): void {
            void reader.cancel().catch(function() {
                // A failing body has already failed its pending read.
            });
        };
        response.once('close', cancel);
        async function* pieces() {
            for(;;) {
                const piece = await reader.read();
                if(piece.done) return;
                yield piece.value;
            }
        }
        try {
            await NodeStreamPromises.pipeline(NodeStream.Readable.from(pieces(), { objectMode: false }), response);
        }
        finally {
            response.off('close', cancel);
            reader.releaseLock();
        }
        return;
    }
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
            await writeAnswer(response, {
                status: 413,
                body: `the request is longer than ${String(maximumRequestBytes)} bytes`,
            });
            return;
        }
        try {
            await writeAnswer(response, await handler(requestOf(request, body)));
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
    if(options.keepAliveTimeoutInMilliseconds !== undefined)
        server.keepAliveTimeout = options.keepAliveTimeoutInMilliseconds;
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
        const connection = openSocketConnection(nativeSocketStream(socket), peerWords, {}).connection;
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

export const HttpServerNativeAdapter: HttpServerAdapterInterface = {
    serveOnPort,
    serveOnLoopback: function(handler, options = {}) {
        return serveOnPort({ host: loopbackHost, port: 0 }, handler, options);
    },
};
