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
 * A failure's message names the server by its origin alone, never the whole URL, whose path and query often carry a
 * token or a key; the caller holds the URL and can name it where that is safe.
 */

// Dependencies - Nexus
import type { FetchableInterface } from '@nexus/source/protocols/http/Fetchable';
import { parseUrl } from '@nexus/source/protocols/url/Url';
import { parseJson } from '@nexus/source/structured-text/json/Json';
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
 * - Invalid: requestJson only, the body isn't JSON, or isn't the shape asked for.
 */
export type HttpRequestFailureKindType =
    'InvalidUrl' | 'Unreachable' | 'TimedOut' | 'Stopped' | 'BodyInterrupted' | 'Status' | 'Invalid';

export interface HttpRequestOptionsInterface extends Omit<RequestInit, 'signal'> {
    // How long the request and the read of its whole body may take together. Absent is no limit of this call's own.
    readonly timeoutInMilliseconds?: number;
    // Stops the request, or the read of its body, when aborted.
    readonly stop?: AbortSignal;
    // The fetch to ask through, for a caller that is handed one. Absent is the global fetch.
    readonly fetchable?: FetchableInterface;
}

export interface HttpRequestFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: HttpRequestFailureKindType;
    // Names the server by its origin: "cannot reach https://example.com: connection refused (ECONNREFUSED)".
    readonly message: string;
    // The system's name for why the server couldn't be reached, as Node gave it (`ECONNREFUSED`, `ENOTFOUND`,
    // `UND_ERR_SOCKET`); undefined when there was none.
    readonly code: string | undefined;
    // The status the server answered with, for BodyInterrupted, Status and Invalid; undefined before an answer began.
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

// A failure with its message.
function requestFailure(
    failure: HttpRequestFailureKindType,
    url: string | URL,
    details: { readonly code?: string; readonly status?: number; readonly text?: string; readonly words?: string },
): HttpRequestFailureInterface {
    const origin = originOf(url);
    const codeText = details.code === undefined ? 'failed' : `${codeWords[details.code] ?? 'failed'} (${details.code})`;
    const messages: Readonly<Record<HttpRequestFailureKindType, string>> = {
        InvalidUrl: 'cannot request the address given: it is not a valid URL',
        Unreachable: `cannot reach ${origin}: ${codeText}`,
        TimedOut: `${origin} didn't answer in full in time`,
        Stopped: `the request to ${origin} was stopped`,
        BodyInterrupted: `${origin}'s answer was cut off: ${codeText}`,
        Status: `${origin} answered ${String(details.status)}`,
        Invalid: `${origin}'s answer ${details.words ?? 'is not the shape asked for'}`,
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
function isStoppedByCaller(error: unknown, options: HttpRequestOptionsInterface): boolean {
    return options.stop?.aborted === true && (error === options.stop.reason || isAbortNamed(error, 'AbortError'));
}

/*
 * Whether a thrown value is a failure of the network's, while asking (status undefined) or while reading the body (its
 * status given): the caller's stop, the timeout by the TimeoutError its signal aborts with, or a TypeError a fetch says
 * one in. Anything else is no failure of the network's: a fetchable's own bug, or a request fetch can't make, such as a
 * body on a `GET`, is the caller's defect.
 */
function isRequestFailure(error: unknown, options: HttpRequestOptionsInterface, status: number | undefined): boolean {
    if(isStoppedByCaller(error, options) || isAbortNamed(error, 'TimeoutError')) {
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
    options: HttpRequestOptionsInterface,
    status: number | undefined,
): HttpRequestFailureInterface {
    const statusDetail = status === undefined ? {} : { status };
    if(isStoppedByCaller(error, options)) {
        return requestFailure('Stopped', url, statusDetail);
    }
    if(isAbortNamed(error, 'TimeoutError')) {
        return requestFailure('TimedOut', url, statusDetail);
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
function requestSignal(options: HttpRequestOptionsInterface): AbortSignal | undefined {
    const signals = [
        ...(options.stop === undefined ? [] : [options.stop]),
        ...(options.timeoutInMilliseconds === undefined ? [] : [AbortSignal.timeout(options.timeoutInMilliseconds)]),
    ];
    if(signals.length === 0) {
        return undefined;
    }
    return signals.length === 1 ? signals[0] : AbortSignal.any(signals);
}

// Asks, and reads the body with read, answering what read made of it or why either step failed.
async function requestAndRead<Body>(
    url: string | URL,
    options: HttpRequestOptionsInterface,
    read: (response: Response) => Promise<Body>,
): Promise<
    { readonly outcome: 'Success'; readonly body: Body; readonly response: Response } | HttpRequestFailureInterface
> {
    // Every option fetch knows is handed to it as given; this call's own three are taken off first.
    const { timeoutInMilliseconds, stop, fetchable, ...init } = options;
    const signal = requestSignal(options);
    let response: Response;
    try {
        response = await (fetchable ?? globalThis).fetch(url, { ...init, ...(signal === undefined ? {} : { signal }) });
    }
    catch(error) {
        if(isRequestFailure(error, options, undefined)) {
            return failureOfThrown(error, url, options, undefined);
        }
        throw error;
    }
    try {
        return { outcome: 'Success', body: await read(response), response };
    }
    catch(error) {
        if(isRequestFailure(error, options, response.status)) {
            return failureOfThrown(error, url, options, response.status);
        }
        throw error;
    }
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

// What an answer's status and headers say, for a success to carry: a response's, or an earlier success's.
function answerOf(answer: HttpRequestAnswerInterface): HttpRequestAnswerInterface {
    return { status: answer.status, ok: answer.ok, headers: answer.headers };
}

/**
 * Asks the server and reads its whole body as UTF-8 text.
 *
 * @example
 * const answer = await requestText(`https://wttr.in/${query}`, { timeoutInMilliseconds: 5_000 });
 * if(answer.outcome === 'Failure' || !answer.ok) return 'Weather unavailable';
 * return answer.text;
 */
export async function requestText(
    url: string | URL,
    options: HttpRequestOptionsInterface = {},
): Promise<HttpRequestTextResultType> {
    const answered = await requestAndRead(url, options, async function(response) {
        return response.text();
    });
    if(answered.outcome === 'Failure') {
        return answered;
    }
    return { outcome: 'Success', text: answered.body, ...answerOf(answered.response) };
}

// Asks the server and reads its whole body as bytes.
export async function requestBytes(
    url: string | URL,
    options: HttpRequestOptionsInterface = {},
): Promise<HttpRequestBytesResultType> {
    const answered = await requestAndRead(url, options, async function(response) {
        return new Uint8Array(await response.arrayBuffer());
    });
    if(answered.outcome === 'Failure') {
        return answered;
    }
    return { outcome: 'Success', bytes: answered.body, ...answerOf(answered.response) };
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
export async function requestJson<ValueType>(
    url: string | URL,
    isValue: CheckableType<ValueType>,
    options: HttpRequestOptionsInterface = {},
): Promise<HttpRequestJsonResultType<ValueType>> {
    const answered = await requestText(url, options);
    if(answered.outcome === 'Failure') {
        return answered;
    }
    if(!answered.ok) {
        return requestFailure('Status', url, { status: answered.status, text: answered.text });
    }
    const parsed = parseJson(answered.text, 'body');
    if(parsed.outcome === 'Invalid') {
        return requestFailure('Invalid', url, { status: answered.status, text: answered.text, words: 'is not JSON' });
    }
    if(!guardFromCheckable(isValue)(parsed.value)) {
        return requestFailure('Invalid', url, { status: answered.status, text: answered.text });
    }
    return { outcome: 'Success', value: parsed.value, ...answerOf(answered) };
}
