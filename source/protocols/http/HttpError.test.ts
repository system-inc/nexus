// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    httpErrorFromJson,
    httpErrorFromResponse,
    messageFromHttpErrorBody,
} from '@nexus/source/protocols/http/HttpError';
import { Test } from '@nexus/source/testing/Test';

function failedResponse(body: string, status: number, statusText: string, contentType = 'application/json'): Response {
    return new Response(body, { status, statusText, headers: { 'content-type': contentType } });
}

Test.group('httpErrorFromResponse', function() {
    Test.case('takes its message from a string error, the shape this app answers with', async function() {
        const error = await httpErrorFromResponse(
            failedResponse('{"error":"A reply body is required."}', 400, 'Bad Request'),
        );
        Assert.equal(error.message, 'A reply body is required.');
        Assert.equal(error.statusCode, 400);
        Assert.equal(error.statusText, 'Bad Request');
    });

    Test.case(
        'takes its message from an error object carrying a message, the shape OpenAI and Google answer with',
        async function() {
            const error = await httpErrorFromResponse(
                failedResponse(
                    '{"error":{"message":"The model does not exist","type":"invalid_request_error"}}',
                    404,
                    'Not Found',
                ),
            );
            Assert.equal(error.message, 'The model does not exist');
        },
    );

    Test.case('takes its message from a top-level message', async function() {
        const error = await httpErrorFromResponse(
            failedResponse('{"message":"Rate limit exceeded"}', 429, 'Too Many Requests'),
        );
        Assert.equal(error.message, 'Rate limit exceeded');
    });

    Test.case('falls back to the status text when the body states no message', async function() {
        const error = await httpErrorFromResponse(failedResponse('{"detail":"elsewhere"}', 502, 'Bad Gateway'));
        Assert.equal(error.message, 'Bad Gateway');
    });

    Test.case('falls back to the status text for an empty message rather than showing nothing', async function() {
        const error = await httpErrorFromResponse(failedResponse('{"error":"  "}', 500, 'Internal Server Error'));
        Assert.equal(error.message, 'Internal Server Error');
    });

    Test.case('falls back to the status text when the body is not JSON', async function() {
        const error = await httpErrorFromResponse(
            failedResponse('<html>gateway</html>', 504, 'Gateway Timeout', 'text/html'),
        );
        Assert.equal(error.message, 'Gateway Timeout');
        Assert.equal(error.statusCode, 504);
    });
});

Test.group('httpErrorFromJson', function() {
    Test.case('takes its message from the body it was handed', function() {
        const response = new Response(null, { status: 400, statusText: 'Bad Request' });
        Assert.equal(
            httpErrorFromJson(response, { error: 'messageId is required.' }).message,
            'messageId is required.',
        );
        Assert.equal(httpErrorFromJson(response, {}).message, 'Bad Request');
    });
});

Test.group('messageFromHttpErrorBody', function() {
    Test.case('prefers a string error, then an error message, then a top-level message', function() {
        Assert.equal(messageFromHttpErrorBody({ error: 'first', message: 'third' }), 'first');
        Assert.equal(messageFromHttpErrorBody({ error: { message: 'second' }, message: 'third' }), 'second');
        Assert.equal(messageFromHttpErrorBody({ error: { code: 7 }, message: 'third' }), 'third');
    });

    Test.case('states nothing for a body that is not an object, or names no message', function() {
        Assert.missing(messageFromHttpErrorBody('just text'));
        Assert.missing(messageFromHttpErrorBody(null));
        Assert.missing(messageFromHttpErrorBody({ error: 7 }));
    });
});
