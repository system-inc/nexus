/*
 * HttpJson - read a JSON body at an HTTP boundary through a guard, so what comes back is the shape the guard
 * checked rather than one a cast claimed.
 *
 * `(await response.json()) as X` compiles and checks nothing: the type is gone at runtime, and a body of any
 * other shape walks in as an X until something far from the boundary trips on it. These read the body as text,
 * parse it through parseJson with the guard, and hand back the guard's type. Define the shape once, as the guard,
 * and take its type from it (`GuardedType<typeof isX>`), so there is no second interface to drift from it.
 */

// Dependencies - Nexus
import { httpErrorFromResponse } from '@nexus/source/protocols/http/HttpError';
import { type JsonParseOutcomeType, parseJson } from '@nexus/source/structured-text/json/Json';
import type { GuardType } from '@nexus/source/validation/Guard';

/**
 * A response's JSON body as the guard's shape.
 *
 * A response that is not OK throws its HttpError, the same as `httpErrorFromResponse`, so a caller needs no
 * status check of its own. A body that is not JSON, or not that shape, throws an Error naming `context` (the
 * response's URL when none is given): a vendor that changed its response is refused at the edge, by name.
 *
 * @example
 * const data = await readJsonResponse(response, isAssigneeSuggestions);
 */
export async function readJsonResponse<ValueType>(
    response: Response,
    isValue: GuardType<ValueType>,
    context?: string,
): Promise<ValueType> {
    if(!response.ok) {
        throw await httpErrorFromResponse(response);
    }
    const parseOutcome = parseJson(
        await response.text(),
        context ?? `response from ${response.url || 'the server'}`,
        isValue,
    );
    if(parseOutcome.outcome === 'Invalid') {
        throw new Error(parseOutcome.message);
    }
    return parseOutcome.value;
}

/**
 * A request's JSON body checked against the guard, as parseJson's outcome, for a route to answer.
 *
 * An outcome rather than a throw, because a malformed body is the client's mistake and the route's answer to it
 * is a 400 it writes itself, beside its other answers, not an exception for something else to translate.
 *
 * @example
 * const bodyOutcome = await readJsonRequest(request, isRenameBody);
 * if(bodyOutcome.outcome === 'Invalid') return NextResponse.json({ error: bodyOutcome.message }, { status: 400 });
 */
export async function readJsonRequest<ValueType>(
    request: Request,
    isValue: GuardType<ValueType>,
): Promise<JsonParseOutcomeType<ValueType>> {
    return parseJson(await request.text(), 'request body', isValue);
}
