// Dependencies - Nexus
import { BaseErrorSerializer } from '@nexus/source/errors/BaseErrorSerializer';
import type { BaseErrorDataInterface } from '@nexus/source/errors/types/BaseErrorData';
import { HttpHeaderContentType } from '@nexus/source/protocols/http/HttpHeaders';
import { responseBodyText } from '@nexus/source/protocols/http/HttpRequest';
import { isMediaTypeJson, isMediaTypeText } from '@nexus/source/protocols/http/MediaType';
import { decodeJson } from '@nexus/source/structured-text/json/Json';

export class HttpError extends Error {
    // The HTTP headers of the response.
    readonly headers: Record<string, string>;

    // The HTTP status code of the response.
    readonly statusCode: number;

    // The HTTP status text of the response, kept here because the message may carry the server's own words instead.
    readonly statusText: string;

    // The cause of this error.
    override readonly cause?: BaseErrorDataInterface;

    /*
     * The message is the server's own description of the failure when its body carried one, and the status text
     * otherwise. A caller showing `error.message` then shows "A reply body is required." rather than "Bad Request",
     * which is the difference between a user who can act on the error and one who cannot.
     */
    constructor(
        statusCode: number,
        statusText: string,
        headers: Record<string, string> = {},
        cause?: BaseErrorDataInterface,
        message?: string,
    ) {
        super(message ?? statusText);
        this.name = 'HttpError';
        this.statusCode = statusCode;
        this.statusText = statusText;
        this.headers = headers;
        this.cause = cause;
    }
}

/*
 * The message an error body states about itself, from the three shapes servers use for it: a string `error`
 * (`{ "error": "A reply body is required." }`, this app's routes), an object `error` carrying a `message`
 * (`{ "error": { "message": "..." } }`, OpenAI and Google), or a top-level `message`. Undefined when the body
 * states none, so the status text stands. An empty or non-string value counts as none, since an empty message
 * would read worse than the status it replaced.
 */
export function messageFromHttpErrorBody(body: unknown): string | undefined {
    if(typeof body !== 'object' || body === null) {
        return undefined;
    }
    const nonEmptyString = function(value: unknown): string | undefined {
        return typeof value === 'string' && value.trim() !== '' ? value : undefined;
    };
    if('error' in body) {
        const stringError = nonEmptyString(body.error);
        if(stringError !== undefined) {
            return stringError;
        }
        if(typeof body.error === 'object' && body.error !== null && 'message' in body.error) {
            const nestedMessage = nonEmptyString(body.error.message);
            if(nestedMessage !== undefined) {
                return nestedMessage;
            }
        }
    }
    if('message' in body) {
        return nonEmptyString(body.message);
    }
    return undefined;
}

export function httpErrorFromJson(response: Response, body: unknown): HttpError {
    const headers: Record<string, string> = {};
    for(const [key, value] of response.headers.entries()) {
        headers[key.toLowerCase()] = value;
    }

    return new HttpError(
        response.status,
        response.statusText,
        headers,
        new BaseErrorSerializer(body).toClientErrorData(),
        messageFromHttpErrorBody(body),
    );
}

export async function httpErrorFromResponse(response: Response): Promise<HttpError> {
    const headers: Record<string, string> = {};
    for(const [key, value] of response.headers.entries()) {
        headers[key.toLowerCase()] = value;
    }

    let cause;
    let message: string | undefined;
    const mediaType = response.headers.get(HttpHeaderContentType) ?? '';
    // A body that can't be read, or doesn't parse as the JSON it claims, leaves the error without a cause; the status
    // still says what failed.
    if(isMediaTypeJson(mediaType)) {
        const responseText = await responseBodyText(response);
        const parsed = responseText === undefined ? undefined : decodeJson(responseText, 'the error response body');
        if(parsed?.outcome === 'Decoded') {
            cause = new BaseErrorSerializer(parsed.value).error;
            message = messageFromHttpErrorBody(parsed.value);
        }
    }
    else if(isMediaTypeText(mediaType)) {
        const responseText = await responseBodyText(response);
        if(responseText !== undefined) {
            cause = new BaseErrorSerializer(responseText).error;
        }
    }

    return new HttpError(response.status, response.statusText, headers, cause, message);
}
