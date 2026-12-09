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
 * The HTTP/2 client is a capability. `Http2Client` is a door: each connect asks currentHttp2Client(), the client
 * runWithHttp2Client handed the work, or the entered environment's (see environment/Environment.ts), NativeHttp2Client
 * (NativeHttp2Client.ts) in Node's, over node:http2, outside every run,
 * so code that pushes runs against a client of a test's making without one call site changing.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import type { HttpMethodKindType } from '@nexus/source/protocols/http/HttpMethod';
import type {
    HttpRequestBytesResultType,
    HttpRequestFailureInterface,
    HttpRequestTextResultType,
} from '@nexus/source/protocols/http/HttpRequest';
// The native default, which stays until every entry enters an environment (#4pqzaac).
import { NativeHttp2Client } from '@nexus/source/protocols/http/NativeHttp2Client';
import type { SocketTlsOptionsInterface } from '@nexus/source/protocols/socket/SocketTls';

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

const http2Clients = defineCapability<Http2ClientInterface>(
    'Http2Client',
    function(environment) {
        return environment.http2Client;
    },
    // The native default stays until every entry enters an environment (#4pqzaac).
    function() {
        return NativeHttp2Client;
    },
);

// The HTTP/2 client this work was handed, the innermost when runs are nested, or the entered environment's outside
// every run.
export function currentHttp2Client(): Http2ClientInterface {
    return http2Clients.current();
}

// Runs work, and everything it awaits or schedules, against client, answering what work answers.
export function runWithHttp2Client<Result>(client: Http2ClientInterface, work: () => Result): Result {
    return runWithEnvironment({ http2Client: client }, work);
}

// The door: each connect goes to the HTTP/2 client in effect.
export const Http2Client: Http2ClientInterface = {
    connect: function(origin, options) {
        return currentHttp2Client().connect(origin, options);
    },
};
