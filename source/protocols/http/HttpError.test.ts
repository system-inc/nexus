// Dependencies - Nexus
import {
    httpErrorFromJson,
    httpErrorFromResponse,
    messageFromHttpErrorBody,
} from '@nexus/source/protocols/http/HttpError';

function failedResponse(body: string, status: number, statusText: string, contentType = 'application/json'): Response {
    return new Response(body, { status, statusText, headers: { 'content-type': contentType } });
}

describe('httpErrorFromResponse', function() {
    it('takes its message from a string error, the shape this app answers with', async function() {
        const error = await httpErrorFromResponse(
            failedResponse('{"error":"A reply body is required."}', 400, 'Bad Request'),
        );
        expect(error.message).toBe('A reply body is required.');
        expect(error.statusCode).toBe(400);
        expect(error.statusText).toBe('Bad Request');
    });

    it('takes its message from an error object carrying a message, the shape OpenAI and Google answer with', async function() {
        const error = await httpErrorFromResponse(
            failedResponse(
                '{"error":{"message":"The model does not exist","type":"invalid_request_error"}}',
                404,
                'Not Found',
            ),
        );
        expect(error.message).toBe('The model does not exist');
    });

    it('takes its message from a top-level message', async function() {
        const error = await httpErrorFromResponse(
            failedResponse('{"message":"Rate limit exceeded"}', 429, 'Too Many Requests'),
        );
        expect(error.message).toBe('Rate limit exceeded');
    });

    it('falls back to the status text when the body states no message', async function() {
        const error = await httpErrorFromResponse(failedResponse('{"detail":"elsewhere"}', 502, 'Bad Gateway'));
        expect(error.message).toBe('Bad Gateway');
    });

    it('falls back to the status text for an empty message rather than showing nothing', async function() {
        const error = await httpErrorFromResponse(failedResponse('{"error":"  "}', 500, 'Internal Server Error'));
        expect(error.message).toBe('Internal Server Error');
    });

    it('falls back to the status text when the body is not JSON', async function() {
        const error = await httpErrorFromResponse(
            failedResponse('<html>gateway</html>', 504, 'Gateway Timeout', 'text/html'),
        );
        expect(error.message).toBe('Gateway Timeout');
        expect(error.statusCode).toBe(504);
    });
});

describe('httpErrorFromJson', function() {
    it('takes its message from the body it was handed', function() {
        const response = new Response(null, { status: 400, statusText: 'Bad Request' });
        expect(httpErrorFromJson(response, { error: 'messageId is required.' }).message).toBe('messageId is required.');
        expect(httpErrorFromJson(response, {}).message).toBe('Bad Request');
    });
});

describe('messageFromHttpErrorBody', function() {
    it('prefers a string error, then an error message, then a top-level message', function() {
        expect(messageFromHttpErrorBody({ error: 'first', message: 'third' })).toBe('first');
        expect(messageFromHttpErrorBody({ error: { message: 'second' }, message: 'third' })).toBe('second');
        expect(messageFromHttpErrorBody({ error: { code: 7 }, message: 'third' })).toBe('third');
    });

    it('states nothing for a body that is not an object, or names no message', function() {
        expect(messageFromHttpErrorBody('just text')).toBeUndefined();
        expect(messageFromHttpErrorBody(null)).toBeUndefined();
        expect(messageFromHttpErrorBody({ error: 7 })).toBeUndefined();
    });
});
