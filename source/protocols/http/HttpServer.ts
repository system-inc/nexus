/*
 * Serving HTTP from this process: a test's fake of a service, or a small local server, started and closed by its caller,
 * whose handler is handed each request whole and answers a value. Node's own server hands a handler two streams, the
 * request to read and the response to write, so every test server wrote its own body loop and its own writeHead, and
 * closing one left a keep-alive connection holding the process open. Here the request's body is read before the
 * handler is called, the handler answers a status, headers and a body, and close closes every connection, so nothing
 * is left listening once it answers. A server's failures to listen are Socket's (SocketFailure.ts), since listening is
 * a socket's.
 *
 * Serving is a capability. `HttpServer` is what code calls: each serve asks currentHttpServer(), the server
 * runWithHttpServer handed the work, or the entered environment's (see environment/Environment.ts), HttpServerNativeAdapter
 * (HttpServerNativeAdapter.ts) in Node's, over node:http and node:https, outside every run, so code that serves runs
 * against a server of a test's making without one call site changing. An HttpServer adapter does only what a world
 * must: listen, read each request's head and write each answer's in HTTP/1.1, over TLS when told, keep a connection
 * alive between requests, and hand over a connection asking to change protocol as a byte stream (ByteStream.ts). What
 * is the same in every world is built here once: the refusals, the body read whole and its bound, the request as the
 * handler is handed it, the answer's length or its stream and `HEAD`'s, the handler's throw answered 500 and reported,
 * the upgraded connections (SocketConnection.ts) and closing them, and the kinds and words a failure is said in.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { reportIfBug } from '@nexus/source/errors/BugReport';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { Log } from '@nexus/source/log/Log';
import type {
    SocketAdapterFailureInterface,
    SocketAdapterResultType,
    SocketAdapterStreamInterface,
} from '@nexus/source/protocols/Socket';
import {
    openSocketConnection,
    type SocketConnectionInterface,
    type SocketNetworkAddressInterface,
} from '@nexus/source/protocols/SocketConnection';
import { socketAddressWords, socketFailureOfCode, type SocketResultType } from '@nexus/source/protocols/SocketFailure';
import { parseUrl } from '@nexus/source/protocols/Url';
import type {
    ByteStreamReaderInterface,
    ByteStreamResultType,
    ByteStreamWriterInterface,
} from '@nexus/source/streams/ByteStream';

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

// An answer's headers, a header sent more than once as a list.
export type HttpServerHeadersType = Readonly<Record<string, string | readonly string[]>>;

// What a handler answers: a status, its headers, and a body.
export interface HttpServerAnswerInterface {
    readonly status: number;
    readonly headers?: HttpServerHeadersType;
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

// The certificate and private key a server serves HTTPS with, as PEM text.
export interface HttpServerTlsInterface {
    readonly certificate: string;
    readonly key: string;
}

export interface HttpServerOptionsInterface {
    // Maximum idle lifetime of a keep-alive connection after an answer.
    readonly keepAliveTimeoutInMilliseconds?: number;
    /*
     * Where the server writes what it has no caller to tell: a handler's throw, and a failure of the server's own once
     * listening. The log in effect, at its error level, unless given.
     */
    readonly writeFailure?: (text: string) => void;
    // The longest request body to read, in bytes; a longer one answers 413 without reaching the handler. 16 MiB unless
    // given.
    readonly maximumRequestBytes?: number;
    // Serves HTTPS with this certificate and private key rather than HTTP.
    readonly tls?: HttpServerTlsInterface;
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

// A request's head as a world read it: its method, its target as sent, and its headers in the order they came.
export interface HttpServerAdapterRequestInterface {
    readonly method: string;
    readonly target: string;
    readonly headers: readonly (readonly [name: string, value: string])[];
}

/*
 * One request and its answer, which HttpServer owns from the moment it is handed over: the request's head, its body as
 * a byte stream, and a way to answer.
 */
export interface HttpServerAdapterExchangeInterface {
    readonly request: HttpServerAdapterRequestInterface;
    // The request's body, read by HttpServer; its closed answers a failure when the client went before the body's end.
    readonly body: ByteStreamReaderInterface;
    /*
     * Writes the answer's status line and headers, as given, and answers the writer its body goes through, which
     * HttpServer ends when the body is done. A world writing a body it was told the length of keeps to that length,
     * and one answering `HEAD` sends no body. HttpServer calls it once; a status or header the protocol can't carry is a
     * bug, and the world throws it, so nothing has been sent.
     */
    readonly respond: (status: number, headers: HttpServerHeadersType) => ByteStreamWriterInterface;
    // Cuts the exchange's connection at once, as an answer that fails after its head was sent needs.
    readonly destroy: () => void;
    // Settles once the exchange is over: its answer sent whole, or its connection closed first, as a client gone.
    readonly closed: Promise<void>;
}

// A request asking to change protocol, and the connection it came on, the bytes after its head unread on the stream.
export interface HttpServerAdapterUpgradeInterface {
    readonly request: HttpServerAdapterRequestInterface;
    readonly stream: SocketAdapterStreamInterface;
}

export interface HttpServerAdapterListenOptionsInterface {
    // Serves HTTPS with this certificate and key; undefined is plain HTTP.
    readonly tls: HttpServerTlsInterface | undefined;
    // How long a connection is kept alive with no request after an answer; undefined is the world's own.
    readonly keepAliveTimeoutInMilliseconds: number | undefined;
}

// How a world tells HttpServer what happens to a server it has opened, each as it comes, from the listen until it
// closes.
export interface HttpServerAdapterHearingInterface {
    // Each request, with its answer to write.
    readonly eachExchange: (exchange: HttpServerAdapterExchangeInterface) => void;
    // Each request with an Upgrade header, its connection handed over. Undefined, such a request is an exchange as any
    // other.
    readonly eachUpgrade: ((upgrade: HttpServerAdapterUpgradeInterface) => void) | undefined;
    // A failure of the server's own once listening, which leaves it listening.
    readonly onFailure: (failure: SocketAdapterFailureInterface) => void;
}

// A server a world has opened, which HttpServer owns from the listen until it closes it.
export interface HttpServerAdapterListenerInterface {
    // The address and port bound, the port taken when 0 was asked for.
    readonly address: SocketNetworkAddressInterface;
    /*
     * Stops taking connections, closes every connection it still holds, kept alive or mid-request, and answers once the
     * server has closed. A connection handed over by an upgrade is HttpServer's, which closes it as it calls this.
     * HttpServer calls it once.
     */
    readonly close: () => Promise<void>;
}

/*
 * What a world provides for serving HTTP: a server listening at an address, handing over each request and each
 * connection asking to change protocol, or the world's own name for why it couldn't listen, as `EADDRINUSE`. It speaks
 * HTTP/1.1 and nothing more; the refusals, the body's bound, the handler and its throw, the answer's length, `HEAD`, the
 * upgraded connections and the words a failure is said in are HttpServer's own, the same in every world. A bad
 * argument is still a bug, and a world throws it.
 */
export interface HttpServerAdapterInterface {
    readonly listen: (
        address: { readonly host: string; readonly port: number },
        options: HttpServerAdapterListenOptionsInterface,
        hearing: HttpServerAdapterHearingInterface,
    ) => Promise<SocketAdapterResultType<{ readonly listener: HttpServerAdapterListenerInterface }>>;
}

const httpServers = defineCapability<HttpServerAdapterInterface>('HttpServer', function(environment) {
    return environment.httpServer;
});

// The server this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentHttpServer(): HttpServerAdapterInterface {
    return httpServers.currentAdapter();
}

// Runs work, and everything it awaits or schedules, against server, answering what work answers.
export function runWithHttpServer<Result>(server: HttpServerAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ httpServer: server }, work);
}

const defaultMaximumRequestBytes = 16_777_216;

// The loopback host serveOnLoopback listens on.
const loopbackHost = '127.0.0.1';

// Where a server writes what it has no caller to tell, unless its options say otherwise.
function writeFailureToLog(text: string): void {
    Log.error(text);
}

// The answer for a write met after the exchange was over, as a client gone mid-answer leaves it.
const exchangeOverResult: ByteStreamResultType = {
    outcome: 'Failure',
    failure: 'Closed',
    message: 'the exchange is over',
    code: undefined,
};

// A request's body read whole, or why it wasn't: longer than allowed, or the client gone before its end. Leaving the
// pieces early lets the rest of a body too long go unread.
async function readRequestBody(
    body: ByteStreamReaderInterface,
    maximumRequestBytes: number,
): Promise<Uint8Array<ArrayBuffer> | 'TooLarge' | 'Gone'> {
    const pieces: Uint8Array[] = [];
    let byteCount = 0;
    for await(const piece of body.pieces()) {
        byteCount += piece.length;
        if(byteCount > maximumRequestBytes) {
            return 'TooLarge';
        }
        pieces.push(piece);
    }
    const closed = await body.closed;
    return closed.outcome === 'Success' ? concatenateBytes(pieces) : 'Gone';
}

// The request as the handler is handed it.
function requestOf(
    request: HttpServerAdapterRequestInterface,
    body: Uint8Array<ArrayBuffer>,
): HttpServerRequestInterface {
    // A base for the target's path, which is never sent anywhere.
    const parsed = parseUrl(request.target, 'http://loopback');
    const headers = new Headers();
    for(const [name, value] of request.headers) {
        headers.append(name, value);
    }
    return {
        method: request.method,
        target: request.target,
        path: parsed.outcome === 'Success' && request.target.startsWith('/') ? parsed.url.pathname : request.target,
        query: parsed.outcome === 'Success' ? parsed.url.searchParams : new URLSearchParams(),
        headers,
        body,
        text: bytesToUtf8(body),
    };
}

// Refuses a status no status line can carry, the handler's defect.
function refuseUnlessStatus(status: number): void {
    if(!Number.isSafeInteger(status) || status < 100 || status > 999) {
        throw new RangeError(`an answer's status must be a whole number from 100 to 999, not ${String(status)}`);
    }
}

// What an answer knows of its exchange's end, which a world says as it comes: whether it is over yet, and a promise
// answering exchangeOverResult once it is, for a write or an end to stop waiting on a client gone.
interface ExchangeEndInterface {
    readonly isOver: () => boolean;
    readonly over: Promise<ByteStreamResultType>;
}

function exchangeEndOf(exchange: HttpServerAdapterExchangeInterface): ExchangeEndInterface {
    let isOver = false;
    const over = exchange.closed.then(function() {
        isOver = true;
        return exchangeOverResult;
    });
    return {
        isOver: function() {
            return isOver;
        },
        over,
    };
}

/*
 * Cuts the exchange's connection when a write or an end of its answer failed while the exchange lasted: the answer is
 * cut short, so its connection must not be kept alive for a next request whose client would read the rest of this
 * answer as its own. The exchange over first means the client left, and its connection with it, so there is nothing
 * left to cut.
 */
function cutIfCutShort(exchange: HttpServerAdapterExchangeInterface, result: ByteStreamResultType): void {
    if(result.outcome === 'Failure' && result !== exchangeOverResult) {
        exchange.destroy();
    }
}

// Ends an answer's body, waited on only as long as the exchange lasts, since a world ends a body whose connection has
// closed without ever saying so.
async function endBody(
    exchange: HttpServerAdapterExchangeInterface,
    writer: ByteStreamWriterInterface,
    exchangeEnd: ExchangeEndInterface,
): Promise<void> {
    if(exchangeEnd.isOver()) {
        return;
    }
    cutIfCutShort(exchange, await Promise.race([writer.end(), exchangeEnd.over]));
}

/*
 * Sends a streamed body, a piece at a time as the client takes them, and ends it. A client gone mid-answer stops the
 * stream, cancelling it, since no one is left to read it; what the stream itself throws goes on up.
 */
async function sendStreamedBody(
    exchange: HttpServerAdapterExchangeInterface,
    writer: ByteStreamWriterInterface,
    body: ReadableStream<Uint8Array>,
    exchangeEnd: ExchangeEndInterface,
): Promise<void> {
    const reader = body.getReader();
    function cancel(): Promise<void> {
        return reader.cancel().catch(function() {
            // A failing body has already failed its pending read.
        });
    }
    let reading = true;
    // A read waiting on a body that is slow to come, as a stream of events, ends when the client goes.
    void exchangeEnd.over.then(function() {
        if(reading) {
            void cancel();
        }
    });
    try {
        for(;;) {
            const piece = await reader.read();
            if(piece.done || exchangeEnd.isOver()) {
                break;
            }
            const written = await Promise.race([writer.write(piece.value), exchangeEnd.over]);
            if(written.outcome === 'Failure') {
                cutIfCutShort(exchange, written);
                await cancel();
                return;
            }
        }
    }
    finally {
        reading = false;
        reader.releaseLock();
    }
    await endBody(exchange, writer, exchangeEnd);
}

/*
 * Writes an answer: its headers, its body's length unless the handler said otherwise or streams it, so a client reads a
 * whole body however simple its reader, and its body, none for `HEAD`. answering is called the moment the answer's head
 * is written, after which a failure can only cut the connection.
 */
async function writeAnswer(
    exchange: HttpServerAdapterExchangeInterface,
    answer: HttpServerAnswerInterface,
    answering: () => void,
): Promise<void> {
    refuseUnlessStatus(answer.status);
    const exchangeEnd = exchangeEndOf(exchange);
    const sendsBody = exchange.request.method !== 'HEAD';
    const body = typeof answer.body === 'string' ? utf8ToBytes(answer.body) : (answer.body ?? new Uint8Array(0));
    const headers: Record<string, string | readonly string[]> = { ...answer.headers };
    if('getReader' in body) {
        const writer = exchange.respond(answer.status, headers);
        answering();
        if(!sendsBody || exchangeEnd.isOver()) {
            await body.cancel();
            await endBody(exchange, writer, exchangeEnd);
            return;
        }
        await sendStreamedBody(exchange, writer, body, exchangeEnd);
        return;
    }
    const saysLength = Object.keys(headers).some(function(name) {
        return name.toLowerCase() === 'content-length' || name.toLowerCase() === 'transfer-encoding';
    });
    if(!saysLength) {
        headers['content-length'] = String(body.length);
    }
    const writer = exchange.respond(answer.status, headers);
    answering();
    if(sendsBody && body.length > 0 && !exchangeEnd.isOver()) {
        const written = await Promise.race([writer.write(body), exchangeEnd.over]);
        if(written.outcome === 'Failure') {
            cutIfCutShort(exchange, written);
            return;
        }
    }
    await endBody(exchange, writer, exchangeEnd);
}

/*
 * Listens at the address through the server in effect, answering each request through the handler, and answers the
 * server once it listens, or why it couldn't.
 */
async function listen(
    address: { readonly host: string; readonly port: number },
    handler: HttpServerHandlerType,
    options: HttpServerOptionsInterface,
): Promise<HttpServerServeResultType> {
    const writeFailure = options.writeFailure ?? writeFailureToLog;
    const maximumRequestBytes = options.maximumRequestBytes ?? defaultMaximumRequestBytes;
    const askedWords = socketAddressWords(address);
    // How the server is named in what it says: as asked, until it listens on the port it took.
    let addressWords = askedWords;
    // The connections handed to the upgrade handler, which the world no longer holds as its own, kept so close can
    // close them.
    const upgradedConnections = new Set<SocketConnectionInterface>();
    let closing: Promise<void> | undefined;

    async function answerOne(exchange: HttpServerAdapterExchangeInterface): Promise<void> {
        const body = await readRequestBody(exchange.body, maximumRequestBytes);
        if(body === 'Gone') {
            return;
        }
        let answered = false;
        function answering(): void {
            answered = true;
        }
        if(body === 'TooLarge') {
            await writeAnswer(
                exchange,
                { status: 413, body: `the request is longer than ${String(maximumRequestBytes)} bytes` },
                answering,
            );
            return;
        }
        try {
            const answer = await handler(requestOf(exchange.request, body));
            await writeAnswer(exchange, answer, answering);
        }
        catch(error) {
            // A handler's throw, an answer that is none, as a status no status line carries, or a streamed body that
            // fails partway, has no caller to go to: a bug is written with its stack, anything else in a line.
            if(
                !reportIfBug(
                    error,
                    `answering ${exchange.request.method} ${exchange.request.target} at ${addressWords}`,
                    writeFailure,
                )
            ) {
                writeFailure(`answering a request at ${addressWords} failed: ${errorMessage(error)}`);
            }
            if(answered) {
                exchange.destroy();
            }
            else {
                await writeAnswer(exchange, { status: 500 }, answering);
            }
        }
    }

    async function upgradeOne(
        upgrade: HttpServerAdapterUpgradeInterface,
        upgradeHandler: HttpServerUpgradeHandlerType,
    ): Promise<void> {
        const peerWords =
            upgrade.stream.remoteAddress === undefined
                ? `a client of ${addressWords}`
                : socketAddressWords(upgrade.stream.remoteAddress);
        const opened = openSocketConnection(upgrade.stream, peerWords, {});
        upgradedConnections.add(opened.connection);
        void opened.finished.then(function() {
            upgradedConnections.delete(opened.connection);
        });
        try {
            await upgradeHandler(requestOf(upgrade.request, new Uint8Array(0)), opened.connection);
        }
        catch(error) {
            // A handler's throw has no caller to go to: a bug is written with its stack, anything else in a line.
            if(
                !reportIfBug(
                    error,
                    `upgrading ${upgrade.request.method} ${upgrade.request.target} at ${addressWords}`,
                    writeFailure,
                )
            ) {
                writeFailure(`upgrading a request at ${addressWords} failed: ${errorMessage(error)}`);
            }
            // A handler that returns owns its connection; one that throws leaves it to be closed here.
            opened.connection.close();
        }
    }

    const upgrade = options.upgrade;
    const listened = await currentHttpServer().listen(
        address,
        { tls: options.tls, keepAliveTimeoutInMilliseconds: options.keepAliveTimeoutInMilliseconds },
        {
            eachExchange: function(exchange) {
                void answerOne(exchange);
            },
            eachUpgrade:
                upgrade === undefined
                    ? undefined
                    : function(handedOver) {
                          // A connection handed over as the server closes is no one's to serve.
                          if(closing !== undefined) {
                              handedOver.stream.destroy();
                              return;
                          }
                          void upgradeOne(handedOver, upgrade);
                      },
            // A listening server has no caller to tell.
            onFailure: function(failure) {
                writeFailure(
                    socketFailureOfCode(failure.code, `the server at ${addressWords} failed`, failure.message).message,
                );
            },
        },
    );
    if(listened.outcome === 'Failure') {
        return socketFailureOfCode(listened.code, `cannot serve ${askedWords}`, listened.message);
    }
    addressWords = socketAddressWords(listened.listener.address);
    const close = function(): Promise<void> {
        closing ??= (async function() {
            const listenerClosed = listened.listener.close();
            for(const connection of upgradedConnections) {
                connection.close();
            }
            await listenerClosed;
        })();
        return closing;
    };
    const scheme = options.tls === undefined ? 'http' : 'https';
    return {
        outcome: 'Success',
        server: { port: listened.listener.address.port, origin: `${scheme}://${addressWords}`, close },
    };
}

async function httpServerServeOnPort(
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

// HttpServer as callers reach it: each serve built over the server in effect.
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

// HttpServer as callers reach it: each serve built over the server in effect.
export const HttpServer: HttpServerInterface = {
    serveOnPort: httpServerServeOnPort,
    serveOnLoopback: function(handler, options = {}) {
        return httpServerServeOnPort({ host: loopbackHost, port: 0 }, handler, options);
    },
};
