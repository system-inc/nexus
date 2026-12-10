/*
 * The machine's own HTTP server, through node:http and node:https: the HttpServer the calls in HttpServer.ts ask
 * outside every run of runWithHttpServer, and the only code that listens for HTTP. It does only what a machine must:
 * listen, Node's HTTP/1.1 parser reading each request's head and its writer each answer's, TLS, keep-alive, and a
 * connection asking to change protocol handed over as a stream (NativeSocket.ts), each failure in Node's own names;
 * HttpServer reads the body, calls the handler, writes its answer and says the rest.
 */

// Dependencies - Node
import * as NodeHttp from 'node:http';
import * as NodeHttps from 'node:https';
import * as NodeNet from 'node:net';
import type * as NodeStream from 'node:stream';

// Dependencies - Nexus
import { BugError } from '@nexus/source/errors/Bug';
import type {
    HttpServerAdapterExchangeInterface,
    HttpServerAdapterInterface,
    HttpServerAdapterListenerInterface,
    HttpServerAdapterRequestInterface,
} from '@nexus/source/protocols/http/HttpServer';
import { nativeSocketFailure, nativeSocketStream } from '@nexus/source/protocols/socket/NativeSocket';
import { nativeByteStreamReader, nativeByteStreamWriter } from '@nexus/source/streams/byte-stream/NativeByteStream';

// A request's head as Node read it, its headers paired from Node's raw list, in the order they came.
function requestOf(request: NodeHttp.IncomingMessage): HttpServerAdapterRequestInterface {
    const headers: (readonly [string, string])[] = [];
    for(let index = 0; index + 1 < request.rawHeaders.length; index += 2) {
        const name = request.rawHeaders[index];
        const value = request.rawHeaders[index + 1];
        if(name !== undefined && value !== undefined) {
            headers.push([name, value]);
        }
    }
    return { method: request.method ?? 'GET', target: request.url ?? '', headers };
}

// One request and its response as the exchange HttpServer answers.
function exchangeOf(
    request: NodeHttp.IncomingMessage,
    response: NodeHttp.ServerResponse,
): HttpServerAdapterExchangeInterface {
    return {
        request: requestOf(request),
        body: nativeByteStreamReader(request),
        respond: function(status, headers) {
            const nodeHeaders: NodeHttp.OutgoingHttpHeaders = {};
            for(const [name, value] of Object.entries(headers)) {
                nodeHeaders[name] = typeof value === 'string' ? value : [...value];
            }
            response.writeHead(status, nodeHeaders);
            return nativeByteStreamWriter(response);
        },
        destroy: function() {
            response.destroy();
        },
        // Node closes a response once it has been sent whole, or once its connection has closed first.
        closed: new Promise(function(resolve) {
            response.once('close', function() {
                resolve();
            });
        }),
    };
}

export const HttpServerNativeAdapter: HttpServerAdapterInterface = {
    listen: function(address, options, hearing) {
        function eachRequest(request: NodeHttp.IncomingMessage, response: NodeHttp.ServerResponse): void {
            hearing.eachExchange(exchangeOf(request, response));
        }
        const server =
            options.tls === undefined
                ? NodeHttp.createServer(eachRequest)
                : NodeHttps.createServer({ cert: options.tls.certificate, key: options.tls.key }, eachRequest);
        if(options.keepAliveTimeoutInMilliseconds !== undefined) {
            server.keepAliveTimeout = options.keepAliveTimeoutInMilliseconds;
        }
        // Without a listener for upgrades, Node hands such a request over as any other.
        const eachUpgrade = hearing.eachUpgrade;
        if(eachUpgrade !== undefined) {
            server.on(
                'upgrade',
                function(request: NodeHttp.IncomingMessage, socket: NodeStream.Duplex, head: Uint8Array) {
                    // Node hands an upgrade the socket the request came on, plain or TLS, both a net.Socket.
                    if(!(socket instanceof NodeNet.Socket)) {
                        socket.destroy();
                        hearing.onFailure({
                            outcome: 'Failure',
                            code: undefined,
                            message: 'the platform handed an upgrade over no socket',
                        });
                        return;
                    }
                    // The bytes after the request's head, as a WebSocket client's first frame sent at once, are read
                    // first.
                    if(head.length > 0) {
                        socket.unshift(head);
                    }
                    eachUpgrade({ request: requestOf(request), stream: nativeSocketStream(socket) });
                },
            );
        }
        return new Promise(function(resolve, reject) {
            const failed = function(error: unknown): void {
                resolve(nativeSocketFailure(error));
            };
            server.once('error', failed);
            server.listen({ host: address.host, port: address.port }, function() {
                server.off('error', failed);
                const bound = server.address();
                if(bound === null || typeof bound === 'string') {
                    server.close();
                    reject(new BugError(`the server on ${address.host} listens on no port`));
                    return;
                }
                // A listening server says a failure of its own with an event.
                server.on('error', function(error) {
                    hearing.onFailure(nativeSocketFailure(error));
                });
                const listener: HttpServerAdapterListenerInterface = {
                    address: { host: bound.address, port: bound.port },
                    close: function() {
                        return new Promise(function(closed) {
                            server.close(function() {
                                closed();
                            });
                            // Kept-alive connections and those mid-request too, which close alone would wait on.
                            server.closeAllConnections();
                        });
                    },
                };
                resolve({ outcome: 'Success', listener });
            });
        });
    },
};
