/*
 * A Cloudflare Worker's fetch, for the Http capability (protocols/Http.ts): the runtime's own, asked with the request
 * options it takes. A Worker's runtime throws for a `cache` mode its compatibility date doesn't know, and `credentials`
 * and `mode` mean nothing to a server, which holds no person's cookies and answers to no page's origin. Libraries
 * written for the browser set all three, so a request that would run anywhere else would throw in a Worker; this
 * adapter takes them off first. It also takes off the hop-by-hop headers, which describe one connection and which the
 * runtime sets for its own.
 *
 * requestOptionsForCloudflareWorker is the same preparation as a plain function, for code that builds its own options
 * before a fetch it doesn't hand to Http, as a database driver's does.
 */

// Dependencies - Nexus
import type { HttpAdapterInterface } from '@nexus/source/protocols/Http';
import { HttpNativeAdapter } from '@nexus/source/protocols/http/HttpNativeAdapter';

// The request options a Worker's runtime refuses or has no meaning for.
const refusedOptions = ['cache', 'credentials', 'mode'] as const;

// Headers that describe one connection, the runtime's to set rather than a request's to carry.
const hopByHopHeaders = [
    'connection',
    'keep-alive',
    'proxy-connection',
    'transfer-encoding',
    'upgrade',
    'http2-settings',
    'te',
    'trailer',
    'proxy-authenticate',
    'proxy-authorization',
    'host',
    'content-length',
];

/**
 * The request options a Worker's fetch takes: every option given, its `cf` settings and `duplex` among them, without
 * `cache`, `credentials` and `mode`, and with the hop-by-hop headers taken off a copy of the headers. The options
 * given are left as they were.
 *
 * @example
 * const response = await fetch(url, requestOptionsForCloudflareWorker({ method: 'POST', cache: 'no-store', body }));
 */
export function requestOptionsForCloudflareWorker(options: RequestInit = {}): RequestInit {
    // Carry every option through and delete only the refused ones, since a list of options to keep would drop the
    // Worker's own, `cf`, and `duplex` for a streamed body, which callers set on purpose.
    const prepared: RequestInit = { ...options };
    for(const option of refusedOptions) {
        delete prepared[option];
    }

    if(options.headers !== undefined) {
        const headers = new Headers(options.headers);
        for(const header of hopByHopHeaders) {
            headers.delete(header);
        }
        prepared.headers = headers;
    }

    return prepared;
}

/**
 * An adapter that asks through http with each request's options prepared for a Worker. The Worker's own is
 * HttpCloudflareWorkerAdapter, over the runtime's fetch; this makes one over another adapter, as a test's.
 */
export function httpCloudflareWorkerAdapterOver(http: HttpAdapterInterface): HttpAdapterInterface {
    return {
        fetch: function(input, initial) {
            return http.fetch(input, requestOptionsForCloudflareWorker(initial));
        },
    };
}

/**
 * A Cloudflare Worker's fetch, the CloudflareWorker environment's http: the runtime's own, read at each call as
 * HttpNativeAdapter reads it, asked with the options a Worker takes. Hand its fetch to a library that would otherwise
 * call the runtime's fetch with options it refuses, rather than replacing the runtime's: this adapter asks through that
 * one.
 *
 * @example
 * const client = new PlanetScaleClient({ url, fetch: HttpCloudflareWorkerAdapter.fetch });
 */
export const HttpCloudflareWorkerAdapter: HttpAdapterInterface = httpCloudflareWorkerAdapterOver(HttpNativeAdapter);
