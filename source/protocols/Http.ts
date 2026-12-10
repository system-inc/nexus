/*
 * Asking a server over HTTP, http:// and https:// alike. HTTP is a capability, and Http is how code reaches it:
 * Http.requestText(url), Http.requestJson(url, isValue), Http.requestBytes(url), Http.requestStream(url) and
 * Http.requestResponse(input) each ask through currentHttp(), the adapter runWithHttp handed the work, or the entered
 * environment's (see environment/Environment.ts) outside every run: HttpNativeAdapter (http/HttpNativeAdapter.ts), the
 * platform's own fetch, in Node and a page, and HttpCloudflareWorkerAdapter (http/HttpCloudflareWorkerAdapter.ts), the
 * runtime's fetch asked without the options it refuses, in a Cloudflare Worker. So a test can run its work against an
 * adapter that answers without the network, and a host without a fetch of its own can be handed one; one call can
 * still name its own adapter with http.
 *
 * An adapter is a fetch, as the Fetch API's, so the platform's own fits it. What each request answers, and the client
 * each member asks through, httpClientOver, are in http/HttpRequest.ts.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import {
    type HttpClientInterface,
    httpClientOver,
    type HttpRequestBytesResultType,
    type HttpRequestJsonResultType,
    type HttpRequestOptionsInterface,
    type HttpRequestResponseResultType,
    type HttpRequestStreamResultType,
    type HttpRequestTextResultType,
    type HttpRequestWholeBodyOptionsInterface,
} from '@nexus/source/protocols/http/HttpRequest';
import type { CheckableType } from '@nexus/source/validation/Guard';

export interface HttpAdapterInterface {
    fetch: (input: Request | string | URL, initial?: RequestInit) => Promise<Response>;
}

const httpAdapters = defineCapability<HttpAdapterInterface>('Http', function(environment) {
    return environment.http;
});

// The adapter this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentHttp(): HttpAdapterInterface {
    return httpAdapters.currentAdapter();
}

// Runs work, and everything it awaits or schedules, against http, answering what work answers.
export function runWithHttp<Result>(http: HttpAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ http }, work);
}

// The client a request asks through, the one over the adapter its options name or else the adapter in effect, and the
// options without that adapter, for the client.
function clientFor<Options extends HttpRequestOptionsInterface>(
    options: Options,
): { readonly client: HttpClientInterface; readonly clientOptions: Omit<Options, 'http'> } {
    const { http, ...clientOptions } = options;
    return { client: httpClientOver(http ?? currentHttp()), clientOptions };
}

// Return the original response, including non-success HTTP statuses, for a caller that owns its body and headers.
function requestResponse(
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
 * const answer = await Http.requestText(`https://wttr.in/${query}`, { timeoutInMilliseconds: 5_000 });
 * if(answer.outcome === 'Failure' || !answer.ok) return 'Weather unavailable';
 * return answer.text;
 */
function requestText(
    url: string | URL,
    options: HttpRequestWholeBodyOptionsInterface = {},
): Promise<HttpRequestTextResultType> {
    const through = clientFor(options);
    return through.client.requestText(url, through.clientOptions);
}

// Asks the server and reads its whole body as bytes.
function requestBytes(
    url: string | URL,
    options: HttpRequestWholeBodyOptionsInterface = {},
): Promise<HttpRequestBytesResultType> {
    const through = clientFor(options);
    return through.client.requestBytes(url, through.clientOptions);
}

/**
 * Asks the server and answers once its answer begins, with the status, the headers and the body to read as it arrives:
 * server-sent events, a chat completion, a long-lived stream. Asking fails as Http.requestText's does; each read of the
 * body answers its own failure. timeoutInMilliseconds and stop cover the whole body, as they do for Http.requestText,
 * and a caller that leaves before the body's end releases it.
 *
 * @example
 * const answer = await Http.requestStream(eventsUrl, { stop: watchdog.signal });
 * if(answer.outcome === 'Failure') return answer;
 * const piece = await answer.body.read();
 */
function requestStream(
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
 * const answer = await Http.requestJson(statisticsUrl, StatisticsSchema, { timeoutInMilliseconds: 2_000 });
 * if(answer.outcome === 'Failure') return { outcome: 'Failed', detail: answer.message };
 * return answer.value;
 */
function requestJson<ValueType>(
    url: string | URL,
    isValue: CheckableType<ValueType>,
    options: HttpRequestWholeBodyOptionsInterface = {},
): Promise<HttpRequestJsonResultType<ValueType>> {
    const through = clientFor(options);
    return through.client.requestJson(url, isValue, through.clientOptions);
}

// Http as callers reach it: the adapter in effect's own fetch, and the requests above, each asking through it.
export interface HttpInterface extends HttpAdapterInterface {
    readonly requestResponse: typeof requestResponse;
    readonly requestText: typeof requestText;
    readonly requestBytes: typeof requestBytes;
    readonly requestStream: typeof requestStream;
    readonly requestJson: typeof requestJson;
}

/**
 * The Http capability: Http.requestText(url), Http.requestJson(url, isValue), Http.requestBytes(url),
 * Http.requestStream(url) and Http.requestResponse(input), each asking through the adapter in effect.
 *
 * @example
 * const answer = await Http.requestText(statusUrl, { timeoutInMilliseconds: 2_000 });
 */
export const Http: HttpInterface = {
    fetch: function(input, initial) {
        return currentHttp().fetch(input, initial);
    },
    requestResponse,
    requestText,
    requestBytes,
    requestStream,
    requestJson,
};
