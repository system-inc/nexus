// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

// Dependencies - Nexus
import { HttpError } from '@nexus/source/protocols/http/HttpError';
import { JsonRpcClient } from '@nexus/source/protocols/json-rpc/JsonRpcClient';
import { JsonRpcError } from '@nexus/source/protocols/json-rpc/JsonRpcError';
import { parseJsonOrThrow } from '@nexus/source/structured-text/json/Json';
import { isString } from '@nexus/source/validation/Guard';
import { Schema } from '@nexus/source/validation/schema/Schema';

// The tests answer from a stand-in for fetch, so nothing touches the network.
const realFetch = globalThis.fetch;

const requestSchema = Schema.object({ id: Schema.number(), method: Schema.string() });

afterEach(function() {
    globalThis.fetch = realFetch;
});

// Replace fetch with answers built from each request body in turn, recording the bodies.
function answerWith(answers: ((body: { id: number; method: string }) => Response)[]): unknown[] {
    const bodies: unknown[] = [];
    let call = 0;
    globalThis.fetch = function(_: string | URL | Request, init?: RequestInit) {
        if(typeof init?.body !== 'string') {
            return Promise.reject(new Error("the client sent a body that isn't a string"));
        }
        const body = parseJsonOrThrow(init.body, 'JSON-RPC request', requestSchema);
        bodies.push(body);
        const answer = answers[call++];
        if(answer === undefined) {
            return Promise.reject(new Error('more calls than answers'));
        }
        return Promise.resolve(answer(body));
    };
    return bodies;
}

function json(value: unknown, status = 200): Response {
    return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
}

const client = new JsonRpcClient({ url: 'https://rpc.example.test' });

void test('a call posts a JSON-RPC 2.0 request and returns the checked result', async function() {
    const bodies = answerWith([(body) => json({ jsonrpc: '2.0', id: body.id, result: '0x92' })]);
    NodeAssert.equal(await client.call('eth_chainId', [], isString), '0x92');
    // eslint-disable-next-line nexus/consistency-no-abbreviated-identifier -- JSON-RPC's own field name
    NodeAssert.deepEqual(bodies[0], { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] });
});

void test('the server’s error answer becomes a JsonRpcError with its code, and is never retried', async function() {
    const bodies = answerWith([
        (body) => json({ jsonrpc: '2.0', id: body.id, error: { code: -32000, message: 'nonce too low', data: 'x' } }),
    ]);
    await NodeAssert.rejects(
        client.call('eth_sendRawTransaction', ['0x02'], isString, { retries: 3 }),
        function(error) {
            NodeAssert.ok(error instanceof JsonRpcError);
            NodeAssert.equal(error.code, -32000);
            NodeAssert.equal(error.data, 'x');
            NodeAssert.match(error.message, /eth_sendRawTransaction failed with JSON-RPC error -32000: nonce too low/);
            return true;
        },
    );
    NodeAssert.equal(bodies.length, 1);
});

void test('a 503 is retried when the caller asks, and a send that asks for none gets none', async function() {
    const unavailable = (): Response => new Response('busy', { status: 503, statusText: 'Service Unavailable' });
    const bodies = answerWith([unavailable, (body) => json({ jsonrpc: '2.0', id: body.id, result: '0x1' })]);
    NodeAssert.equal(await client.call('eth_blockNumber', [], isString, { retries: 2 }), '0x1');
    NodeAssert.equal(bodies.length, 2);

    answerWith([unavailable]);
    await NodeAssert.rejects(client.call('eth_blockNumber', [], isString), HttpError);
});

void test('an answer for another id, of the wrong shape, or with neither result nor error is refused', async function() {
    answerWith([() => json({ jsonrpc: '2.0', id: 999, result: '0x1' })]);
    await NodeAssert.rejects(client.call('eth_blockNumber', [], isString), /answered id 999/);
    answerWith([(body) => json({ jsonrpc: '2.0', id: body.id, result: 12 })]);
    await NodeAssert.rejects(client.call('eth_blockNumber', [], isString), /unexpected shape/);
    answerWith([(body) => json({ jsonrpc: '2.0', id: body.id })]);
    await NodeAssert.rejects(client.call('eth_blockNumber', [], isString), /neither a result nor an error/);
    answerWith([() => json({ hello: 'world' })]);
    await NodeAssert.rejects(client.call('eth_blockNumber', [], isString), /not the expected shape/);
});
