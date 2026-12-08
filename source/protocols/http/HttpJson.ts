/*
 * HttpJson - read a JSON body at an HTTP boundary through a schema, so what comes back is the shape the schema
 * checked rather than one a cast claimed.
 *
 * `(await response.json()) as X` compiles and checks nothing: the type is gone at runtime, and a body of any
 * other shape walks in as an X until something far from the boundary trips on it. These read the body as text,
 * parse it through decodeJson with the schema, and hand back the schema's type. Define the shape once, as the schema,
 * and take its type from it (`SchemaOutputType<typeof XSchema>`), so there is no second interface to drift from it.
 */

// Dependencies - Nexus
import { Utf8StreamDecoder } from '@nexus/source/encoding/Utf8StreamDecoder';
import { httpErrorFromResponse } from '@nexus/source/protocols/http/HttpError';
import { decodeJson, type JsonDecodeOutcomeType } from '@nexus/source/structured-text/json/Json';
import type { CheckableType } from '@nexus/source/validation/Guard';

/**
 * A response's JSON body as the schema's shape.
 *
 * A response that is not OK throws its HttpError, the same as `httpErrorFromResponse`, so a caller needs no
 * status check of its own. A body that is not JSON, or not that shape, throws an Error naming `context` (the
 * response's URL when none is given): a vendor that changed its response is refused at the edge, by name.
 *
 * @example
 * const data = await readJsonResponse(response, AssigneeSuggestionsSchema);
 */
export async function readJsonResponse<ValueType>(
    response: Response,
    isValue: CheckableType<ValueType>,
    context?: string,
): Promise<ValueType> {
    if(!response.ok) {
        throw await httpErrorFromResponse(response);
    }
    const decodeOutcome = decodeJson(
        await response.text(),
        context ?? `response from ${response.url || 'the server'}`,
        isValue,
    );
    if(decodeOutcome.outcome === 'Invalid') {
        throw new Error(decodeOutcome.message);
    }
    return decodeOutcome.value;
}

/**
 * A request's JSON body checked against the schema, as decodeJson's outcome, for a route to answer.
 *
 * An outcome rather than a throw, because a malformed body is the client's mistake and the route's answer to it
 * is a 400 it writes itself, beside its other answers, not an exception for something else to translate.
 *
 * @example
 * const bodyOutcome = await readJsonRequest(request, RenameBodySchema);
 * if(bodyOutcome.outcome === 'Invalid') return NextResponse.json({ error: bodyOutcome.message }, { status: 400 });
 */
export async function readJsonRequest<ValueType>(
    request: Request,
    isValue: CheckableType<ValueType>,
): Promise<JsonDecodeOutcomeType<ValueType>> {
    return decodeJson(await request.text(), 'request body', isValue);
}

export interface ReadRequestTextOptionsInterface {
    // The most bytes of body to read. A body larger than this answers null.
    maximumBytes: number;
}

/**
 * A request's body as text, read no further than `maximumBytes`, or null when the body is larger.
 *
 * request.text() reads a body whole whatever its size, so a route that takes one has no bound on what
 * a client can make it hold. This checks a Content-Length first and answers null without reading a
 * byte when it is over the cap, then counts bytes as the chunks arrive, since a client can omit the
 * header or understate it, and cancels the body the moment the count passes the cap. Null is the
 * caller's cue for a 413. The bytes decode as UTF-8 the way request.text() decodes them. A request
 * without a body reads as the empty string.
 *
 * @example
 * const text = await readRequestText(request, { maximumBytes: 1024 * 1024 });
 * if(text === null) return new Response('Request body too large', { status: 413 });
 */
export async function readRequestText(
    request: Request,
    options: ReadRequestTextOptionsInterface,
): Promise<string | null> {
    const declaredLength = Number(request.headers.get('content-length') ?? Number.NaN);
    if(Number.isFinite(declaredLength) && declaredLength > options.maximumBytes) {
        await request.body?.cancel();
        return null;
    }
    if(!request.body) return '';

    const bodyReader = request.body.getReader();
    const decoder = new Utf8StreamDecoder();
    let byteCount = 0;
    let text = '';
    while(true) {
        // Typed as a byte stream's read is: a request body's chunks are bytes.
        const chunk: Awaited<ReturnType<ReadableStreamDefaultReader<Uint8Array>['read']>> = await bodyReader.read();
        if(chunk.done) return text + decoder.finish();
        byteCount += chunk.value.byteLength;
        if(byteCount > options.maximumBytes) {
            await bodyReader.cancel();
            return null;
        }
        text += decoder.decode(chunk.value);
    }
}
