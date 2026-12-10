/*
 * Holding one HTTP/2 connection to an origin and asking many requests over it, as a push service, which counts each new
 * connection against its caller and wants one kept open, needs. fetch opens and pools its own connections and can't be
 * told to keep one, and Node's own client says everything with events: a session's 'error' that crashes the process
 * when no one listens, a stream's 'response', 'data', 'end' and 'close', and a `GOAWAY` after which a session takes no
 * new stream.
 *
 * Http2Client.connect answers a connection once its TLS handshake is done, within a deadline and under a stop. Each
 * request on it answers Http.requestText's shape (HttpRequest.ts), its kinds and its words, with a deadline, a stop and
 * maximumBytes of its own, so a caller branches on it as on any other request. The connection says when it has gone
 * away, by the server's `GOAWAY`, a close, a failure or this side's own close, so its caller knows to connect again;
 * a request asked of a connection gone answers Unreachable at once.
 *
 * The HTTP/2 client is a capability. `Http2Client` is what code calls: each connect asks currentHttp2Client(), the
 * client runWithHttp2Client handed the work, or the entered environment's (see environment/Environment.ts),
 * Http2ClientNativeAdapter (Http2ClientNativeAdapter.ts) in Node's, over node:http2, outside every run, so code that
 * pushes runs against a client of a test's making without one call site changing. An Http2Client adapter only opens
 * the world's session, starts a stream on it and hands over the answer's head and body, saying a failure in the world's
 * own names. What is the same in every world is built here once: the URL, every refusal and the pin's check, each deadline, timed on
 * the clock in effect (Clock.ts), and each stop, the answer's bound by its declared length and by counting, the gone
 * bookkeeping and close, and the kinds and words a failure is said in.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { socketCodeWords } from '@nexus/source/protocols/SocketFailure';
import {
    type SocketTlsHandshakeInterface,
    type SocketTlsOptionsInterface,
    socketTlsTrust,
    socketTlsUntrustedWords,
} from '@nexus/source/protocols/SocketTls';
import { parseUrl } from '@nexus/source/protocols/Url';
import type { HttpMethodKindType } from '@nexus/source/protocols/http/HttpMethod';
import {
    type HttpRequestBytesResultType,
    type HttpRequestFailureInterface,
    type HttpRequestTextResultType,
    requestFailure,
} from '@nexus/source/protocols/http/HttpRequest';
import type { ByteStreamFailureInterface, ByteStreamReaderInterface } from '@nexus/source/streams/ByteStream';
import { currentClock } from '@nexus/source/time/Clock';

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
     * not a failure, as for Http.requestText.
     *
     * @example
     * const answer = await connection.requestText(`/3/device/${deviceToken}`, { method: 'POST', body: payload });
     * if(answer.outcome === 'Failure') return answer;
     */
    readonly requestText: (path: string, options?: Http2RequestOptionsInterface) => Promise<HttpRequestTextResultType>;
    // Asks as Http.requestText does, and reads the whole body as bytes.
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

/*
 * What a world says when a session can't be opened or a stream ends before its answer: its own name for why, as Node
 * spells it (`ECONNREFUSED`, `DEPTH_ZERO_SELF_SIGNED_CERT`), which Http2Client says in its words, or undefined when it
 * gave none, and its own words for it, said only then.
 */
export interface Http2ClientAdapterFailureInterface {
    readonly outcome: 'Failure';
    readonly code: string | undefined;
    readonly message: string;
}

// A world's answer to a call: a success carrying the call's own fields, or the world's failure.
export type Http2ClientAdapterResultType<Fields extends object = object> =
    ({ readonly outcome: 'Success' } & Fields) | Http2ClientAdapterFailureInterface;

// How a session went away on the world's side; this side's own close is Http2Client's to say.
export interface Http2ClientAdapterGoneInterface {
    readonly gone: Exclude<Http2ConnectionGoneKindType, 'Stopped'>;
    // The HTTP/2 error code a `GOAWAY` carried, by the name RFC 9113 gives it, or the world's code for a failure.
    readonly code: string | undefined;
}

// How a world opens a session, every refusal already passed by Http2Client.
export interface Http2ClientAdapterOpenOptionsInterface {
    /*
     * What an https origin's TLS handshake is told, so it checks the server's certificate as the caller asked; undefined
     * for an http origin, spoken to over HTTP/2 from its first byte. A pin is no part of it: Http2Client checks one
     * against the session's peerCertificateSha256 once it is open.
     */
    readonly trust: SocketTlsHandshakeInterface | undefined;
    // Aborted when Http2Client gives up connecting, by its deadline or its stop; the world then closes what it opened.
    readonly signal: AbortSignal;
    // Told each way the session goes away once it is open, as it comes; Http2Client keeps the first.
    readonly onGone: (gone: Http2ClientAdapterGoneInterface) => void;
}

// The head of an answer: its status, and its headers with the pseudo-headers left out.
export type Http2ClientAdapterHeadResultType = Http2ClientAdapterResultType<{
    readonly status: number;
    readonly headers: Headers;
}>;

// A request started on a session: its answer, as it comes.
export interface Http2ClientAdapterStreamInterface {
    // Settles once the answer's head has come, or with why the stream ended before one did.
    readonly head: Promise<Http2ClientAdapterHeadResultType>;
    // The answer's body, read once its head has come; closed answers how it ended, its failure in the world's code.
    readonly body: ByteStreamReaderInterface;
    // Resets the stream, so the server stops sending it and the session carries on. A stream already closed is left.
    readonly cancel: () => void;
}

// A session a world has opened, which Http2Client owns from then until it destroys it.
export interface Http2ClientAdapterSessionInterface {
    // The SHA-256 fingerprint of the certificate the server showed, in hexadecimal; undefined in cleartext, or when it
    // showed none.
    readonly peerCertificateSha256: string | undefined;
    /*
     * Starts a request: its headers, the pseudo-headers among them, and its body, sent whole, or none. Answers the
     * stream, or why the session takes no new one, as a session closing or gone. A request the world can't send, as a
     * header it refuses, is the caller's defect, and the world throws it.
     */
    readonly request: (
        headers: Readonly<Record<string, string>>,
        body: Uint8Array | undefined,
    ) => Http2ClientAdapterResultType<{ readonly stream: Http2ClientAdapterStreamInterface }>;
    // Closes the session and the connection under it at once, answering once they have closed. Http2Client calls it
    // once.
    readonly destroy: () => Promise<void>;
}

/*
 * What a world provides for HTTP/2: a session open to the origin, trusting its server as trust says, or the world's
 * own name for why it couldn't be. HTTP/2 itself, its framing, header compression and flow control, and the connection
 * it runs over are the world's; the refusals, the pin's check, every deadline and stop, the answer's bound, the gone bookkeeping and
 * the words a failure is said in are Http2Client's own, the same in every world.
 */
export interface Http2ClientAdapterInterface {
    readonly openSession: (
        origin: URL,
        options: Http2ClientAdapterOpenOptionsInterface,
    ) => Promise<Http2ClientAdapterResultType<{ readonly session: Http2ClientAdapterSessionInterface }>>;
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

// What a world's failure is said in after a colon: its code's words, or the world's own words when it gave no code.
function failureWords(failure: { readonly code: string | undefined; readonly message: string }): string {
    return failure.code === undefined ? failure.message : socketCodeWords(failure.code);
}

// A wait for whichever comes first, the deadline or the stop, until it is ended.
interface Http2DeadlineInterface {
    // Settles with which came first, and never when the wait is ended before either.
    readonly reached: Promise<'TimedOut' | 'Stopped'>;
    // Ends the wait, cancelling the deadline's timer and letting go of the stop.
    readonly end: () => void;
}

/*
 * Waits for the deadline and the stop given, either absent for none. The deadline is timed on the clock in effect, so
 * a manual clock moves it; the stop is one not aborted yet, since its caller answered Stopped already for one that was.
 */
function deadlineAndStop(
    timeoutInMilliseconds: number | undefined,
    stop: AbortSignal | undefined,
): Http2DeadlineInterface {
    const reached = Promise.withResolvers<'TimedOut' | 'Stopped'>();
    const timer =
        timeoutInMilliseconds === undefined
            ? undefined
            : currentClock().schedule(function() {
                  end();
                  reached.resolve('TimedOut');
              }, timeoutInMilliseconds);
    function stopped(): void {
        end();
        reached.resolve('Stopped');
    }
    function end(): void {
        timer?.cancel();
        stop?.removeEventListener('abort', stopped);
    }
    stop?.addEventListener('abort', stopped, { once: true });
    return { reached: reached.promise, end };
}

/*
 * A connection's two sides, sharing what its world has told: the hearing a session's opening hands the world, so a
 * session gone the moment it opens is heard, and the connection built over the session once it is open.
 */
function http2ConnectionSides(origin: string): {
    readonly onGone: (gone: Http2ClientAdapterGoneInterface) => void;
    readonly connectionOver: (
        session: Http2ClientAdapterSessionInterface,
        stop: AbortSignal | undefined,
    ) => Http2ConnectionInterface;
} {
    const goneSettled = Promise.withResolvers<Http2ConnectionGoneInterface>();
    let goneWith: Http2ConnectionGoneInterface | undefined;

    function goneAs(gone: Http2ConnectionGoneInterface): void {
        if(goneWith !== undefined) {
            return;
        }
        goneWith = gone;
        goneSettled.resolve(gone);
    }

    function onGone(gone: Http2ClientAdapterGoneInterface): void {
        if(gone.gone === 'GoAway') {
            goneAs({
                gone: 'GoAway',
                message: `${origin} went away: the server is going away (${String(gone.code)})`,
                code: gone.code,
            });
            return;
        }
        if(gone.gone === 'Failed') {
            goneAs({
                gone: 'Failed',
                message: `the connection to ${origin} failed: ${socketCodeWords(gone.code)}`,
                code: gone.code,
            });
            return;
        }
        goneAs({ gone: 'Closed', message: `the connection to ${origin} closed`, code: undefined });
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

    // What a stream's end before its answer's end means: this side's close, a connection gone, or the stream's own.
    function interrupted(
        status: number | undefined,
        failure: Http2ClientAdapterFailureInterface | ByteStreamFailureInterface,
    ): HttpRequestFailureInterface {
        if(goneWith?.gone === 'Stopped') {
            return requestFailure('Stopped', origin, { status });
        }
        if(status === undefined) {
            if(goneWith !== undefined) {
                return goneFailure();
            }
            return requestFailure('Unreachable', origin, {
                ...(failure.code === undefined ? {} : { code: failure.code }),
                words: failureWords(failure),
            });
        }
        return requestFailure('BodyInterrupted', origin, {
            status,
            ...(failure.code === undefined ? {} : { code: failure.code }),
        });
    }

    // The answer a stream carries, its body read whole and bounded by maximumBytes, telling its status once it comes.
    async function answerRead(
        stream: Http2ClientAdapterStreamInterface,
        maximumBytes: number | undefined,
        onStatus: (status: number) => void,
    ): Promise<HttpRequestBytesResultType> {
        const head = await stream.head;
        if(head.outcome === 'Failure') {
            return interrupted(undefined, head);
        }
        onStatus(head.status);
        // A declared length past the bound refuses the body before any of it is read; a body that declares less, or
        // nothing, is still counted below, since a declared length is the server's word, not the body.
        const declaredLength = Number(head.headers.get('content-length') ?? Number.NaN);
        if(maximumBytes !== undefined && declaredLength > maximumBytes) {
            return requestFailure('TooLarge', origin, { status: head.status, maximumBytes });
        }
        const pieces: Uint8Array[] = [];
        let byteCount = 0;
        for await(const piece of stream.body.pieces()) {
            byteCount += piece.length;
            if(maximumBytes !== undefined && byteCount > maximumBytes) {
                return requestFailure('TooLarge', origin, { status: head.status, maximumBytes });
            }
            pieces.push(piece);
        }
        const closed = await stream.body.closed;
        if(closed.outcome === 'Failure') {
            return interrupted(head.status, closed);
        }
        return {
            outcome: 'Success',
            bytes: concatenateBytes(pieces),
            status: head.status,
            ok: head.status >= 200 && head.status <= 299,
            headers: head.headers,
        };
    }

    function connectionOver(
        session: Http2ClientAdapterSessionInterface,
        stop: AbortSignal | undefined,
    ): Http2ConnectionInterface {
        let closing: Promise<void> | undefined;

        function closeHere(): Promise<void> {
            goneAs({
                gone: 'Stopped',
                message: `the connection to ${origin} was closed on this side`,
                code: undefined,
            });
            // Destroyed even once gone, so a connection a graceful close left waiting on the server ends now.
            closing ??= session.destroy();
            return closing;
        }
        function stopped(): void {
            void closeHere();
        }

        // The connect's stop closes the connection once open, and is let go once the connection has gone.
        stop?.addEventListener('abort', stopped, { once: true });
        void goneSettled.promise.then(function() {
            stop?.removeEventListener('abort', stopped);
        });
        if(stop?.aborted === true) {
            stopped();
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
            if(goneWith !== undefined) {
                return goneFailure();
            }
            const started = session.request(
                { ...options.headers, ':method': options.method ?? 'GET', ':path': path },
                body,
            );
            if(started.outcome === 'Failure') {
                return goneFailure();
            }
            let status: number | undefined;
            const deadline = deadlineAndStop(options.timeoutInMilliseconds, options.stop);
            const first = await Promise.race([
                answerRead(started.stream, options.maximumBytes, function(answered) {
                    status = answered;
                }),
                deadline.reached,
            ]);
            deadline.end();
            if(typeof first === 'string') {
                started.stream.cancel();
                return requestFailure(first, origin, { status });
            }
            // A stream given up on is reset, so the server stops sending it and the connection carries on.
            if(first.outcome === 'Failure') {
                started.stream.cancel();
            }
            return first;
        }

        return {
            origin,
            requestText: async function(path, options = {}) {
                const answered = await requestBytes(path, options);
                if(answered.outcome === 'Failure') {
                    return answered;
                }
                // Decoded as Http.requestText decodes: UTF-8, a leading byte order mark dropped, a bad sequence replaced.
                return {
                    outcome: 'Success',
                    text: bytesToUtf8(answered.bytes),
                    status: answered.status,
                    ok: answered.ok,
                    headers: answered.headers,
                };
            },
            requestBytes,
            isGone: function() {
                return goneWith !== undefined;
            },
            gone: goneSettled.promise,
            close: closeHere,
        };
    }

    return { onGone, connectionOver };
}

const http2Clients = defineCapability<Http2ClientAdapterInterface>('Http2Client', function(environment) {
    return environment.http2Client;
});

// The HTTP/2 client this work was handed, the innermost when runs are nested, or the entered environment's outside
// every run.
export function currentHttp2Client(): Http2ClientAdapterInterface {
    return http2Clients.currentAdapter();
}

// Runs work, and everything it awaits or schedules, against client, answering what work answers.
export function runWithHttp2Client<Result>(client: Http2ClientAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ http2Client: client }, work);
}

/**
 * Connects to the origin, an https URL, or an http one spoken to over HTTP/2 from its first byte, through the HTTP/2
 * client in effect, and answers the connection once it is open; a URL's path is left out. Fails as Http.requestText
 * does before an answer begins: InvalidUrl, Unreachable (an untrusted certificate among its codes, and a certificate
 * not the one pinned, which has no code, in its message), TimedOut and Stopped.
 *
 * @example
 * const connected = await Http2Client.connect('https://api.push.apple.com', { timeoutInMilliseconds: 10_000 });
 * if(connected.outcome === 'Failure') return connected;
 * testContext.afterTest(connected.connection.close);
 */
async function http2Connect(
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
    const trust = parsed.url.protocol === 'https:' ? socketTlsTrust(options.tls ?? {}) : undefined;
    if(options.stop?.aborted === true) {
        return requestFailure('Stopped', target, {});
    }
    const sides = http2ConnectionSides(target);
    const givingUp = new AbortController();
    const opening = currentHttp2Client().openSession(new URL(target), {
        trust:
            trust === undefined
                ? undefined
                : {
                      serverName: trust.serverName,
                      certificateAuthorities: trust.certificateAuthorities,
                      checksCertificate: trust.checksCertificate,
                  },
        signal: givingUp.signal,
        onGone: sides.onGone,
    });
    const deadline = deadlineAndStop(options.timeoutInMilliseconds, options.stop);
    const first = await Promise.race([opening, deadline.reached]);
    deadline.end();
    if(typeof first === 'string') {
        givingUp.abort();
        // A session the world opened just as connecting was given up on is destroyed, since no one holds it.
        void opening.then(function(late) {
            if(late.outcome === 'Success') {
                void late.session.destroy();
            }
        });
        return requestFailure(first, target, {});
    }
    if(first.outcome === 'Failure') {
        return requestFailure('Unreachable', target, {
            ...(first.code === undefined ? {} : { code: first.code }),
            words: failureWords(first),
        });
    }
    /*
     * A pin is checked once the handshake is done, before any request can be asked over the session; the session's own
     * opening, its preface and settings, has gone to the server by then and carries nothing of the caller's.
     */
    const untrustedWords =
        trust === undefined ? undefined : socketTlsUntrustedWords(trust, first.session.peerCertificateSha256);
    if(untrustedWords !== undefined) {
        await first.session.destroy();
        return requestFailure('Unreachable', target, { words: untrustedWords });
    }
    return { outcome: 'Success', connection: sides.connectionOver(first.session, options.stop) };
}

// Http2Client as callers reach it: connecting, and the connection's requests, deadlines and gone, built over the HTTP/2
// client in effect.
export interface Http2ClientInterface {
    readonly connect: typeof http2Connect;
}

// Http2Client as callers reach it: each connect goes to the HTTP/2 client in effect.
export const Http2Client: Http2ClientInterface = {
    connect: http2Connect,
};
