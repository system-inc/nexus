// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { isBug } from '@nexus/source/errors/Bug';
import { type FetchableInterface, runWithFetchable } from '@nexus/source/protocols/http/Fetchable';
import { HttpError } from '@nexus/source/protocols/http/HttpError';
import { httpClientOver } from '@nexus/source/protocols/http/HttpRequest';
import { createJsonRpcClient, type JsonRpcClientInterface } from '@nexus/source/protocols/json-rpc/JsonRpcClient';
import { JsonRpcError } from '@nexus/source/protocols/json-rpc/JsonRpcError';
import { JsonRpcRequestError } from '@nexus/source/protocols/json-rpc/JsonRpcRequestError';
import { decodeJsonOrThrow, encodeJson } from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';
import { isString } from '@nexus/source/validation/Guard';
import { Schema } from '@nexus/source/validation/schema/Schema';

const requestSchema = Schema.object({ id: Schema.number(), method: Schema.string() });

// A client whose fetch is a stand-in answering from answers, built from each request body in turn, so nothing touches
// the network. bodies records each request body the client sent.
function answering(answers: ((body: { id: number; method: string }) => Response)[]): {
    readonly client: JsonRpcClientInterface;
    readonly fetchable: FetchableInterface;
    readonly bodies: unknown[];
} {
    const bodies: unknown[] = [];
    let call = 0;
    const answer = function(_: string | URL | Request, init?: RequestInit): Promise<Response> {
        if(typeof init?.body !== 'string') {
            return Promise.reject(new Error("the client sent a body that isn't a string"));
        }
        const body = decodeJsonOrThrow(init.body, 'JSON-RPC request', requestSchema);
        bodies.push(body);
        const answerOfCall = answers[call++];
        if(answerOfCall === undefined) {
            return Promise.reject(new Error('more calls than answers'));
        }
        return Promise.resolve(answerOfCall(body));
    };
    const fetchable = { fetch: answer };
    return {
        client: createJsonRpcClient({ url: 'https://rpc.example.test', transport: httpClientOver(fetchable) }),
        fetchable,
        bodies,
    };
}

function json(value: unknown, status = 200): Response {
    return new Response(encodeJson(value), { status, headers: { 'content-type': 'application/json' } });
}

Test.case('a call posts a JSON-RPC 2.0 request and returns the checked result', async function() {
    const { client, bodies } = answering([(body) => json({ jsonrpc: '2.0', id: body.id, result: '0x92' })]);
    Assert.equal(await client.call('eth_chainId', [], isString), '0x92');
    // eslint-disable-next-line nexus/consistency-no-abbreviated-identifier -- JSON-RPC's own field name
    Assert.equal(bodies[0], { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] });
});

Test.case('the server’s error answer becomes a JsonRpcError with its code, and is never retried', async function() {
    const { client, bodies } = answering([
        (body) => json({ jsonrpc: '2.0', id: body.id, error: { code: -32000, message: 'nonce too low', data: 'x' } }),
    ]);
    const error = await Assert.rejects(client.call('eth_sendRawTransaction', ['0x02'], isString, { retries: 3 }));
    Assert.instanceOf(error, JsonRpcError);
    Assert.equal(error.code, -32000);
    Assert.equal(error.data, 'x');
    Assert.matches(error.message, /eth_sendRawTransaction failed with JSON-RPC error -32000: nonce too low/);
    Assert.count(bodies, 1);
});

Test.case('a 503 is retried when the caller asks, and a send that asks for none gets none', async function() {
    const unavailable = (): Response => new Response('busy', { status: 503, statusText: 'Service Unavailable' });
    const { client, bodies } = answering([unavailable, (body) => json({ jsonrpc: '2.0', id: body.id, result: '0x1' })]);
    Assert.equal(await client.call('eth_blockNumber', [], isString, { retries: 2 }), '0x1');
    Assert.count(bodies, 2);

    const error = await Assert.rejects(answering([unavailable]).client.call('eth_blockNumber', [], isString));
    Assert.instanceOf(error, HttpError);
});

Test.case(
    'an answer for another id, of the wrong shape, or with neither result nor error is refused',
    async function() {
        await Assert.rejects(
            answering([() => json({ jsonrpc: '2.0', id: 999, result: '0x1' })]).client.call(
                'eth_blockNumber',
                [],
                isString,
            ),
            { message: /answered id 999/ },
        );
        await Assert.rejects(
            answering([(body) => json({ jsonrpc: '2.0', id: body.id, result: 12 })]).client.call(
                'eth_blockNumber',
                [],
                isString,
            ),
            { message: /unexpected shape/ },
        );
        await Assert.rejects(
            answering([(body) => json({ jsonrpc: '2.0', id: body.id })]).client.call('eth_blockNumber', [], isString),
            { message: /neither a result nor an error/ },
        );
        await Assert.rejects(answering([() => json({ hello: 'world' })]).client.call('eth_blockNumber', [], isString), {
            message: /not the expected shape/,
        });
    },
);

// A client whose fetch rejects each call with the next of thrown, as a fetch that never got an answer does, counting the
// calls it took.
function rejecting(thrown: Error[]): { readonly client: JsonRpcClientInterface; readonly calls: () => number } {
    let call = 0;
    const reject = function(): Promise<Response> {
        return Promise.reject(thrown[call++] ?? new Error('more calls than rejections'));
    };
    return {
        client: createJsonRpcClient({
            url: 'https://rpc.example.test/secret-key',
            transport: httpClientOver({ fetch: reject }),
        }),
        calls: () => call,
    };
}

Test.case('a client given no transport sends through the fetch in effect, read at each call', async function() {
    const { fetchable, bodies } = answering([(body) => json({ jsonrpc: '2.0', id: body.id, result: '0x7' })]);
    const client = createJsonRpcClient({ url: 'https://rpc.example.test' });
    Assert.equal(client.url, 'https://rpc.example.test');
    const result = await runWithFetchable(fetchable, function() {
        return client.call('eth_blockNumber', [], isString);
    });
    Assert.equal(result, '0x7');
    Assert.count(bodies, 1);
});

Test.case('waits between retries on the clock in effect', { manualClock: true }, async function(testContext) {
    const unreachable = rejecting([new TypeError('fetch failed'), new TypeError('fetch failed')]);
    let settled = false;
    const calling = Assert.rejects(unreachable.client.call('eth_blockNumber', [], isString, { retries: 1 })).finally(
        function() {
            settled = true;
        },
    );
    // The first attempt fails at once; the retry waits its pause, 250 ms, on the manual clock.
    for(let turn = 0; turn < 1_000 && testContext.clock.pendingCount() === 0; turn++) {
        await Promise.resolve();
    }
    Assert.equal(testContext.clock.pendingCount(), 1, 'the retry waits on the manual clock');
    Assert.equal(unreachable.calls(), 1);
    await testContext.clock.advanceAsynchronously(249);
    Assert.false(settled);
    await testContext.clock.advanceAsynchronously(1);
    Assert.instanceOf(await calling, JsonRpcRequestError);
    Assert.equal(unreachable.calls(), 2);
});

Test.case('a server it cannot reach is a JsonRpcRequestError, no bug, retried when the caller asks', async function() {
    const unreachable = rejecting([new TypeError('fetch failed'), new TypeError('fetch failed')]);
    const error = await Assert.rejects(unreachable.client.call('eth_blockNumber', [], isString, { retries: 1 }));
    Assert.instanceOf(error, JsonRpcRequestError);
    Assert.equal(error.failure, 'Unreachable');
    Assert.false(isBug(error));
    Assert.matches(error.message, /eth_blockNumber got no answer: cannot reach https:\/\/rpc\.example\.test/);
    Assert.false(error.message.includes('secret-key'), 'the message names the server by its origin alone');
    Assert.equal(unreachable.calls(), 2);
});

Test.case('a call that runs out of time is a JsonRpcRequestError that says so', async function() {
    const error = await Assert.rejects(
        rejecting([new DOMException('The operation timed out.', 'TimeoutError')]).client.call(
            'eth_blockNumber',
            [],
            isString,
        ),
    );
    Assert.instanceOf(error, JsonRpcRequestError);
    Assert.equal(error.failure, 'TimedOut');
});

Test.case('a TypeError that is no failure of the network goes on up as itself, never retried', async function() {
    const broken = rejecting([new TypeError("Cannot read properties of undefined (reading 'x')")]);
    await Assert.rejects(broken.client.call('eth_blockNumber', [], isString, { retries: 3 }), {
        name: 'TypeError',
        message: /Cannot read properties/,
    });
    Assert.equal(broken.calls(), 1);
});

Test.case('a failed status keeps its HttpError, its status text and the message its body states', async function() {
    const error = await Assert.rejects(
        answering([() => json({ error: 'rate limited' }, 429)]).client.call('eth_blockNumber', [], isString),
    );
    Assert.instanceOf(error, HttpError);
    Assert.equal(error.statusCode, 429);
    Assert.equal(error.message, 'rate limited');
    Assert.equal(error.statusText, 'Too Many Requests');
});
