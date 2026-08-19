/**
 * Builds a stand-in `Response` for a unit test that stubs `fetch`.
 *
 * Why this exists. Every test that mocks an HTTP client needs a fake response,
 * and each one used to build its own with a double cast:
 *
 *     } as unknown as Response;
 *
 * `as unknown as X` disables type checking completely, so twenty-five of those
 * across seven files meant a typo in `statusText` or a `text` that returned the
 * wrong shape would sail through, and the fixture could keep claiming to be a
 * `Response` long after it had stopped resembling one. A test suite that cannot
 * feel a type change is not covering it.
 *
 * The one cast that remains, and why it is not a lie. `Response` is a class with
 * roughly twenty members: `body`, `bodyUsed`, `clone`, `arrayBuffer`, `blob`,
 * `formData`, `redirected`, `type`, `url`, and more. A driver under test reads
 * at most four of them, and constructing a real `Response` is not an option
 * either: the code paths being exercised are the error paths, and a real
 * `Response` will not let a test set `ok: false` alongside a `status` that the
 * spec disallows, nor hand back a `jest.fn()` whose call count the test then
 * asserts on. So the fixture is genuinely a partial `Response`, and no amount of
 * typing makes it a whole one.
 *
 * What changes is that the incompleteness is stated once, here, in a function
 * whose parameters are fully checked, instead of twenty-five times at call sites
 * where the cast silenced every error rather than the one that was justified.
 * Callers now get real checking on the fields they actually set.
 */
export function createHttpTestResponse(options: HttpTestResponseOptions = {}): Response {
    const status = options.status ?? (options.ok === false ? 500 : 200);

    /*
     * Built as a `-readonly` mapped type rather than `Partial<Response>` because
     * almost every member of `Response` is readonly on the real class, so a
     * plain `Partial` cannot be assembled field by field. Stripping the modifier
     * for the duration of construction keeps every assignment below checked
     * against the real member types, which is the whole reason this function
     * exists.
     */
    const response: { -readonly [Key in keyof Response]?: Response[Key] } = {
        // `ok` is derived from `status` the way the real `Response` derives it,
        // so a fixture cannot accidentally claim a 500 is fine. A test that
        // genuinely needs the two to disagree passes `ok` explicitly.
        ok: options.ok ?? (status >= 200 && status < 300),
        status: status,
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

    return response as Response;
}

/**
 * The slice of `Response` a stubbed HTTP client actually needs to expose.
 *
 * Every member is optional because different drivers read different fields: a
 * webhook driver reads `text`, an API client reads `json`, and only the
 * rate-limit paths reach for `headers`. Making them optional keeps a fixture
 * honest about what the test is really exercising instead of padding it with
 * values nothing reads.
 */
export interface HttpTestResponseOptions {
    /**
     * Defaults to whether `status` is in the 2xx range, mirroring the real
     * `Response`. Set it explicitly only to test a client that trusts `ok` and
     * `status` independently.
     */
    ok?: boolean;
    // Defaults to 200, or 500 when `ok` is explicitly false.
    status?: number;
    statusText?: string;
    /**
     * Typed as returning `unknown` rather than the caller's payload shape
     * because that is what the real `Response.json` returns: the body is
     * untrusted wire data until something parses it. Tests that hand back a
     * literal get their literal checked at the call site regardless.
     */
    json?: () => Promise<unknown>;
    text?: () => Promise<string>;
    headers?: Response['headers'];
    body?: Response['body'];
    bodyUsed?: boolean;
}

/**
 * Builds a `Headers` stand-in whose only working method is `get`.
 *
 * Drivers that handle rate limiting read exactly one header, `Retry-After`, and
 * a test needs two things a real `Headers` will not give it: the ability to
 * return `null` for a header that a real `Headers` would simply not have, and a
 * spy it can assert the lookup against. So the stub is deliberate rather than
 * lazy.
 *
 * The cast is irreducible for the same reason as the one above. `Headers` has
 * ten members, and implementing `append`, `delete`, `has`, `set`, `forEach`,
 * `keys`, `values`, `entries`, `getSetCookie`, and the iterator just to reach a
 * one-method stub would add nine implementations nothing calls, each one a new
 * chance for the fixture to disagree with the real class. Stating the gap once,
 * here, is more honest than nine bodies of dead code.
 */
export function createHttpTestHeaders(get: (name: string) => string | null): Headers {
    return { get: get } as Headers;
}
