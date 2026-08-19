/**
 * Prepares a request for Cloudflare by removing properties that are not supported.
 * This is necessary because Cloudflare Workers do not support certain fetch options.
 */
export function prepareCloudflareRequest(initial?: RequestInit, warn = true): RequestInit {
    const source = initial ?? {};

    // Carry every field through, then delete only the options workerd doesn't
    // support (cache/mode/credentials). A fixed-allowlist clone would silently
    // drop Cloudflare-specific members like `cf` (per-request CF settings) and
    // `duplex` (streaming request bodies), which callers legitimately set.
    const out: RequestInit = { ...source };

    for(const key of ['cache', 'credentials', 'mode'] as const) {
        // Warn only for a truthy value the caller actually set; always drop the
        // key (the spread copies explicit `undefined` too)
        if(source[key]) {
            warnKey(key, warn);
        }
        delete out[key];
    }

    // Clone & sanitize headers
    if(source.headers) {
        const headers = new Headers(source.headers);
        stripHopByHopHeaders(headers);
        out.headers = headers;
    }

    return out;
}

function stripHopByHopHeaders(headers: Headers) {
    const hopHeaders = [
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
    for(const hopHeaderName of hopHeaders) {
        headers.delete(hopHeaderName);
    }
}

function warnKey(key: string, warn = true) {
    if(warn) {
        console.warn(`Unsupported \`${key}\` fetch option used in Cloudflare Workers; removed.`);
    }
}
