/*
 * Opening a WebSocket and serving one, RFC 6455, over nexus's own Socket and HttpServer: a client to a ws: or wss: URL,
 * reached at its host or at a Unix socket path, and a server, as the upgrade handler of an HttpServer that answers
 * plain requests on the same port, or alone at a Unix socket path. Each call answers a value (WebSocketConnection.ts),
 * as Socket's do, rather than the 'open', 'error' and 'close' events a caller must remember to listen for.
 *
 * `WebSocket` is a const typed by WebSocketInterface, so code that talks over WebSockets can later be handed one rather
 * than import it. No extension is agreed, permessage-deflate among them, and no subprotocol: a client offers none, and
 * a server accepts none offered, as a peer may and still speak the protocol.
 */

// Dependencies - Nexus
import { bestEffort } from '@nexus/source/errors/Outcome';
import {
    Socket,
    type SocketServeAtPathOptionsInterface,
    type SocketServerInterface,
} from '@nexus/source/protocols/Socket';
import type { SocketConnectionInterface } from '@nexus/source/protocols/SocketConnection';
import {
    type SocketAddressType,
    socketAddressWords,
    type SocketResultType,
} from '@nexus/source/protocols/SocketFailure';
import type { SocketTlsOptionsInterface } from '@nexus/source/protocols/SocketTls';
import { parseUrl } from '@nexus/source/protocols/Url';
import {
    openWebSocketConnection,
    type WebSocketConnectionInterface,
    webSocketFailure,
    type WebSocketResultType,
} from '@nexus/source/protocols/WebSocketConnection';
import {
    checkWebSocketUpgradeAnswer,
    readWebSocketHttpHead,
    webSocketClientRequest,
    webSocketKey,
    webSocketUpgradeAnswer,
} from '@nexus/source/protocols/WebSocketHandshake';
import type { HttpServerRequestInterface, HttpServerUpgradeHandlerType } from '@nexus/source/protocols/http/HttpServer';
import { Clock } from '@nexus/source/time/Clock';

export interface WebSocketConnectOptionsInterface {
    /*
     * Connects to the Unix socket at this path rather than the URL's host, which the request still names: a server
     * listening at a path, as a local app server does, is asked for the URL's path at the URL's host.
     */
    readonly socketPath?: string;
    // How long connecting and the opening handshake may take together; absent is the system's limit for connecting and
    // none for the handshake.
    readonly timeoutInMilliseconds?: number;
    // Stops connecting, or closes the WebSocket once open, when aborted; a receive waiting then answers Stopped.
    readonly stop?: AbortSignal;
    // How a wss: URL trusts its server, as Socket's tls option says; absent is the system's authorities.
    readonly tls?: SocketTlsOptionsInterface;
    // Headers of the caller's own for the opening request, as an Authorization or an Origin.
    readonly headers?: Readonly<Record<string, string>>;
    /*
     * The subprotocols to offer, in the order this side prefers them, sent as Sec-WebSocket-Protocol. The server
     * answers one of them or none, and the connection says which; one it answers that wasn't offered is a
     * ProtocolError.
     */
    readonly protocols?: readonly string[];
    // The longest message to take, in bytes; 100 MiB unless given.
    readonly maximumMessageBytes?: number;
}

// The request a server's WebSocket opened with: its target, as "/rpc?x=1", and its headers.
export interface WebSocketRequestInterface {
    readonly target: string;
    readonly headers: Headers;
}

/*
 * Called with each WebSocket a server opens, which it owns and closes when done. What it throws closes the connection
 * and is written where the server's writeFailure says.
 */
export type WebSocketEachConnectionType = (
    connection: WebSocketConnectionInterface,
    request: WebSocketRequestInterface,
) => void | Promise<void>;

export interface WebSocketServeOptionsInterface {
    // The longest message to take from a client, in bytes; 100 MiB unless given.
    readonly maximumMessageBytes?: number;
}

export interface WebSocketServeAtPathOptionsInterface
    extends WebSocketServeOptionsInterface, SocketServeAtPathOptionsInterface {}

// The WebSocket open, and the subprotocol the server chose from those offered, undefined when it chose none.
export type WebSocketConnectResultType = WebSocketResultType<{
    readonly connection: WebSocketConnectionInterface;
    readonly protocol: string | undefined;
}>;

export interface WebSocketInterface {
    /**
     * Opens a WebSocket to a ws: or wss: URL, answering the connection once the server has accepted the opening
     * handshake, or why it didn't: a socket's failure, Rejected for a status other than 101, ProtocolError for a 101
     * that isn't a WebSocket's. A URL that isn't ws: or wss: is the caller's defect.
     *
     * @example
     * const opened = await WebSocket.connect('ws://localhost/rpc', { socketPath, timeoutInMilliseconds: 5_000 });
     * if(opened.outcome === 'Failure') return opened;
     * await opened.connection.send(Json.encode(request));
     */
    readonly connect: (url: string, options?: WebSocketConnectOptionsInterface) => Promise<WebSocketConnectResultType>;
    /**
     * An HttpServer upgrade handler that opens a WebSocket for each request asking for one, handing it to
     * eachConnection, and answers any other upgrade request 400, or 426 for another version, and closes it.
     *
     * @example
     * await HttpServer.serveOnLoopback(answerPlainRequests, { upgrade: WebSocket.upgradeHandler(eachConnection) });
     */
    readonly upgradeHandler: (
        eachConnection: WebSocketEachConnectionType,
        options?: WebSocketServeOptionsInterface,
    ) => HttpServerUpgradeHandlerType;
    /*
     * Serves WebSockets alone at a Unix socket path, reading each connection's opening request itself, as Socket's
     * serveAtPath serves the path: a stale socket file is cleared, and one something answers at fails InUse.
     */
    readonly serveAtPath: (
        path: string,
        eachConnection: WebSocketEachConnectionType,
        options?: WebSocketServeAtPathOptionsInterface,
    ) => Promise<SocketResultType<{ readonly server: SocketServerInterface }>>;
}

// How long a client at a path has to send its opening request before the server closes the connection.
const handshakeTimeoutInMilliseconds = 10_000;

// Names a peer by its address, or as a client of the server when it has none, as over a Unix socket.
function peerWordsOf(connection: SocketConnectionInterface, serverWords: string): string {
    return connection.remoteAddress === undefined
        ? `a client of ${serverWords}`
        : socketAddressWords(connection.remoteAddress);
}

/*
 * Answers an opening request read from the connection: a refusal, written and the connection closed, or the 101 and a
 * WebSocket handed to eachConnection.
 */
async function acceptUpgrade(
    method: string,
    request: WebSocketRequestInterface,
    connection: SocketConnectionInterface,
    peerWords: string,
    eachConnection: WebSocketEachConnectionType,
    options: WebSocketServeOptionsInterface,
): Promise<void> {
    const answer = webSocketUpgradeAnswer(method, request.headers);
    const written = await connection.write(answer.answer);
    if(answer.outcome === 'Failure' || written.outcome === 'Failure') {
        if(written.outcome === 'Success') {
            // Waited on, so the refusal has gone before the close, and let go however it went.
            const ending = connection.endWriting();
            bestEffort(ending, 'the connection closes next whether or not the refusal reached the client');
            await ending;
        }
        connection.close();
        return;
    }
    await eachConnection(
        openWebSocketConnection(connection, {
            role: 'Server',
            addressWords: peerWords,
            ...(options.maximumMessageBytes === undefined ? {} : { maximumMessageBytes: options.maximumMessageBytes }),
        }),
        request,
    );
}

export const WebSocket: WebSocketInterface = {
    connect: async function(url, options = {}) {
        const parsed = parseUrl(url);
        // The URL is left out of the message, since a URL can carry a token.
        if(parsed.outcome === 'Failure' || (parsed.url.protocol !== 'ws:' && parsed.url.protocol !== 'wss:')) {
            throw new TypeError('a WebSocket connects to a ws: or wss: URL');
        }
        const secure = parsed.url.protocol === 'wss:';
        if(!secure && options.tls !== undefined) {
            throw new TypeError('tls options are for a wss: URL, and this one is ws:');
        }
        // Written before connecting, so a header or a subprotocol the request can't carry throws with nothing open.
        const key = webSocketKey();
        const request = webSocketClientRequest(parsed.url, key, options.headers, options.protocols);
        // A host in brackets, as an IPv6 address is written in a URL, is connected to without them.
        const host = parsed.url.hostname.replace(/^\[(?<address>.*)\]$/u, '$<address>');
        const port = parsed.url.port === '' ? (secure ? 443 : 80) : Number(parsed.url.port);
        const address: SocketAddressType =
            options.socketPath === undefined ? { host, port } : { path: options.socketPath };
        const addressWords = socketAddressWords(address);
        // On elapsed time, so the machine setting its clock neither ends the handshake early nor lets it run on.
        const deadlineInMilliseconds =
            options.timeoutInMilliseconds === undefined
                ? undefined
                : Clock.elapsedInMilliseconds() + options.timeoutInMilliseconds;
        // Over a path, the certificate is still checked against the URL's host, which a path doesn't name.
        const tls = secure
            ? { ...(options.socketPath === undefined ? {} : { serverName: host }), ...options.tls }
            : undefined;
        const connected = await Socket.connect(address, {
            noDelay: true,
            ...(options.timeoutInMilliseconds === undefined
                ? {}
                : { timeoutInMilliseconds: options.timeoutInMilliseconds }),
            ...(options.stop === undefined ? {} : { stop: options.stop }),
            ...(tls === undefined ? {} : { tls }),
        });
        if(connected.outcome === 'Failure') {
            return connected;
        }
        const written = await connected.connection.write(request);
        if(written.outcome === 'Failure') {
            connected.connection.close();
            return written;
        }
        const read = await readWebSocketHttpHead(connected.connection, addressWords, deadlineInMilliseconds);
        if(read.outcome === 'Failure') {
            connected.connection.close();
            return read.failure === 'TimedOut' && options.timeoutInMilliseconds !== undefined
                ? webSocketFailure(
                      'TimedOut',
                      `cannot open a WebSocket to ${addressWords} in ${String(options.timeoutInMilliseconds)} ms`,
                  )
                : read;
        }
        const checked = checkWebSocketUpgradeAnswer(read.head, key, addressWords, options.protocols);
        if(checked.outcome === 'Failure') {
            connected.connection.close();
            return webSocketFailure(checked.failure, checked.message, { text: checked.text });
        }
        return {
            outcome: 'Success',
            protocol: checked.protocol,
            connection: openWebSocketConnection(connected.connection, {
                role: 'Client',
                addressWords,
                ...(options.maximumMessageBytes === undefined
                    ? {}
                    : { maximumMessageBytes: options.maximumMessageBytes }),
            }),
        };
    },
    upgradeHandler: function(eachConnection, options = {}) {
        return function(request: HttpServerRequestInterface, connection: SocketConnectionInterface) {
            return acceptUpgrade(
                request.method,
                { target: request.target, headers: request.headers },
                connection,
                peerWordsOf(connection, 'the server'),
                eachConnection,
                options,
            );
        };
    },
    serveAtPath: function(path, eachConnection, options = {}) {
        return Socket.serveAtPath(
            path,
            async function(connection) {
                const read = await readWebSocketHttpHead(
                    connection,
                    peerWordsOf(connection, path),
                    Clock.elapsedInMilliseconds() + handshakeTimeoutInMilliseconds,
                );
                if(read.outcome === 'Failure') {
                    connection.close();
                    return;
                }
                const [method = '', target = ''] = read.head.startLine.split(' ');
                await acceptUpgrade(
                    method,
                    { target, headers: read.head.headers },
                    connection,
                    peerWordsOf(connection, path),
                    eachConnection,
                    options,
                );
            },
            options,
        );
    },
};
