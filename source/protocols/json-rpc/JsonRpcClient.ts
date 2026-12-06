/*
 * JsonRpcClient - a JSON-RPC 2.0 client over HTTP, the protocol Ethereum nodes and many others answer.
 *
 * A different protocol from the BaseRPC files beside it, which are this codebase's own wire format
 * with its own envelope. JSON-RPC 2.0 (https://www.jsonrpc.org/specification) is an HTTP `POST` of
 * `{ jsonrpc: "2.0", id, method, params }`, answered by either a `result` or an `error` carrying a
 * numeric code, a message and optional data. Only single calls are made here, never batches.
 *
 * Every result is checked at the boundary against the caller's schema or guard, so what comes back
 * is the shape that was checked. A server's own error becomes a JsonRpcError with its code and
 * words; an HTTP failure is the HttpError readJsonResponse throws.
 *
 * Retrying is the caller's choice per call and off by default, because a call is not always safe to
 * repeat: a retried send can reach a server that already took the first one. When asked, only a
 * failure that never got an answer (a network error, a timeout) or an HTTP 429 or 5xx is retried,
 * never a JSON-RPC error, which is the server's considered answer.
 */

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { HttpError } from '@nexus/source/protocols/http/HttpError';
import { readJsonResponse } from '@nexus/source/protocols/http/HttpJson';
import { JsonRpcError } from '@nexus/source/protocols/json-rpc/JsonRpcError';
import type { JsonArrayInterface } from '@nexus/source/structured-text/json/types/JsonTypes';
import { type CheckableType, guardFromCheckable } from '@nexus/source/validation/Guard';
import { Schema } from '@nexus/source/validation/schema/Schema';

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

export interface JsonRpcClientOptionsInterface {
    url: string;
    timeoutInMilliseconds?: number;
    // What sends each request, the platform's fetch unless one is given, as a test gives a stand-in that answers
    // without the network.
    fetch?: typeof fetch;
}

export interface JsonRpcCallOptionsInterface {
    // How many more times to try after a call that got no answer or an HTTP 429 or 5xx. Zero by default.
    retries?: number;
}

// Whether a failed attempt is one that never reached a considered answer, and so may be tried again.
function isRetryable(error: unknown): boolean {
    if(error instanceof JsonRpcError) {
        return false;
    }
    if(error instanceof HttpError) {
        return error.statusCode === 429 || error.statusCode >= 500;
    }
    // A fetch that failed outright (DNS, refused, reset) or timed out.
    return error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError');
}

// A client for one JSON-RPC 2.0 endpoint.
export class JsonRpcClient {
    readonly url: string;
    readonly timeoutInMilliseconds: number;
    private readonly fetch: typeof fetch;
    private nextIdentifier = 1;

    constructor(options: JsonRpcClientOptionsInterface) {
        this.url = options.url;
        this.timeoutInMilliseconds = options.timeoutInMilliseconds ?? defaultTimeoutInMilliseconds;
        this.fetch = options.fetch ?? fetch;
    }

    /*
     * Call a method and return its result, checked against isResult. Throws a JsonRpcError for the
     * server's error answer, an HttpError for a failed response, and an Error for a body that isn't a
     * JSON-RPC answer to this call or whose result isn't the expected shape.
     */
    async call<ResultType>(
        method: string,
        parameters: JsonArrayInterface,
        isResult: CheckableType<ResultType>,
        options: JsonRpcCallOptionsInterface = {},
    ): Promise<ResultType> {
        const retries = options.retries ?? 0;
        for(let attempt = 0; ; attempt++) {
            try {
                return await this.callOnce(method, parameters, isResult);
            }
            catch(error) {
                if(attempt >= retries || !isRetryable(error)) {
                    throw error;
                }
                await delay(retryPauseInMilliseconds * (attempt + 1));
            }
        }
    }

    private async callOnce<ResultType>(
        method: string,
        parameters: JsonArrayInterface,
        isResult: CheckableType<ResultType>,
    ): Promise<ResultType> {
        const identifier = this.nextIdentifier++;
        const response = await this.fetch(this.url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            // eslint-disable-next-line nexus/consistency-no-abbreviated-identifier -- JSON-RPC's own field name
            body: JSON.stringify({ jsonrpc: '2.0', id: identifier, method, params: parameters }),
            signal: AbortSignal.timeout(this.timeoutInMilliseconds),
        });
        const body = await readJsonResponse(response, jsonRpcResponseSchema, `${method} response from ${this.url}`);
        if(body.id !== identifier) {
            throw new Error(`${method} response from ${this.url} answered id ${String(body.id)}, not ${identifier}.`);
        }
        if(body.error !== undefined) {
            throw new JsonRpcError(method, body.error.code, body.error.message, body.error.data);
        }
        if(!('result' in body)) {
            throw new Error(`${method} response from ${this.url} carried neither a result nor an error.`);
        }
        if(!guardFromCheckable(isResult)(body.result)) {
            throw new Error(`${method} response from ${this.url} carried a result of an unexpected shape.`);
        }
        return body.result;
    }
}
