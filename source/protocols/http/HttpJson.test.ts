// Dependencies - Nexus
import { HttpError } from '@nexus/source/protocols/http/HttpError';
import { readJsonRequest, readJsonResponse } from '@nexus/source/protocols/http/HttpJson';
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
