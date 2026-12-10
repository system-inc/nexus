/*
 * Stand-ins for a fetch's Response and its Headers, for a test of an HTTP client that answers its fetch itself: a
 * response with a failing status, a body that rejects as it's read, a header lookup the test watches. A real Response
 * can't be any of those, since it derives ok from its status, reads its body from a stream rather than a function, and
 * offers nothing to watch. So these are partial on purpose, typed as the whole where a client takes one, and the gap
 * is stated here, once, rather than with a cast at every test that builds one.
 */

/**
 * What a stand-in Response holds: the members an HTTP client under test reads. Each is optional, since a webhook's
 * client reads text, an API's client reads json, and only a client's rate-limit path reads headers, and a stand-in
 * holds only what its test exercises.
 */
export interface TestHttpResponseOptionsInterface {
    // Whether the status is a success, by default as a real Response derives it, so a stand-in can't call a 500 fine.
    // Give it only to test a client that reads ok and status apart.
    ok?: boolean;
    // 200 by default, or 500 when ok is given as false.
    status?: number;
    statusText?: string;
    // Answers unknown, as a real Response's json does: the body is the wire's until something checks it.
    json?: () => Promise<unknown>;
    text?: () => Promise<string>;
    headers?: Response['headers'];
    body?: Response['body'];
    bodyUsed?: boolean;
}

/**
 * A stand-in Response holding the members given, and ok and status derived as a real one derives them.
 *
 * @example
 * const response = testHttpResponse({ status: 429, text: () => Promise.resolve('slow down') });
 */
export function testHttpResponse(options: TestHttpResponseOptionsInterface = {}): Response {
    const status = options.status ?? (options.ok === false ? 500 : 200);

    // Built with each member's readonly taken off, since nearly every member of Response is readonly, so each
    // assignment below is still checked against the member's real type.
    const response: { -readonly [Member in keyof Response]?: Response[Member] } = {
        ok: options.ok ?? (status >= 200 && status < 300),
        status,
        statusText: options.statusText ?? '',
    };
    if(options.json !== undefined) {
        response.json = options.json;
    }
    if(options.text !== undefined) {
        response.text = options.text;
    }
    if(options.headers !== undefined) {
        response.headers = options.headers;
    }
    if(options.body !== undefined) {
        response.body = options.body;
    }
    if(options.bodyUsed !== undefined) {
        response.bodyUsed = options.bodyUsed;
    }

    // A partial Response, which a client under test reads only the given members of, as the file's comment says.
    return response as Response;
}

/**
 * A stand-in Headers answering get alone, for a client that reads one header, a rate limit's Retry-After, where the
 * test answers null for a header a real Headers would simply lack, or watches the lookup.
 *
 * @example
 * const headers = testHttpHeaders((name) => (name === 'Retry-After' ? '5' : null));
 */
export function testHttpHeaders(get: (name: string) => string | null): Headers {
    // A partial Headers, answering get alone, as the file's comment says.
    return { get } as Headers;
}
