// Dependencies - Nexus
import { BaseErrorSerializer } from '@nexus/source/errors/BaseErrorSerializer';
import type { BaseErrorDataType } from '@nexus/source/errors/types/BaseErrorData';
import { HttpHeaderContentType } from '@nexus/source/protocols/http/HttpHeaders';
import { isMediaTypeJson, isMediaTypeText } from '@nexus/source/protocols/http/MediaType';

export class HttpError extends Error {
    // The HTTP headers of the response.
    readonly headers: Record<string, string>;

    // The HTTP status code of the response.
    readonly statusCode: number;

    // The cause of this error.
    override readonly cause?: BaseErrorDataType;

    constructor(
        statusCode: number,
        statusText: string,
        headers: Record<string, string> = {},
        cause?: BaseErrorDataType,
    ) {
        super(statusText);
        this.name = 'HttpError';
        this.statusCode = statusCode;
        this.headers = headers;
        this.cause = cause;
    }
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
    );
}

export async function httpErrorFromResponse(response: Response): Promise<HttpError> {
    const headers: Record<string, string> = {};
    for(const [key, value] of response.headers.entries()) {
        headers[key.toLowerCase()] = value;
    }

    let cause;
    const mediaType = response.headers.get(HttpHeaderContentType) ?? '';
    if(isMediaTypeJson(mediaType)) {
        try {
            const responseJson = await response.json();
            cause = new BaseErrorSerializer(responseJson).error;
        }
        catch {
            // A body that does not parse as the JSON it claims leaves the error without a cause; the status still
            // says what failed.
        }
    }
    else if(isMediaTypeText(mediaType)) {
        try {
            const responseText = await response.text();
            cause = new BaseErrorSerializer(responseText).error;
        }
        catch {
            // An unreadable body leaves the error without a cause; the status still says what failed.
        }
    }

    return new HttpError(response.status, response.statusText, headers, cause);
}
