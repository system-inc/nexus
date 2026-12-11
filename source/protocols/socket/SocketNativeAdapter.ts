/*
 * The machine's own sockets, through node:net and node:tls: the Socket every call in Socket.ts builds on outside every
 * run of runWithSocket, and the only code that opens a socket or a server. It does only what a machine must: connect,
 * the TLS handshake and the certificate's chain checked by node:tls, and accept, each socket handed over as a stream
 * (NativeSocket.ts) and each failure in Node's own names; Socket times, stops, frames and says the rest.
 *
 * Node says a socket's failure with an 'error' event that crashes the process when nothing listens for it. Here a
 * socket listens for its errors from the moment it is made, and one given up on still listens on its way down.
 */

// Dependencies - Node
import * as NodeNet from 'node:net';
import * as NodeTls from 'node:tls';

// Dependencies - Nexus
import {
    nativeSocketFailure,
    nativeSocketStream,
    nativeTlsConnectionOptions,
} from '@nexus/source/protocols/NativeSocket';
import type {
    SocketAdapterInterface,
    SocketAdapterListenerInterface,
    SocketAdapterResultType,
    SocketAdapterStreamInterface,
} from '@nexus/source/protocols/Socket';

export const SocketNativeAdapter: SocketAdapterInterface = {
    open: function(address, options) {
        return new Promise(function(resolve) {
            if(options.signal.aborted) {
                resolve({ outcome: 'Failure', code: undefined, message: 'opening was stopped' });
                return;
            }
            const netOptions = 'path' in address ? { path: address.path } : { host: address.host, port: address.port };
            const socket =
                options.tls === undefined
                    ? NodeNet.createConnection(netOptions)
                    : 'path' in address
                      ? NodeTls.connect({ ...nativeTlsConnectionOptions(options.tls, undefined), path: address.path })
                      : NodeTls.connect({
                            ...nativeTlsConnectionOptions(options.tls, address.host),
                            host: address.host,
                            port: address.port,
                        });
            /*
             * Set on the socket rather than given as connect's option, which tls.connect doesn't pass on: Node holds it
             * until the socket connects, then sets it on the connection, beneath TLS's when there is one.
             */
            if(options.noDelay && !('path' in address)) {
                socket.setNoDelay(true);
            }
            const readyEvent = options.tls === undefined ? 'connect' : 'secureConnect';

            function settle(result: SocketAdapterResultType<{ readonly stream: SocketAdapterStreamInterface }>): void {
                options.signal.removeEventListener('abort', stopped);
                socket.off('error', failed);
                socket.off(readyEvent, connected);
                if(result.outcome === 'Failure') {
                    socket.on('error', function() {
                        // A socket given up on can still say an error on its way down, heard so that it does not crash
                        // this process, since the failure is answered already.
                    });
                    socket.destroy();
                }
                resolve(result);
            }
            function failed(error: unknown): void {
                settle(nativeSocketFailure(error));
            }
            function stopped(): void {
                settle({ outcome: 'Failure', code: undefined, message: 'opening was stopped' });
            }
            function connected(): void {
                settle({ outcome: 'Success', stream: nativeSocketStream(socket) });
            }

            socket.once('error', failed);
            socket.once(readyEvent, connected);
            options.signal.addEventListener('abort', stopped, { once: true });
        });
    },
    listen: function(address, options, hearing) {
        // Half open, so a peer that ends its request by ending its writing still hears the answer.
        const server = NodeNet.createServer({ allowHalfOpen: true, noDelay: options.noDelay }, function(socket) {
            hearing.eachStream(nativeSocketStream(socket));
        });
        return new Promise(function(resolve) {
            const failed = function(error: unknown): void {
                resolve(nativeSocketFailure(error));
            };
            server.once('error', failed);
            server.listen(
                'path' in address ? { path: address.path } : { host: address.host, port: address.port },
                function() {
                    server.off('error', failed);
                    // A listening server says a failure to accept with an event.
                    server.on('error', function(error) {
                        hearing.onFailure(nativeSocketFailure(error));
                    });
                    const bound = server.address();
                    const listener: SocketAdapterListenerInterface = {
                        address:
                            bound === null || typeof bound === 'string'
                                ? undefined
                                : { host: bound.address, port: bound.port },
                        close: function() {
                            return new Promise(function(closed) {
                                server.close(function() {
                                    closed();
                                });
                            });
                        },
                    };
                    resolve({ outcome: 'Success', listener });
                },
            );
        });
    },
};
