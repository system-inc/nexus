/*
 * A JSON-RPC 2.0 client over HTTP, the protocol Ethereum nodes and many others answer.
 *
 * A different protocol from the BaseRPC files beside it, which are this codebase's own wire format
 * with its own envelope. JSON-RPC 2.0 (https://www.jsonrpc.org/specification) is an HTTP `POST` of
 * `{ jsonrpc: "2.0", id, method, params }`, answered by either a `result` or an `error` carrying a
 * numeric code, a message and optional data. Only single calls are made here, never batches.
 *
 * Every result is checked at the boundary against the caller's schema or guard, so what comes back
 * is the shape that was checked. A server's own error becomes a JsonRpcError with its code and
 * words; a failed status is an HttpError; a call that got no answer at all, a server that couldn't
 * be reached or a time that ran out, is a JsonRpcRequestError, asked through Http.requestText, so it is
 * never the TypeError a bare fetch says it in.
 *
 * Retrying is the caller's choice per call and off by default, because a call is not always safe to
 * repeat: a retried send can reach a server that already took the first one. When asked, only a
 * failure that never got an answer (a network error, a timeout) or an HTTP 429 or 5xx is retried,
 * never a JSON-RPC error, which is the server's considered answer.
 *
 * A client is bound to its endpoint and its transport, the one requestText it sends through: an
 * HTTP client over an adapter of the caller's own, as a test's, or Http.requestText over the adapter in
 * effect (protocols/Http.ts) unless given one. Callers hold JsonRpcClientInterface, the one call they make.
 */

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { Http } from '@nexus/source/protocols/Http';
import { HttpError, httpErrorFromResponse } from '@nexus/source/protocols/http/HttpError';
import type { HttpClientInterface } from '@nexus/source/protocols/http/HttpRequest';
import { getHttpStatusMessage } from '@nexus/source/protocols/http/HttpStatus';
import { JsonRpcError } from '@nexus/source/protocols/json-rpc/JsonRpcError';
import { JsonRpcRequestError } from '@nexus/source/protocols/json-rpc/JsonRpcRequestError';
import { decodeJson, encodeJson } from '@nexus/source/serialization/Json';
import type { JsonArrayInterface } from '@nexus/source/serialization/JsonTypes';
import { type CheckableType, guardFromCheckable } from '@nexus/source/validation/Guard';
import { Schema } from '@nexus/source/validation/Schema';

// How long a call waits for its answer by default before it counts as failed.
const defaultTimeoutInMilliseconds = 10_000;

// The pause before each retry, growing with the attempt: 250 ms, then 500, then 750.
const retryPauseInMilliseconds = 250;

// The response envelope: one of result or error, beside the version and the id the call was sent with.
const jsonRpcResponseSchema = Schema.object({
    jsonrpc: Schema.literal('2.0'),
    id: Schema.union(Schema.string(), Schema.number(), Schema.literal(null)),
    result: Schema.unknown().optional(),
    error: Schema.object({
        code: Schema.number(),
        message: Schema.string(),
        data: Schema.unknown().optional(),
    }).optional(),
});

// The request envelope this client posts, whose member names the JSON-RPC 2.0 specification decides. Only by-position
// parameters are sent here, never by-name.
export interface JsonRpcRequestExternalInterface {
    jsonrpc: '2.0';
    id: number | string;
    method: string;
    params: JsonArrayInterface;
}

// What a JSON-RPC client sends each request through: an HTTP client's requestText, as httpClientOver makes one.
export type JsonRpcTransportType = Pick<HttpClientInterface, 'requestText'>;

export interface JsonRpcClientOptionsInterface {
    readonly url: string;
    // How long each attempt waits for its answer; 10 seconds unless given.
    readonly timeoutInMilliseconds?: number;
    // What each request goes through. Absent is Http.requestText over the adapter in effect, read at each call, so a
    // test runs a client against an adapter that answers without the network with runWithHttp.
    readonly transport?: JsonRpcTransportType;
}

export interface JsonRpcCallOptionsInterface {
    // How many more times to try after a call that got no answer or an HTTP 429 or 5xx. Zero by default.
    readonly retries?: number;
}

// A client for one JSON-RPC 2.0 endpoint.
export interface JsonRpcClientInterface {
    readonly url: string;
    /*
     * Calls a method and answers its result, checked against isResult. Throws a JsonRpcError for the server's error
     * answer, an HttpError for a failed status, a JsonRpcRequestError for a call that got no answer, and an Error for a
     * body that isn't a JSON-RPC answer to this call or whose result isn't the shape asked for.
     */
    readonly call: <ResultType>(
        method: string,
        parameters: JsonArrayInterface,
        isResult: CheckableType<ResultType>,
        options?: JsonRpcCallOptionsInterface,
    ) => Promise<ResultType>;
}

// Whether a failed attempt is one that never reached a considered answer, and so may be tried again.
function isRetryable(error: unknown): boolean {
    if(error instanceof JsonRpcError) {
        return false;
    }
    if(error instanceof HttpError) {
        return error.statusCode === 429 || error.statusCode >= 500;
    }
    // A server that couldn't be reached (DNS, refused, reset), a time that ran out, or an answer cut off. A URL that
    // isn't one fails the same way every time.
    return error instanceof JsonRpcRequestError && error.failure !== 'InvalidUrl';
}

// The transport a client given none sends through: Http.requestText over the adapter in effect, read at each call.
const transportInEffect: JsonRpcTransportType = { requestText: Http.requestText };

/**
 * A client for the JSON-RPC 2.0 endpoint at options.url, sending through options.transport.
 *
 * @example
 * const client = createJsonRpcClient({ url: chain.rpcUrls.default.http[0] });
 * const chainId = await client.call('eth_chainId', [], isString, { retries: 2 });
 */
export function createJsonRpcClient(options: JsonRpcClientOptionsInterface): JsonRpcClientInterface {
    const timeoutInMilliseconds = options.timeoutInMilliseconds ?? defaultTimeoutInMilliseconds;
    const transport = options.transport ?? transportInEffect;
    let nextIdentifier = 1;

    async function callOnce<ResultType>(
        method: string,
        parameters: JsonArrayInterface,
        isResult: CheckableType<ResultType>,
    ): Promise<ResultType> {
        const identifier = nextIdentifier++;
        const answer = await transport.requestText(options.url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: encodeJson({
                jsonrpc: '2.0',
                id: identifier,
                method,
                params: parameters,
            } satisfies JsonRpcRequestExternalInterface),
            timeoutInMilliseconds,
        });
        if(answer.outcome === 'Failure') {
            throw new JsonRpcRequestError(method, answer);
        }
        if(!answer.ok) {
            // The answer's text and headers, read as a response again, so the HttpError says what the body said. Its
            // status text is the status's standard words, since the answer keeps only the status.
            throw await httpErrorFromResponse(
                new Response(answer.text, {
                    status: answer.status,
                    statusText: getHttpStatusMessage(answer.status),
                    headers: answer.headers,
                }),
            );
        }
        const parsed = decodeJson(answer.text, `${method} response from ${options.url}`, jsonRpcResponseSchema);
        if(parsed.outcome === 'Invalid') {
            throw new Error(parsed.message);
        }
        if(parsed.value.id !== identifier) {
            throw new Error(
                `${method} response from ${options.url} answered id ${String(parsed.value.id)}, not ${identifier}.`,
            );
        }
        if(parsed.value.error !== undefined) {
            throw new JsonRpcError(
                method,
                parsed.value.error.code,
                parsed.value.error.message,
                parsed.value.error.data,
            );
        }
        if(!('result' in parsed.value)) {
            throw new Error(`${method} response from ${options.url} carried neither a result nor an error.`);
        }
        if(!guardFromCheckable(isResult)(parsed.value.result)) {
            throw new Error(`${method} response from ${options.url} carried a result of an unexpected shape.`);
        }
        return parsed.value.result;
    }

    return {
        url: options.url,
        call: async function(method, parameters, isResult, callOptions = {}) {
            const retries = callOptions.retries ?? 0;
            for(let attempt = 0; ; attempt++) {
                try {
                    return await callOnce(method, parameters, isResult);
                }
                catch(error) {
                    if(attempt >= retries || !isRetryable(error)) {
                        throw error;
                    }
                    await delay(retryPauseInMilliseconds * (attempt + 1));
                }
            }
        },
    };
}
