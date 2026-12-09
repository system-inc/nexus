/*
 * Holding one HTTP/2 connection to an origin and asking many requests over it, as a push service, which counts each new
 * connection against its caller and wants one kept open, needs. fetch opens and pools its own connections and can't be
 * told to keep one, and Node's own client says everything with events: a session's 'error' that crashes the process
 * when no one listens, a stream's 'response', 'data', 'end' and 'close', and a `GOAWAY` after which a session takes no
 * new stream.
 *
 * Http2Client.connect answers a connection once its TLS handshake is done, within a deadline and under a stop. Each
 * request on it answers requestText's shape (HttpRequest.ts), its kinds and its words, with a deadline, a stop and
 * maximumBytes of its own, so a caller branches on it as on any other request. The connection says when it has gone
 * away, by the server's `GOAWAY`, a close, a failure or this side's own close, so its caller knows to connect again;
 * a request asked of a connection gone answers Unreachable at once.
 *
 * `Http2Client` is a const typed by Http2ClientInterface, so code that pushes can later be handed one rather than
 * import it.
 */

// Dependencies - Node
import * as NodeHttp2 from 'node:http2';
import * as NodeNet from 'node:net';
import * as NodeTls from 'node:tls';

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type { HttpMethodKindType } from '@nexus/source/protocols/http/HttpMethod';
import {
    type HttpRequestBytesResultType,
    type HttpRequestFailureInterface,
    type HttpRequestTextResultType,
    requestFailure,
} from '@nexus/source/protocols/http/HttpRequest';
import { socketCodeWords } from '@nexus/source/protocols/socket/SocketFailure';
import {
    type SocketTlsOptionsInterface,
    socketTlsTrust,
    type SocketTlsTrustInterface,
} from '@nexus/source/protocols/socket/SocketTls';
import { parseUrl } from '@nexus/source/protocols/url/Url';

export interface Http2ConnectOptionsInterface {
    // How long connecting may take, the TLS handshake included; the connection is closed when it passes. Absent is the
    // system's own limit, which can be more than a minute.
    readonly timeoutInMilliseconds?: number;
    // Stops connecting, or closes the connection once open, when aborted.
    readonly stop?: AbortSignal;
    /*
     * How an https origin's server is trusted, as Socket's tls option says: absent is the system's authorities and a
     * certificate made out to the origin's host. Given for an http origin, it is the caller's defect.
     */
    readonly tls?: SocketTlsOptionsInterface;
}

export type Http2RequestMethodType = Exclude<HttpMethodKindType, 'ALL'>;

export interface Http2RequestOptionsInterface {
    // `GET` unless given.
    readonly method?: Http2RequestMethodType;
    // Headers to send. The pseudo-headers (`:method`, `:path` and the rest) are this call's own, so naming one is the
    // caller's defect.
    readonly headers?: Readonly<Record<string, string>>;
    // Sent as it is, or as UTF-8.
    readonly body?: string | Uint8Array;
    // How long the request and the read of its whole body may take together. Absent is no limit of this call's own.
    readonly timeoutInMilliseconds?: number;
    // Stops the request, or the read of its body, when aborted; the connection stays open for the next.
    readonly stop?: AbortSignal;
    // The most bytes the body may have, a positive whole number; a longer body answers TooLarge. Absent is no bound.
    readonly maximumBytes?: number;
}

/*
 * How a connection went away, as a closed set:
 * - GoAway: the server said it is going away, as a server does to a connection idle too long or when it restarts.
 *   Requests already begun may still finish; no new one can.
 * - Closed: the connection closed from the server's side or the network's without a word.
 * - Failed: the connection failed, its code saying why.
 * - Stopped: this side closed it, by close or by the connect's stop.
 */
export type Http2ConnectionGoneKindType = 'GoAway' | 'Closed' | 'Failed' | 'Stopped';

export interface Http2ConnectionGoneInterface {
    readonly gone: Http2ConnectionGoneKindType;
    // Names the origin: "https://api.push.apple.com went away: the server is going away (NO_ERROR)".
    readonly message: string;
    // The HTTP/2 error code a `GOAWAY` carried (`NO_ERROR`, `ENHANCE_YOUR_CALM`), or Node's code for a failure
    // (`ECONNRESET`); undefined when there was none.
    readonly code: string | undefined;
}

// One HTTP/2 connection open to an origin, carrying many requests at once.
export interface Http2ConnectionInterface {
    // The origin connected to: "https://api.push.apple.com".
    readonly origin: string;
    /**
     * Asks the server at the path, its query included, and reads its whole body as UTF-8 text. A status is an answer,
     * not a failure, as for requestText.
     *
     * @example
     * const answer = await connection.requestText(`/3/device/${deviceToken}`, { method: 'POST', body: payload });
     * if(answer.outcome === 'Failure') return answer;
     */
    readonly requestText: (path: string, options?: Http2RequestOptionsInterface) => Promise<HttpRequestTextResultType>;
    // Asks as requestText does, and reads the whole body as bytes.
    readonly requestBytes: (
        path: string,
        options?: Http2RequestOptionsInterface,
    ) => Promise<HttpRequestBytesResultType>;
    // Whether the connection has gone away, so a caller holding it connects again rather than ask over it.
    readonly isGone: () => boolean;
    // Settles once the connection has gone away, saying how; never fails.
    readonly gone: Promise<Http2ConnectionGoneInterface>;
    /*
     * Closes the connection at once, requests still running answering Stopped, and answers once it has closed. Closing
     * again answers the same.
     */
    readonly close: () => Promise<void>;
}

export type Http2ConnectResultType =
    { readonly outcome: 'Success'; readonly connection: Http2ConnectionInterface } | HttpRequestFailureInterface;

export interface Http2ClientInterface {
    /**
     * Connects to the origin, an https URL, or an http one spoken to over HTTP/2 from its first byte, and answers the
     * connection once it is open; a URL's path is left out. Fails as requestText does before an answer begins:
     * InvalidUrl, Unreachable (an untrusted certificate among its codes, and a certificate not the one pinned, which
     * has no code, in its message), TimedOut and Stopped.
     *
     * @example
     * const connected = await Http2Client.connect('https://api.push.apple.com', { timeoutInMilliseconds: 10_000 });
     * if(connected.outcome === 'Failure') return connected;
     * testContext.afterTest(connected.connection.close);
     */
    readonly connect: (origin: string | URL, options?: Http2ConnectOptionsInterface) => Promise<Http2ConnectResultType>;
}

// The names RFC 9113 gives its error codes, by number, as a `GOAWAY` or a stream's reset carries one.
const errorCodeNames: readonly string[] = [
    'NO_ERROR',
    'PROTOCOL_ERROR',
    'INTERNAL_ERROR',
    'FLOW_CONTROL_ERROR',
    'SETTINGS_TIMEOUT',
    'STREAM_CLOSED',
    'FRAME_SIZE_ERROR',
    'REFUSED_STREAM',
    'CANCEL',
    'COMPRESSION_ERROR',
    'CONNECT_ERROR',
    'ENHANCE_YOUR_CALM',
    'INADEQUATE_SECURITY',
    'HTTP_1_1_REQUIRED',
];

// The codes Node throws a request asked of a session that is closing or gone with.
const sessionGoneCodes: ReadonlySet<string> = new Set([
    'ERR_HTTP2_INVALID_SESSION',
    'ERR_HTTP2_GOAWAY_SESSION',
    'ERR_HTTP2_OUT_OF_STREAMS',
]);

// An HTTP/2 error code by its name, or by its number for one past those named.
function errorCodeName(code: number): string {
    return errorCodeNames[code] ?? String(code);
}

// The code a thrown or emitted error carries, as Node gave it.
function codeOf(error: unknown): string | undefined {
    return isErrorNumberException(error) ? error.code : undefined;
}

// Refuses a deadline that can't mean anything, the caller's defect.
function refuseUnlessTimeout(timeoutInMilliseconds: number | undefined): void {
    if(timeoutInMilliseconds !== undefined && (!Number.isFinite(timeoutInMilliseconds) || timeoutInMilliseconds < 0)) {
        throw new RangeError(
            `timeoutInMilliseconds must be a finite number no less than zero, not ${String(timeoutInMilliseconds)}`,
        );
    }
}

// Refuses a request that can't mean anything, the caller's defect.
function refuseUnlessUsableRequest(path: string, options: Http2RequestOptionsInterface): void {
    if(!path.startsWith('/') && path !== '*') {
        throw new TypeError(`a request's path starts with '/', and '${path}' does not`);
    }
    refuseUnlessTimeout(options.timeoutInMilliseconds);
    if(
        options.maximumBytes !== undefined &&
        (!Number.isSafeInteger(options.maximumBytes) || options.maximumBytes < 1)
    ) {
        throw new RangeError(`maximumBytes must be a positive whole number, not ${String(options.maximumBytes)}`);
    }
    for(const name of Object.keys(options.headers ?? {})) {
        if(name.startsWith(':')) {
            throw new TypeError(`the request writes its pseudo-headers itself, so '${name}' can't be given`);
        }
    }
}

// An answer's headers as Headers, its pseudo-headers left out and a header sent more than once appended each time.
function headersOf(answered: NodeHttp2.IncomingHttpHeaders): Headers {
    const headers = new Headers();
    for(const [name, value] of Object.entries(answered)) {
        if(name.startsWith(':') || value === undefined) {
            continue;
        }
        for(const each of typeof value === 'string' ? [value] : value) {
            headers.append(name, each);
        }
    }
    return headers;
}

/*
 * The socket a session runs over, made here as Node's own connect makes it, offering only HTTP/2 over TLS. It is made
 * here so close can end it: a session that has gone away gracefully, as after a `GOAWAY`, only ends its side of the
 * socket and waits for the server to end the other, which a server that never does leaves open.
 */
function socketTo(url: URL, tlsTrust: SocketTlsTrustInterface | undefined): NodeNet.Socket {
    // An IPv6 host is written in brackets in a URL, and connected to without them.
    const host = url.hostname.replace(/^\[(.*)\]$/u, '$1');
    const port = Number(url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : url.port);
    if(tlsTrust === undefined) {
        return NodeNet.connect({ host, port });
    }
    // A name is sent in the handshake, never an address, which TLS's server name can't hold; the trust's own
    // serverName, when given, takes its place.
    return NodeTls.connect({
        host,
        port,
        ALPNProtocols: ['h2'],
        ...(NodeNet.isIP(host) === 0 ? { servername: host } : {}),
        ...tlsTrust.connectionOptions,
    });
}

// The connection open over a session that has connected, which it owns from here, with the socket beneath it.
function connectionOver(
    session: NodeHttp2.ClientHttp2Session,
    socket: NodeNet.Socket,
    origin: string,
    connectOptions: Http2ConnectOptionsInterface,
): Http2ConnectionInterface {
    const goneSettled = Promise.withResolvers<Http2ConnectionGoneInterface>();
    const closed = Promise.withResolvers<undefined>();
    let goneWith: Http2ConnectionGoneInterface | undefined;

    function goneAs(gone: Http2ConnectionGoneInterface): void {
        if(goneWith !== undefined) {
            return;
        }
        goneWith = gone;
        connectOptions.stop?.removeEventListener('abort', closeHere);
        goneSettled.resolve(gone);
    }
    function closeHere(): void {
        goneAs({ gone: 'Stopped', message: `the connection to ${origin} was closed on this side`, code: undefined });
        session.destroy();
        socket.destroy();
    }

    session.on('goaway', function(errorCode: number) {
        const name = errorCodeName(errorCode);
        goneAs({ gone: 'GoAway', message: `${origin} went away: the server is going away (${name})`, code: name });
    });
    session.on('error', function(error: unknown) {
        const code = codeOf(error);
        goneAs({ gone: 'Failed', message: `the connection to ${origin} failed: ${socketCodeWords(code)}`, code });
    });
    session.once('close', function() {
        goneAs({ gone: 'Closed', message: `the connection to ${origin} closed`, code: undefined });
        closed.resolve(undefined);
    });
    connectOptions.stop?.addEventListener('abort', closeHere, { once: true });
    if(connectOptions.stop?.aborted === true) {
        closeHere();
    }

    function isGone(): boolean {
        return goneWith !== undefined || session.closed || session.destroyed;
    }

    // Why a request that has no answer yet can't have one over this connection, as a server not reached.
    function goneFailure(): HttpRequestFailureInterface {
        if(goneWith?.gone === 'Stopped') {
            return requestFailure('Stopped', origin, {});
        }
        return requestFailure('Unreachable', origin, {
            ...(goneWith?.code === undefined ? {} : { code: goneWith.code }),
            words: 'the connection has gone away',
        });
    }

    // The answer to a request sent on the stream, its body read whole, or why it can't be had.
    function answerOf(
        stream: NodeHttp2.ClientHttp2Stream,
        body: Uint8Array | undefined,
        options: Http2RequestOptionsInterface,
    ): Promise<HttpRequestBytesResultType> {
        return new Promise(function(resolve) {
            let status: number | undefined;
            let headers = new Headers();
            const pieces: Uint8Array[] = [];
            let byteCount = 0;
            let streamError: unknown;
            let settled = false;
            let timer: ReturnType<typeof setTimeout> | undefined;

            function settle(result: HttpRequestBytesResultType): void {
                if(settled) {
                    return;
                }
                settled = true;
                clearTimeout(timer);
                options.stop?.removeEventListener('abort', stopped);
                // A stream given up on is reset, so the server stops sending it and the connection carries on.
                if(result.outcome === 'Failure' && !stream.closed) {
                    stream.close(NodeHttp2.constants.NGHTTP2_CANCEL);
                }
                resolve(result);
            }
            function stopped(): void {
                settle(requestFailure('Stopped', origin, { status }));
            }
            // What the stream's end without its body's end means: this side's close, a connection gone, or a reset.
            function interrupted(): HttpRequestFailureInterface {
                if(goneWith?.gone === 'Stopped') {
                    return requestFailure('Stopped', origin, { status });
                }
                const code = codeOf(streamError);
                const resetWords = `the stream was reset (${errorCodeName(stream.rstCode ?? 0)})`;
                if(status === undefined) {
                    if(goneWith !== undefined) {
                        return goneFailure();
                    }
                    return requestFailure('Unreachable', origin, {
                        ...(code === undefined ? {} : { code }),
                        words: streamError === undefined ? resetWords : socketCodeWords(code),
                    });
                }
                return requestFailure('BodyInterrupted', origin, { status, ...(code === undefined ? {} : { code }) });
            }

            stream.on('response', function(answered) {
                status = Number(answered[':status']);
                headers = headersOf(answered);
                // A declared length past the bound refuses the body before any of it is read; a body that declares
                // less, or nothing, is still counted below, since a declared length is the server's word, not the body.
                const declaredLength = Number(headers.get('content-length') ?? Number.NaN);
                if(options.maximumBytes !== undefined && declaredLength > options.maximumBytes) {
                    settle(requestFailure('TooLarge', origin, { status, maximumBytes: options.maximumBytes }));
                }
            });
            stream.on('data', function(piece: Uint8Array) {
                byteCount += piece.length;
                if(options.maximumBytes !== undefined && byteCount > options.maximumBytes) {
                    settle(requestFailure('TooLarge', origin, { status, maximumBytes: options.maximumBytes }));
                    return;
                }
                pieces.push(piece);
            });
            stream.on('end', function() {
                if(status === undefined) {
                    settle(interrupted());
                    return;
                }
                settle({
                    outcome: 'Success',
                    bytes: concatenateBytes(pieces),
                    status,
                    ok: status >= 200 && status <= 299,
                    headers,
                });
            });
            // Heard for as long as the stream lives, so an error after the request is settled doesn't crash the process.
            stream.on('error', function(error: unknown) {
                streamError = error;
                settle(interrupted());
            });
            stream.on('close', function() {
                settle(interrupted());
            });
            options.stop?.addEventListener('abort', stopped, { once: true });
            if(options.timeoutInMilliseconds !== undefined) {
                timer = setTimeout(function() {
                    settle(requestFailure('TimedOut', origin, { status }));
                }, options.timeoutInMilliseconds);
            }
            if(body !== undefined) {
                stream.end(body);
            }
        });
    }

    // Asks, and reads the whole body as bytes, refusing it past maximumBytes when one is given.
    async function requestBytes(
        path: string,
        options: Http2RequestOptionsInterface = {},
    ): Promise<HttpRequestBytesResultType> {
        refuseUnlessUsableRequest(path, options);
        const body = typeof options.body === 'string' ? utf8ToBytes(options.body) : options.body;
        if(options.stop?.aborted === true) {
            return requestFailure('Stopped', origin, {});
        }
        if(isGone()) {
            return goneFailure();
        }
        let stream: NodeHttp2.ClientHttp2Stream;
        try {
            stream = session.request(
                { ...options.headers, ':method': options.method ?? 'GET', ':path': path },
                { endStream: body === undefined },
            );
        }
        catch(error) {
            // A session closing between the check above and the request refuses the stream; anything else Node
            // throws here is a request it can't send, as a header it refuses, the caller's defect.
            rethrowIfBug(error);
            if(!sessionGoneCodes.has(codeOf(error) ?? '')) {
                throw error;
            }
            return goneFailure();
        }
        // Awaited here so a refusal above rejects, as a caller awaiting the request expects, rather than throws.
        const answered = await answerOf(stream, body, options);
        return answered;
    }

    return {
        origin,
        requestText: async function(path, options = {}) {
            const answered = await requestBytes(path, options);
            if(answered.outcome === 'Failure') {
                return answered;
            }
            // Decoded as requestText decodes: UTF-8, a leading byte order mark dropped, a bad sequence replaced.
            return {
                outcome: 'Success',
                text: bytesToUtf8(answered.bytes),
                status: answered.status,
                ok: answered.ok,
                headers: answered.headers,
            };
        },
        requestBytes,
        isGone,
        gone: goneSettled.promise,
        close: async function() {
            // Closed even once gone, so a socket a graceful close left waiting on the server ends now.
            closeHere();
            await closed.promise;
        },
    };
}

/*
 * Opens a session to the URL's origin, over TLS trusting as tlsTrust says when it is given, answering the connection
 * once it is open, or why it isn't.
 */
function openSession(
    url: URL,
    tlsTrust: SocketTlsTrustInterface | undefined,
    options: Http2ConnectOptionsInterface,
): Promise<Http2ConnectResultType> {
    const target = url.origin;
    const socket = socketTo(url, tlsTrust);
    const session = NodeHttp2.connect(target, {
        createConnection: function() {
            return socket;
        },
    });
    return new Promise(function(resolve) {
        let timer: ReturnType<typeof setTimeout> | undefined;

        function settle(result: Http2ConnectResultType): void {
            clearTimeout(timer);
            options.stop?.removeEventListener('abort', stopped);
            session.off('connect', connected);
            session.off('error', failed);
            if(result.outcome === 'Failure') {
                session.on('error', function() {
                    // A session given up on can still say an error on its way down, heard so that it does not crash
                    // this process, since the failure is answered already.
                });
                session.destroy();
                socket.destroy();
            }
            resolve(result);
        }
        function connected(): void {
            /*
             * A pin is checked once the handshake is done, before any request can be asked over the session; the
             * session's own opening, its preface and settings, has gone to the server by then and carries nothing of
             * the caller's.
             */
            if(tlsTrust !== undefined && socket instanceof NodeTls.TLSSocket) {
                const untrustedWords = tlsTrust.untrustedWords(socket);
                if(untrustedWords !== undefined) {
                    settle(requestFailure('Unreachable', target, { words: untrustedWords }));
                    return;
                }
            }
            settle({ outcome: 'Success', connection: connectionOver(session, socket, target, options) });
        }
        function failed(error: unknown): void {
            const code = codeOf(error);
            settle(
                requestFailure('Unreachable', target, {
                    ...(code === undefined ? {} : { code }),
                    words: socketCodeWords(code),
                }),
            );
        }
        function stopped(): void {
            settle(requestFailure('Stopped', target, {}));
        }

        session.once('connect', connected);
        session.once('error', failed);
        options.stop?.addEventListener('abort', stopped, { once: true });
        if(options.timeoutInMilliseconds !== undefined) {
            timer = setTimeout(function() {
                settle(requestFailure('TimedOut', target, {}));
            }, options.timeoutInMilliseconds);
        }
    });
}

async function connect(
    origin: string | URL,
    options: Http2ConnectOptionsInterface = {},
): Promise<Http2ConnectResultType> {
    const parsed = parseUrl(typeof origin === 'string' ? origin : origin.href);
    if(parsed.outcome === 'Failure' || (parsed.url.protocol !== 'http:' && parsed.url.protocol !== 'https:')) {
        return requestFailure('InvalidUrl', origin, {});
    }
    const target = parsed.url.origin;
    refuseUnlessTimeout(options.timeoutInMilliseconds);
    if(options.tls !== undefined && parsed.url.protocol !== 'https:') {
        throw new TypeError(`tls is for an https origin, and ${target} is not one`);
    }
    // Built before connecting, so trust that can't mean anything throws with nothing open.
    const tlsTrust = parsed.url.protocol === 'https:' ? socketTlsTrust(options.tls ?? {}) : undefined;
    if(options.stop?.aborted === true) {
        return requestFailure('Stopped', target, {});
    }
    // Awaited here so a refusal above rejects, as a caller awaiting the connect expects, rather than throws.
    const connected = await openSession(parsed.url, tlsTrust, options);
    return connected;
}

export const Http2Client: Http2ClientInterface = {
    connect,
};
