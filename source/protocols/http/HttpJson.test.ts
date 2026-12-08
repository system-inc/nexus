// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { HttpError } from '@nexus/source/protocols/http/HttpError';
import { readJsonRequest, readJsonResponse, readRequestText } from '@nexus/source/protocols/http/HttpJson';
import { Test } from '@nexus/source/testing/Test';
import { Schema } from '@nexus/source/validation/schema/Schema';

const greetingSchema = Schema.object({ name: Schema.string(), count: Schema.number() });

function jsonResponse(body: string, status = 200): Response {
    return new Response(body, { status, headers: { 'content-type': 'application/json' } });
}

Test.group('readJsonResponse', function() {
    Test.case('returns the body as the schema checked it', async function() {
        const greeting = await readJsonResponse(jsonResponse('{"name":"Jane","count":2}'), greetingSchema);
        Assert.equal(greeting, { name: 'Jane', count: 2 });
    });

    Test.case('throws the HttpError of a response that is not OK', async function() {
        const reading = readJsonResponse(jsonResponse('{"message":"nope"}', 503), greetingSchema);
        Assert.instanceOf(await Assert.rejects(reading), HttpError);
        const notFound = await Assert.rejects(readJsonResponse(jsonResponse('{}', 404), greetingSchema));
        Assert.instanceOf(notFound, HttpError);
        Assert.equal(notFound.statusCode, 404);
    });

    Test.case('refuses a body of another shape, naming where it came from', async function() {
        const reading = readJsonResponse(
            jsonResponse('{"name":"Jane","count":"two"}'),
            greetingSchema,
            'greeting service',
        );
        await Assert.rejects(reading, { message: /greeting service: valid JSON, but not the expected shape/u });
    });

    Test.case('refuses a body that is not JSON', async function() {
        await Assert.rejects(readJsonResponse(jsonResponse('<html>'), greetingSchema, 'greeting service'), {
            message: /greeting service: not valid JSON/u,
        });
    });
});

Test.group('readJsonRequest', function() {
    function jsonRequest(body: string): Request {
        return new Request('https://example.com/greetings', { method: 'POST', body });
    }

    Test.case('reads a body of the schema shape as Parsed', async function() {
        const outcome = await readJsonRequest(jsonRequest('{"name":"Jane","count":2}'), greetingSchema);
        Assert.equal(outcome, { outcome: 'Decoded', value: { name: 'Jane', count: 2 } });
    });

    Test.case('reads a body of another shape as Invalid, for the route to answer with a 400', async function() {
        const outcome = await readJsonRequest(jsonRequest('{"name":7}'), greetingSchema);
        Assert.equal(outcome, {
            outcome: 'Invalid',
            message: 'request body: valid JSON, but not the expected shape',
        });
    });
});

Test.group('readRequestText', function() {
    // A body that hands out one kilobyte per pull, forever, and counts the pulls.
    function endlessBody(): { body: ReadableStream<Uint8Array>; pullCount: () => number; isCancelled: () => boolean } {
        let pulls = 0;
        let cancelled = false;
        const body = new ReadableStream<Uint8Array>(
            {
                pull(controller) {
                    pulls += 1;
                    controller.enqueue(new Uint8Array(1024).fill(0x61));
                },
                cancel() {
                    cancelled = true;
                },
            },
            { highWaterMark: 0 },
        );
        return {
            body,
            pullCount: function() {
                return pulls;
            },
            isCancelled: function() {
                return cancelled;
            },
        };
    }

    function streamingRequest(body: ReadableStream<Uint8Array>, headers: HeadersInit = {}): Request {
        return new Request('https://example.com/route', {
            method: 'POST',
            body,
            headers,
            duplex: 'half',
        } as RequestInit);
    }

    Test.case('reads a body within the cap, multi-byte characters intact', async function() {
        const request = new Request('https://example.com/route', { method: 'POST', body: 'café and more' });
        Assert.equal(await readRequestText(request, { maximumBytes: 1024 }), 'café and more');
    });

    Test.case('reads a character split across chunks whole', async function() {
        const encoded = utf8ToBytes('caf\u00e9');
        const splitIndex = encoded.length - 1;
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(encoded.slice(0, splitIndex));
                controller.enqueue(encoded.slice(splitIndex));
                controller.close();
            },
        });
        Assert.equal(await readRequestText(streamingRequest(body), { maximumBytes: 1024 }), 'caf\u00e9');
    });

    Test.case('reads a request without a body as the empty string', async function() {
        Assert.equal(await readRequestText(new Request('https://example.com/route'), { maximumBytes: 10 }), '');
    });

    Test.case('answers null without reading past the cap, and cancels the body', async function() {
        const endless = endlessBody();
        Assert.equal(await readRequestText(streamingRequest(endless.body), { maximumBytes: 4 * 1024 }), null);
        // Four kilobytes fit, the fifth passes the cap, and nothing is pulled after it.
        Assert.equal(endless.pullCount(), 5);
        Assert.equal(endless.isCancelled(), true);
    });

    Test.case('answers null from an over-cap Content-Length before reading a byte', async function() {
        const endless = endlessBody();
        const request = streamingRequest(endless.body, { 'content-length': '1000000' });
        Assert.equal(await readRequestText(request, { maximumBytes: 1024 }), null);
        Assert.equal(endless.pullCount(), 0);
    });

    Test.case('counts bytes even when a Content-Length understates them', async function() {
        const endless = endlessBody();
        const request = streamingRequest(endless.body, { 'content-length': '10' });
        Assert.equal(await readRequestText(request, { maximumBytes: 2 * 1024 }), null);
        Assert.equal(endless.pullCount(), 3);
    });
});
