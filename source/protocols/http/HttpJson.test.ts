// Dependencies - Nexus
import { HttpError } from '@nexus/source/protocols/http/HttpError';
import { readJsonRequest, readJsonResponse, readRequestText } from '@nexus/source/protocols/http/HttpJson';
import { Schema } from '@nexus/source/validation/schema/Schema';

const greetingSchema = Schema.object({ name: Schema.string(), count: Schema.number() });

function jsonResponse(body: string, status = 200): Response {
    return new Response(body, { status, headers: { 'content-type': 'application/json' } });
}

describe('readJsonResponse', function() {
    it('returns the body as the schema checked it', async function() {
        const greeting = await readJsonResponse(jsonResponse('{"name":"Jane","count":2}'), greetingSchema);
        expect(greeting).toEqual({ name: 'Jane', count: 2 });
    });

    it('throws the HttpError of a response that is not OK', async function() {
        const reading = readJsonResponse(jsonResponse('{"message":"nope"}', 503), greetingSchema);
        await expect(reading).rejects.toBeInstanceOf(HttpError);
        await expect(readJsonResponse(jsonResponse('{}', 404), greetingSchema)).rejects.toMatchObject({
            statusCode: 404,
        });
    });

    it('refuses a body of another shape, naming where it came from', async function() {
        const reading = readJsonResponse(
            jsonResponse('{"name":"Jane","count":"two"}'),
            greetingSchema,
            'greeting service',
        );
        await expect(reading).rejects.toThrow('greeting service: valid JSON, but not the expected shape');
    });

    it('refuses a body that is not JSON', async function() {
        await expect(readJsonResponse(jsonResponse('<html>'), greetingSchema, 'greeting service')).rejects.toThrow(
            'greeting service: not valid JSON',
        );
    });
});

describe('readJsonRequest', function() {
    function jsonRequest(body: string): Request {
        return new Request('https://example.com/greetings', { method: 'POST', body });
    }

    it('reads a body of the schema shape as Parsed', async function() {
        const outcome = await readJsonRequest(jsonRequest('{"name":"Jane","count":2}'), greetingSchema);
        expect(outcome).toEqual({ outcome: 'Parsed', value: { name: 'Jane', count: 2 } });
    });

    it('reads a body of another shape as Invalid, for the route to answer with a 400', async function() {
        const outcome = await readJsonRequest(jsonRequest('{"name":7}'), greetingSchema);
        expect(outcome).toEqual({
            outcome: 'Invalid',
            message: 'request body: valid JSON, but not the expected shape',
        });
    });
});

describe('readRequestText', function() {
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

    it('reads a body within the cap, multi-byte characters intact', async function() {
        const request = new Request('https://example.com/route', { method: 'POST', body: 'café and more' });
        expect(await readRequestText(request, { maximumBytes: 1024 })).toBe('café and more');
    });

    it('reads a character split across chunks whole', async function() {
        const encoded = new TextEncoder().encode('caf\u00e9');
        const splitIndex = encoded.length - 1;
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(encoded.slice(0, splitIndex));
                controller.enqueue(encoded.slice(splitIndex));
                controller.close();
            },
        });
        expect(await readRequestText(streamingRequest(body), { maximumBytes: 1024 })).toBe('caf\u00e9');
    });

    it('reads a request without a body as the empty string', async function() {
        expect(await readRequestText(new Request('https://example.com/route'), { maximumBytes: 10 })).toBe('');
    });

    it('answers null without reading past the cap, and cancels the body', async function() {
        const endless = endlessBody();
        expect(await readRequestText(streamingRequest(endless.body), { maximumBytes: 4 * 1024 })).toBeNull();
        // Four kilobytes fit, the fifth passes the cap, and nothing is pulled after it.
        expect(endless.pullCount()).toBe(5);
        expect(endless.isCancelled()).toBe(true);
    });

    it('answers null from an over-cap Content-Length before reading a byte', async function() {
        const endless = endlessBody();
        const request = streamingRequest(endless.body, { 'content-length': '1000000' });
        expect(await readRequestText(request, { maximumBytes: 1024 })).toBeNull();
        expect(endless.pullCount()).toBe(0);
    });

    it('counts bytes even when a Content-Length understates them', async function() {
        const endless = endlessBody();
        const request = streamingRequest(endless.body, { 'content-length': '10' });
        expect(await readRequestText(request, { maximumBytes: 2 * 1024 })).toBeNull();
        expect(endless.pullCount()).toBe(3);
    });
});
