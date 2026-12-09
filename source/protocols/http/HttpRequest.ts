/*
 * Asking a server and reading its whole answer, as a result rather than a throw. `fetch` throws for a server that
 * can't be reached, a time that runs out and an answer cut off mid-body, all ordinary failures of a network, so
 * every caller wrapped it and the body's read in a catch, and the catch took every other error too, its own included.
 * requestText, requestBytes and requestJson answer a result in Adamic's host shape, `{ outcome: 'Success', ... }` or
 * `{ outcome: 'Failure', failure, message, code }`, which Assert.succeeded reads.
 *
 * A status is an answer, not a failure: requestText and requestBytes succeed for a 404 or a 500, with the status and the
 * body the server sent, for the caller to branch on. requestJson, which reads a body as one shape, answers Status for a
 * status outside 200 to 299, since an error body is rarely the shape asked for.
 *
 * requestStream answers once the answer begins, for a body read as it arrives, and says a failure partway through the
 * body as a value of each read, in the same kinds. requestText, requestBytes and requestJson read through the same
 * streamed body, counting it, so a maximumBytes asked for holds however long the server says the body is.
 *
 * A failure's message names the server by its origin alone, never the whole URL, whose path and query often carry a
 * token or a key; the caller holds the URL and can name it where that is safe.
 *
 * An HTTP client is bound to its transport: httpClientOver(fetchable) answers requestResponse, requestText,
 * requestBytes, requestJson and requestStream, each asking through that fetch. The functions of the same names are the
 * client over the fetch in effect (Fetchable.ts), read at each call, so a test runs its work against a fetch of its own
 * with runWithFetchable; one call can still name its own fetch with fetchable. The readers of a response already in
 * hand, responseBodyText and responseBodyBytes, ask nothing, and stay functions.
 *
 * timeoutInMilliseconds is the platform's own timer, AbortSignal.timeout, rather than the clock in effect: it ends the
 * fetch and every later read of the body with the platform's TimeoutError, after the call has answered, and holds no
 * process open while it waits.
 */

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { Utf8StreamDecoder } from '@nexus/source/encoding/Utf8StreamDecoder';
import { currentFetchable, type FetchableInterface } from '@nexus/source/protocols/http/Fetchable';
import { parseUrl } from '@nexus/source/protocols/url/Url';
import { decodeJson } from '@nexus/source/structured-text/json/Json';
import { type CheckableType, guardFromCheckable } from '@nexus/source/validation/Guard';

/*
 * Why a request failed, as a closed set:
 * - InvalidUrl: the text given isn't a URL a request can be made to.
 * - Unreachable: no answer came, because the server couldn't be found or reached, refused the connection, or the
 *   connection failed before an answer began (`ENOTFOUND`, `ECONNREFUSED`, `ECONNRESET`, a TLS failure), named in code.
 * - TimedOut: timeoutInMilliseconds passed before the whole answer had been read.
 * - Stopped: the caller's stop was aborted before the whole answer had been read.
 * - BodyInterrupted: the answer began, and the connection ended before its body did.
 * - Status: requestJson only, the status is outside 200 to 299; the failure carries it and the body's text.
 * - Invalid: requestJson only, the body isn't JSON, or isn't the shape asked for; or, for requestDeviceText
 *   (HttpDeviceRequest.ts), which reads the answer itself, the answer isn't HTTP.
 * - TooLarge: the body is longer than the maximumBytes asked for, by its declared length or by counting it as it came;
 *   the body is let go at that point, never read whole.
 */
export type HttpRequestFailureKindType =
    'InvalidUrl' | 'Unreachable' | 'TimedOut' | 'Stopped' | 'BodyInterrupted' | 'Status' | 'Invalid' | 'TooLarge';

// The options of one request through a client: what fetch takes but its signal, and this call's own two.
export interface HttpClientRequestOptionsInterface extends Omit<RequestInit, 'signal'> {
    // How long the request and the read of its whole body may take together. Absent is no limit of this call's own.
    readonly timeoutInMilliseconds?: number;
    // Stops the request, or the read of its body, when aborted.
    readonly stop?: AbortSignal;
}

// The options of a client's call that reads the whole body: requestText, requestBytes and requestJson.
export interface HttpClientWholeBodyOptionsInterface extends HttpClientRequestOptionsInterface {
    // The most bytes the body may have, a positive whole number; a longer body answers TooLarge. Absent is no bound.
    readonly maximumBytes?: number;
}

// The options of one of the functions here, which are the client over the fetch in effect unless given one.
export interface HttpRequestOptionsInterface extends HttpClientRequestOptionsInterface {
    // The fetch to ask through, for a caller that is handed one. Absent is the fetch in effect.
    readonly fetchable?: FetchableInterface;
}

// The options of a function here that reads the whole body: requestText, requestBytes and requestJson.
export interface HttpRequestWholeBodyOptionsInterface
    extends HttpRequestOptionsInterface, HttpClientWholeBodyOptionsInterface {}

export interface HttpRequestFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: HttpRequestFailureKindType;
    // Names the server by its origin: "cannot reach https://example.com: connection refused (ECONNREFUSED)".
    readonly message: string;
    // The system's name for why the server couldn't be reached, as Node gave it (`ECONNREFUSED`, `ENOTFOUND`,
    // `UND_ERR_SOCKET`); undefined when there was none.
    readonly code: string | undefined;
    // The status the server answered with, for BodyInterrupted, Status, Invalid and TooLarge; undefined before an answer began.
    readonly status: number | undefined;
    // The body's text, for Status and Invalid, so the caller can say what the server said; empty otherwise.
    readonly text: string;
}

// What a server answered: its status, its headers and its body.
export interface HttpRequestAnswerInterface {
    readonly status: number;
    // True for a status from 200 to 299.
    readonly ok: boolean;
    readonly headers: Headers;
}

export type HttpRequestTextResultType =
    ({ readonly outcome: 'Success'; readonly text: string } & HttpRequestAnswerInterface) | HttpRequestFailureInterface;

export type HttpRequestBytesResultType =
    | ({ readonly outcome: 'Success'; readonly bytes: Uint8Array } & HttpRequestAnswerInterface)
    | HttpRequestFailureInterface;

export type HttpRequestJsonResultType<ValueType> =
    | ({ readonly outcome: 'Success'; readonly value: ValueType } & HttpRequestAnswerInterface)
    | HttpRequestFailureInterface;

// One read of a streamed body: the next piece, the end, or why the body stopped before its end.
export type HttpRequestPieceResultType =
    | { readonly outcome: 'Success'; readonly ended: false; readonly bytes: Uint8Array }
    | { readonly outcome: 'Success'; readonly ended: true }
    | HttpRequestFailureInterface;

// The rest of a streamed body as text, or why it stopped before its end.
export type HttpRequestStreamedTextResultType =
    { readonly outcome: 'Success'; readonly text: string } | HttpRequestFailureInterface;

// A body still arriving, read a piece at a time. Its failures are BodyInterrupted, TimedOut and Stopped, each with the
// status the answer began with.
export interface HttpRequestStreamedBodyInterface {
    // The next piece, the end, or why the body stopped; a read after the end answers the end again.
    readonly read: () => Promise<HttpRequestPieceResultType>;
    // The rest of the body, read to its end, as UTF-8 text.
    readonly readText: () => Promise<HttpRequestStreamedTextResultType>;
    // Lets the body go, for a caller that leaves before its end, so its connection closes; later reads answer the end.
    readonly release: () => Promise<void>;
}

export type HttpRequestStreamResultType =
    | ({ readonly outcome: 'Success'; readonly body: HttpRequestStreamedBodyInterface } & HttpRequestAnswerInterface)
    | HttpRequestFailureInterface;

// The original response, whatever its status, for a caller that owns its body and headers.
export type HttpRequestResponseResultType =
    { readonly outcome: 'Success'; readonly response: Response } | HttpRequestFailureInterface;

// An HTTP client bound to one fetch, each request asking through it.
export interface HttpClientInterface {
    // Asks, and answers the original response, a status outside 200 to 299 included.
    readonly requestResponse: (
        input: string | URL | Request,
        options?: HttpClientRequestOptionsInterface,
    ) => Promise<HttpRequestResponseResultType>;
    // Asks, and reads the whole body as UTF-8 text.
    readonly requestText: (
        url: string | URL,
        options?: HttpClientWholeBodyOptionsInterface,
    ) => Promise<HttpRequestTextResultType>;
    // Asks, and reads the whole body as bytes.
    readonly requestBytes: (
        url: string | URL,
        options?: HttpClientWholeBodyOptionsInterface,
    ) => Promise<HttpRequestBytesResultType>;
    // Asks, and reads the body as JSON of the shape isValue checks: Status outside 200 to 299, Invalid for another shape.
    readonly requestJson: <ValueType>(
        url: string | URL,
        isValue: CheckableType<ValueType>,
        options?: HttpClientWholeBodyOptionsInterface,
    ) => Promise<HttpRequestJsonResultType<ValueType>>;
    // Asks, and answers once the answer begins, with the body to read as it arrives.
    readonly requestStream: (
        url: string | URL,
        options?: HttpClientRequestOptionsInterface,
    ) => Promise<HttpRequestStreamResultType>;
}

/*
 * The messages each fetch says a request it couldn't make in, for a reason of the network's, with a TypeError: Node's
 * undici, Chromium, WebKit and Firefox. Structure runs nexus in browsers, where a server that can't be reached is said
 * in the browser's words, so each is a failure here rather than a defect.
 */
const unreachableMessages: ReadonlySet<string> = new Set([
    'fetch failed',
    'Failed to fetch',
    'Load failed',
    'NetworkError when attempting to fetch resource.',
]);

// The words a few common codes are said in; any other code is named as it is.
const codeWords: Readonly<Partial<Record<string, string>>> = {
    ECONNREFUSED: 'connection refused',
    ECONNRESET: 'connection reset',
    ENOTFOUND: 'no such host',
    EAI_AGAIN: 'the host name could not be looked up',
    ETIMEDOUT: 'the connection timed out',
    EHOSTUNREACH: 'no route to the host',
    ENETUNREACH: 'the network is unreachable',
    UND_ERR_CONNECT_TIMEOUT: 'the connection timed out',
    UND_ERR_SOCKET: 'the connection closed',
};

// The origin a message names the server by, or a word for text that is no URL.
function originOf(url: string | URL): string {
    if(typeof url !== 'string') {
        return url.origin;
    }
    const parsed = parseUrl(url);
    return parsed.outcome === 'Success' ? parsed.url.origin : 'the address given';
}

// The code a thrown network error carries, on itself or the cause it wraps, as undici wraps its socket errors.
function codeOf(error: unknown): string | undefined {
    let current: unknown = error;
    for(let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth++) {
        if('code' in current && typeof current.code === 'string') {
            return current.code;
        }
        current = 'cause' in current ? current.cause : undefined;
    }
    return undefined;
}

// Whether the value is an abort of the kind named, as fetch and the body's read throw them: a DOMException by name.
function isAbortNamed(error: unknown, name: 'AbortError' | 'TimeoutError'): boolean {
    return typeof error === 'object' && error !== null && 'name' in error && error.name === name;
}

/*
 * A failure with its message, for every call here and for requestDeviceText, so a request answers the same words
 * however it was made. words says why, for Unreachable and Invalid, in place of the code's own words.
 */
export function requestFailure(
    failure: HttpRequestFailureKindType,
    url: string | URL,
    details: {
        readonly code?: string;
        readonly status?: number | undefined;
        readonly text?: string;
        readonly words?: string;
        readonly maximumBytes?: number;
    },
): HttpRequestFailureInterface {
    const origin = originOf(url);
    const codeText = details.code === undefined ? 'failed' : `${codeWords[details.code] ?? 'failed'} (${details.code})`;
    const messages: Readonly<Record<HttpRequestFailureKindType, string>> = {
        InvalidUrl: 'cannot request the address given: it is not a valid URL',
        Unreachable: `cannot reach ${origin}: ${details.words ?? codeText}`,
        TimedOut: `${origin} didn't answer in full in time`,
        Stopped: `the request to ${origin} was stopped`,
        BodyInterrupted: `${origin}'s answer was cut off: ${codeText}`,
        Status: `${origin} answered ${String(details.status)}`,
        Invalid: `${origin}'s answer ${details.words ?? 'is not the shape asked for'}`,
        TooLarge: `${origin}'s answer is larger than ${String(details.maximumBytes)} bytes`,
    };
    return {
        outcome: 'Failure',
        failure,
        message: messages[failure],
        code: details.code,
        status: details.status,
        text: details.text ?? '',
    };
}

// Whether the caller's stop ended the request. An aborted signal ends it with its reason, whatever the caller made it,
// so the caller's stop is known by being aborted with that very reason.
function isStoppedByCaller(error: unknown, stop: AbortSignal | undefined): boolean {
    return stop?.aborted === true && (error === stop.reason || isAbortNamed(error, 'AbortError'));
}

/*
 * Whether a thrown value is a failure of the network's, while asking (status undefined) or while reading the body (its
 * status given): the caller's stop, the timeout by the TimeoutError its signal aborts with, or a TypeError a fetch says
 * one in. Anything else is no failure of the network's: a fetchable's own bug, or a request fetch can't make, such as a
 * body on a `GET`, is the caller's defect.
 */
function isRequestFailure(error: unknown, stop: AbortSignal | undefined, status: number | undefined): boolean {
    if(isStoppedByCaller(error, stop) || isAbortNamed(error, 'TimeoutError')) {
        return true;
    }
    if(!(error instanceof TypeError)) {
        return false;
    }
    // A fetch says a request it couldn't make, for a reason of the network's, in its own words, and a body cut off as
    // "terminated"; any other TypeError while asking is one fetch raised for what it was given.
    return codeOf(error) === 'ERR_INVALID_URL' || status !== undefined || unreachableMessages.has(error.message);
}

// The failure a thrown value means, for one isRequestFailure holds for.
function failureOfThrown(
    error: unknown,
    url: string | URL,
    stop: AbortSignal | undefined,
    status: number | undefined,
): HttpRequestFailureInterface {
    if(isStoppedByCaller(error, stop)) {
        return requestFailure('Stopped', url, { status });
    }
    if(isAbortNamed(error, 'TimeoutError')) {
        return requestFailure('TimedOut', url, { status });
    }
    const code = codeOf(error);
    if(code === 'ERR_INVALID_URL') {
        return requestFailure('InvalidUrl', url, {});
    }
    if(status !== undefined) {
        return requestFailure('BodyInterrupted', url, { status, ...(code === undefined ? {} : { code }) });
    }
    return requestFailure('Unreachable', url, { ...(code === undefined ? {} : { code }) });
}

// The signal the request runs under: the caller's stop, the timeout, both, or none.
function requestSignal(options: HttpClientRequestOptionsInterface): AbortSignal | undefined {
    const signals = [
        ...(options.stop === undefined ? [] : [options.stop]),
        ...(options.timeoutInMilliseconds === undefined ? [] : [AbortSignal.timeout(options.timeoutInMilliseconds)]),
    ];
    if(signals.length === 0) {
        return undefined;
    }
    return signals.length === 1 ? signals[0] : AbortSignal.any(signals);
}

// Asks through fetchable, answering the original response, a status outside 200 to 299 included.
async function responseThrough(
    fetchable: FetchableInterface,
    input: string | URL | Request,
    options: HttpClientRequestOptionsInterface,
): Promise<HttpRequestResponseResultType> {
    // Every option fetch knows is handed to it as given; this call's own two are taken off first.
    const { timeoutInMilliseconds, stop, ...init } = options;
    const requestOptions =
        input instanceof Request && options.stop === undefined ? { ...options, stop: input.signal } : options;
    const signal = requestSignal(requestOptions);
    try {
        const response = await fetchable.fetch(input, {
            ...init,
            ...(signal === undefined ? {} : { signal }),
        });
        return { outcome: 'Success', response };
    }
    catch(error) {
        if(isRequestFailure(error, requestOptions.stop, undefined)) {
            return failureOfThrown(error, input instanceof Request ? input.url : input, requestOptions.stop, undefined);
        }
        throw error;
    }
}

// A response's body as it arrives, each read's failure said as requestText says one mid-body.
function streamedBodyOf(
    response: Response,
    url: string | URL,
    stop: AbortSignal | undefined,
): HttpRequestStreamedBodyInterface {
    // A response with no body, as a 204's, reads as already ended.
    const reader = response.body?.getReader();
    // Set once the body has ended or been released, after which every read answers the end.
    let ended = reader === undefined;

    async function read(): Promise<HttpRequestPieceResultType> {
        if(ended || reader === undefined) {
            return { outcome: 'Success', ended: true };
        }
        let readResult: Awaited<ReturnType<NonNullable<typeof reader>['read']>>;
        try {
            readResult = await reader.read();
        }
        catch(error) {
            // The try holds only the platform's read, which says a body cut off with a TypeError, and a stop or a
            // timeout with the abort its signal ends with.
            if(isRequestFailure(error, stop, response.status)) {
                return failureOfThrown(error, url, stop, response.status);
            }
            throw error;
        }
        if(readResult.done) {
            ended = true;
            return { outcome: 'Success', ended: true };
        }
        // fetch's own body hands over bytes; a fetchable whose response hands over anything else is wrong.
        if(!(readResult.value instanceof Uint8Array)) {
            throw new TypeError(`${originOf(url)}'s body handed over a piece that is not bytes`);
        }
        return { outcome: 'Success', ended: false, bytes: readResult.value };
    }

    return {
        read,
        readText: async function() {
            const decoder = new Utf8StreamDecoder();
            let text = '';
            while(true) {
                const piece = await read();
                if(piece.outcome === 'Failure') {
                    return piece;
                }
                if(piece.ended) {
                    return { outcome: 'Success', text: text + decoder.finish() };
                }
                text += decoder.decode(piece.bytes);
            }
        },
        release: async function() {
            if(ended || reader === undefined) {
                return;
            }
            ended = true;
            try {
                await reader.cancel();
            }
            catch(error) {
                // A body that failed since its last read refuses the cancel with that failure, which leaves it as
                // released as a cancel would; anything else goes on up.
                if(!isRequestFailure(error, stop, response.status)) {
                    throw error;
                }
            }
        },
    };
}

/**
 * The body of a response already in hand as text, or undefined when it can't be read: it was read before, the
 * connection ended before it did, or the request it answers was stopped or timed out. For a caller given a Response
 * rather than asking for one, as an error built from a failed answer is.
 *
 * @example
 * const text = await responseBodyText(response);
 * if(text === undefined) return new HttpError(response.status, response.statusText);
 */
export async function responseBodyText(response: Response): Promise<string | undefined> {
    if(response.bodyUsed) {
        return undefined;
    }
    try {
        return await response.text();
    }
    catch(error) {
        // The try holds only the platform's read of the body, which says a body cut off with a TypeError, and a stop or
        // a timeout with the abort its signal ends with.
        if(error instanceof TypeError || isAbortNamed(error, 'AbortError') || isAbortNamed(error, 'TimeoutError')) {
            return undefined;
        }
        throw error;
    }
}

function checkMaximumBytes(maximumBytes: number | undefined): void {
    if(maximumBytes !== undefined && (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1)) {
        throw new RangeError(`maximumBytes must be a positive whole number, not ${String(maximumBytes)}`);
    }
}

async function boundedBodyBytes(
    response: Response,
    url: string | URL,
    options: Pick<HttpRequestWholeBodyOptionsInterface, 'maximumBytes' | 'stop'>,
): Promise<{ readonly outcome: 'Success'; readonly bytes: Uint8Array } | HttpRequestFailureInterface> {
    const { maximumBytes } = options;
    const body = streamedBodyOf(response, url, options.stop);
    // A declared length past the bound refuses the body before any of it is read. A body that declares less, or
    // nothing, is still counted below, since a declared length is the server's word, not the body.
    const declaredLength = Number(response.headers.get('content-length') ?? Number.NaN);
    if(maximumBytes !== undefined && declaredLength > maximumBytes) {
        await body.release();
        return requestFailure('TooLarge', url, { status: response.status, maximumBytes });
    }
    const pieces: Uint8Array[] = [];
    let byteCount = 0;
    while(true) {
        const piece = await body.read();
        if(piece.outcome === 'Failure') {
            return piece;
        }
        if(piece.ended) {
            return { outcome: 'Success', bytes: concatenateBytes(pieces) };
        }
        byteCount += piece.bytes.length;
        if(maximumBytes !== undefined && byteCount > maximumBytes) {
            await body.release();
            return requestFailure('TooLarge', url, { status: response.status, maximumBytes });
        }
        pieces.push(piece.bytes);
    }
}

// Read an existing response as bytes, preserving its status on an interrupted or oversized body.
export function responseBodyBytes(
    response: Response,
    url: string | URL,
    options: Pick<HttpRequestWholeBodyOptionsInterface, 'maximumBytes' | 'stop'> = {},
): Promise<{ readonly outcome: 'Success'; readonly bytes: Uint8Array } | HttpRequestFailureInterface> {
    checkMaximumBytes(options.maximumBytes);
    return boundedBodyBytes(response, url, options);
}

// What an answer's status and headers say, for a success to carry: a response's, or an earlier success's.
function answerOf(answer: HttpRequestAnswerInterface): HttpRequestAnswerInterface {
    return { status: answer.status, ok: answer.ok, headers: answer.headers };
}

/**
 * An HTTP client bound to fetchable, every request it makes asking through it: a test's own fetch, a fetch that adds a
 * credential to each request, or a host's.
 *
 * @example
 * const client = httpClientOver({ fetch: answerFromRecording });
 * const answer = await client.requestJson(statisticsUrl, StatisticsSchema, { timeoutInMilliseconds: 2_000 });
 */
export function httpClientOver(fetchable: FetchableInterface): HttpClientInterface {
    // Asks, and reads the whole body as bytes through its streamed body, refusing it past maximumBytes when one is given.
    async function requestWholeBody(
        url: string | URL,
        options: HttpClientWholeBodyOptionsInterface,
    ): Promise<
        | { readonly outcome: 'Success'; readonly bytes: Uint8Array; readonly response: Response }
        | HttpRequestFailureInterface
    > {
        // The bound is this call's own, so it is taken off before the rest is handed to fetch.
        const { maximumBytes, ...requestOptions } = options;
        checkMaximumBytes(maximumBytes);
        const asked = await responseThrough(fetchable, url, requestOptions);
        if(asked.outcome === 'Failure') {
            return asked;
        }
        const read = await boundedBodyBytes(asked.response, url, options);
        return read.outcome === 'Success' ? { ...read, response: asked.response } : read;
    }

    // The client's requestText, which its requestJson reads through.
    async function requestWholeText(
        url: string | URL,
        options: HttpClientWholeBodyOptionsInterface = {},
    ): Promise<HttpRequestTextResultType> {
        const answered = await requestWholeBody(url, options);
        if(answered.outcome === 'Failure') {
            return answered;
        }
        // Decoded as fetch's own text() decodes: UTF-8, a leading byte order mark dropped, a bad sequence replaced.
        return { ...answerOf(answered.response), outcome: 'Success', text: bytesToUtf8(answered.bytes) };
    }

    return {
        requestResponse: function(input, options = {}) {
            return responseThrough(fetchable, input, options);
        },
        requestText: requestWholeText,
        requestBytes: async function(url, options = {}) {
            const answered = await requestWholeBody(url, options);
            if(answered.outcome === 'Failure') {
                return answered;
            }
            return { ...answerOf(answered.response), outcome: 'Success', bytes: answered.bytes };
        },
        requestJson: async function<ValueType>(
            url: string | URL,
            isValue: CheckableType<ValueType>,
            options: HttpClientWholeBodyOptionsInterface = {},
        ): Promise<HttpRequestJsonResultType<ValueType>> {
            const answered = await requestWholeText(url, options);
            if(answered.outcome === 'Failure') {
                return answered;
            }
            if(!answered.ok) {
                return requestFailure('Status', url, { status: answered.status, text: answered.text });
            }
            const parsed = decodeJson(answered.text, 'body');
            if(parsed.outcome === 'Invalid') {
                return requestFailure('Invalid', url, {
                    status: answered.status,
                    text: answered.text,
                    words: 'is not JSON',
                });
            }
            if(!guardFromCheckable(isValue)(parsed.value)) {
                return requestFailure('Invalid', url, { status: answered.status, text: answered.text });
            }
            return { ...answerOf(answered), outcome: 'Success', value: parsed.value };
        },
        requestStream: async function(url, options = {}) {
            const asked = await responseThrough(fetchable, url, options);
            if(asked.outcome === 'Failure') {
                return asked;
            }
            return {
                ...answerOf(asked.response),
                outcome: 'Success',
                body: streamedBodyOf(asked.response, url, options.stop),
            };
        },
    };
}

// The client a function here asks through, the one over the fetch its options name or else the fetch in effect, and
// the options without that fetch, for the client.
function clientFor<Options extends HttpRequestOptionsInterface>(
    options: Options,
): { readonly client: HttpClientInterface; readonly clientOptions: Omit<Options, 'fetchable'> } {
    const { fetchable, ...clientOptions } = options;
    return { client: httpClientOver(fetchable ?? currentFetchable()), clientOptions };
}

// Return the original response, including non-success HTTP statuses, for a caller that owns its body and headers.
export function requestResponse(
    input: string | URL | Request,
    options: HttpRequestOptionsInterface = {},
): Promise<HttpRequestResponseResultType> {
    const through = clientFor(options);
    return through.client.requestResponse(input, through.clientOptions);
}

/**
 * Asks the server and reads its whole body as UTF-8 text.
 *
 * @example
 * const answer = await requestText(`https://wttr.in/${query}`, { timeoutInMilliseconds: 5_000 });
 * if(answer.outcome === 'Failure' || !answer.ok) return 'Weather unavailable';
 * return answer.text;
 */
export function requestText(
    url: string | URL,
    options: HttpRequestWholeBodyOptionsInterface = {},
): Promise<HttpRequestTextResultType> {
    const through = clientFor(options);
    return through.client.requestText(url, through.clientOptions);
}

// Asks the server and reads its whole body as bytes.
export function requestBytes(
    url: string | URL,
    options: HttpRequestWholeBodyOptionsInterface = {},
): Promise<HttpRequestBytesResultType> {
    const through = clientFor(options);
    return through.client.requestBytes(url, through.clientOptions);
}

/**
 * Asks the server and answers once its answer begins, with the status, the headers and the body to read as it arrives:
 * server-sent events, a chat completion, a long-lived stream. Asking fails as requestText's does; each read of the body
 * answers its own failure. timeoutInMilliseconds and stop cover the whole body, as they do for requestText, and a
 * caller that leaves before the body's end releases it.
 *
 * @example
 * const answer = await requestStream(eventsUrl, { stop: watchdog.signal });
 * if(answer.outcome === 'Failure') return answer;
 * const piece = await answer.body.read();
 */
export function requestStream(
    url: string | URL,
    options: HttpRequestOptionsInterface = {},
): Promise<HttpRequestStreamResultType> {
    const through = clientFor(options);
    return through.client.requestStream(url, through.clientOptions);
}

/**
 * Asks the server and reads its body as JSON of the shape isValue checks, answering Status for a status outside 200
 * to 299 and Invalid for a body that isn't JSON or isn't that shape, each with the body's text.
 *
 * @example
 * const answer = await requestJson(statisticsUrl, StatisticsSchema, { timeoutInMilliseconds: 2_000 });
 * if(answer.outcome === 'Failure') return { outcome: 'Failed', detail: answer.message };
 * return answer.value;
 */
export function requestJson<ValueType>(
    url: string | URL,
    isValue: CheckableType<ValueType>,
    options: HttpRequestWholeBodyOptionsInterface = {},
): Promise<HttpRequestJsonResultType<ValueType>> {
    const through = clientFor(options);
    return through.client.requestJson(url, isValue, through.clientOptions);
}
