// Holds Http.requestText, Http.requestBytes and Http.requestJson to the answer each gives, against a server on loopback
// this file starts itself, and a port on loopback nothing listens on.

// Dependencies - Node
import * as NodeHttp from 'node:http';
import type * as NodeNet from 'node:net';

// Dependencies - Nexus
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Utf8StreamDecoder } from '@nexus/source/encoding/Utf8StreamDecoder';
import { Assert } from '@nexus/source/errors/Assert';
import { currentHttp, Http, type HttpAdapterInterface, runWithHttp } from '@nexus/source/protocols/Http';
import { HttpNativeAdapter } from '@nexus/source/protocols/http/HttpNativeAdapter';
import {
    httpClientOver,
    type HttpRequestStreamedBodyInterface,
    responseBodyBytes,
} from '@nexus/source/protocols/http/HttpRequest';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';
import { Schema } from '@nexus/source/validation/Schema';

// What the server answers each path with.
function answer(request: NodeHttp.IncomingMessage, response: NodeHttp.ServerResponse): void {
    switch(request.url) {
        case '/text':
            response.writeHead(200, { 'content-type': 'text/plain', 'x-answer': 'yes' });
            response.end('hello ✓');
            return;
        case '/echo': {
            const decoder = new Utf8StreamDecoder();
            let body = '';
            request.on('data', function(chunk: Uint8Array) {
                body += decoder.decode(chunk);
            });
            request.on('end', function() {
                body += decoder.finish();
                response.writeHead(200);
                const asked = request.headers['x-asked'];
                response.end(`${request.method ?? ''} ${typeof asked === 'string' ? asked : ''} ${body}`);
            });
            return;
        }
        case '/missing':
            response.writeHead(404);
            response.end('no such thing');
            return;
        case '/json':
            response.writeHead(200, { 'content-type': 'application/json' });
            response.end('{"name":"value"}');
            return;
        case '/not-json':
            response.writeHead(200);
            response.end('<html>');
            return;
        case '/silent':
            // Never answers; the client's timeout or stop ends the request.
            return;
        case '/cut':
            response.writeHead(200, { 'content-length': '100' });
            response.write('partial');
            Clock.schedule(function() {
                response.socket?.destroy();
            }, 20);
            return;
        case '/pieces':
            // Two pieces with a pause between, so the second can't arrive with the first.
            response.writeHead(200, { 'content-type': 'text/plain', 'x-answer': 'streamed' });
            response.write('one ');
            Clock.schedule(function() {
                response.end('two ✓');
            }, 20);
            return;
        case '/sized':
            // Ten bytes, its length declared.
            response.writeHead(200, { 'content-length': '10' });
            response.end('0123456789');
            return;
        case '/chunked':
            // Eleven bytes in three pieces with no declared length, so only counting can bound it.
            response.writeHead(200);
            response.write('01234');
            Clock.schedule(function() {
                response.write('56789');
                Clock.schedule(function() {
                    response.end('!');
                }, 10);
            }, 10);
            return;
        case '/drip':
            // One piece, then silence; the client's timeout, stop or release ends it.
            response.writeHead(200);
            response.write('first');
            return;
        case undefined:
        default:
            response.writeHead(500);
            response.end();
    }
}

// The port a listening server took, which a server on a port and not a pipe always has.
function portOf(listening: NodeHttp.Server): number {
    const address: NodeNet.AddressInfo | string | null = listening.address();
    if(address === null || typeof address === 'string') {
        throw new Error('the server is not listening on a port');
    }
    return address.port;
}

let server: NodeHttp.Server | undefined;
let origin = '';
// A port nothing listens on: the server's own, once it has closed.
let closedPortOrigin = '';

Test.beforeAll(async function() {
    const closing = NodeHttp.createServer();
    await new Promise<void>(function(resolve) {
        closing.listen(0, '127.0.0.1', resolve);
    });
    closedPortOrigin = `http://127.0.0.1:${String(portOf(closing))}`;
    await new Promise<void>(function(resolve) {
        closing.close(function() {
            resolve();
        });
    });

    server = NodeHttp.createServer(answer);
    const listening = server;
    await new Promise<void>(function(resolve) {
        listening.listen(0, '127.0.0.1', resolve);
    });
    origin = `http://127.0.0.1:${String(portOf(listening))}`;
});

Test.afterAll(async function() {
    const running = server;
    if(running === undefined) {
        return;
    }
    running.closeAllConnections();
    await new Promise<void>(function(resolve) {
        running.close(function() {
            resolve();
        });
    });
});

// The body Http.requestJson is asked for.
const named = Schema.object({ name: Schema.string() });

Test.case('a response request keeps its method, headers, body and a non-success status', async function() {
    const sent = new Request(`${origin}/echo`, { method: 'POST', headers: { 'x-asked': 'kept' }, body: 'one body' });
    const echoed = await Http.requestResponse(sent);
    Assert.succeeded(echoed);
    Assert.equal(await echoed.response.text(), 'POST kept one body');
    const missing = await Http.requestResponse(`${origin}/missing`);
    Assert.succeeded(missing);
    Assert.equal(missing.response.status, 404);
    Assert.equal(await missing.response.text(), 'no such thing');
});

Test.case('reads an existing response up to the bound and keeps its status on an oversized body', async function() {
    const url = 'https://example.com';
    const atBound = await responseBodyBytes(new Response(new Uint8Array([1, 2])), url, { maximumBytes: 2 });
    Assert.succeeded(atBound);
    Assert.equal([...atBound.bytes], [1, 2]);
    const tooLarge = await responseBodyBytes(new Response(new Uint8Array([1, 2, 3]), { status: 409 }), url, {
        maximumBytes: 2,
    });
    Assert.failed(tooLarge);
    Assert.equal(tooLarge.failure, 'TooLarge');
    Assert.equal(tooLarge.status, 409);
});

Test.group('requestText', function() {
    Test.case('answers the status, headers and whole body as text', async function() {
        const result = await Http.requestText(`${origin}/text`);
        Assert.succeeded(result);
        Assert.equal(result.status, 200);
        Assert.true(result.ok);
        Assert.equal(result.headers.get('x-answer'), 'yes');
        Assert.equal(result.text, 'hello ✓');
    });

    Test.case("sends the request's method, headers and body", async function() {
        const result = await Http.requestText(`${origin}/echo`, {
            method: 'POST',
            headers: { 'x-asked': 'h' },
            body: 'b',
        });
        Assert.succeeded(result);
        Assert.equal(result.text, 'POST h b');
    });

    Test.case('answers Success for a status outside 200 to 299, with the body the server sent', async function() {
        const result = await Http.requestText(`${origin}/missing`);
        Assert.succeeded(result);
        Assert.equal(result.status, 404);
        Assert.false(result.ok);
        Assert.equal(result.text, 'no such thing');
    });

    Test.case('answers Unreachable for a port nothing listens on, naming only the origin', async function() {
        const result = await Http.requestText(`${closedPortOrigin}/a/path?token=secret`);
        Assert.failed(result, { message: `cannot reach ${closedPortOrigin}: connection refused (ECONNREFUSED)` });
        Assert.equal(result.failure, 'Unreachable');
        Assert.equal(result.code, 'ECONNREFUSED');
        Assert.equal(result.status, undefined);
    });

    Test.case('answers InvalidUrl for text that is no URL', async function() {
        const result = await Http.requestText('not a url');
        Assert.failed(result, { message: 'cannot request the address given: it is not a valid URL' });
        Assert.equal(result.failure, 'InvalidUrl');
    });

    Test.case('answers TimedOut when no answer comes in time', async function() {
        const result = await Http.requestText(`${origin}/silent`, { timeoutInMilliseconds: 100 });
        Assert.failed(result, { message: `${origin} didn't answer in full in time` });
        Assert.equal(result.failure, 'TimedOut');
    });

    Test.case("answers Stopped when the caller's stop is aborted, whatever its reason", async function() {
        const stop = new AbortController();
        const asking = Http.requestText(`${origin}/silent`, { stop: stop.signal, timeoutInMilliseconds: 5_000 });
        Clock.schedule(function() {
            stop.abort(new Error('the caller gave up'));
        }, 50);
        const result = await asking;
        Assert.failed(result, { message: `the request to ${origin} was stopped` });
        Assert.equal(result.failure, 'Stopped');
    });

    Test.case('answers BodyInterrupted when the connection ends before the body does', async function() {
        const result = await Http.requestText(`${origin}/cut`);
        Assert.failed(result);
        Assert.equal(result.failure, 'BodyInterrupted');
        Assert.equal(result.status, 200);
    });

    Test.case(
        'asks through the adapter given, and throws on what it throws that is no failure of the network',
        async function() {
            const asked: string[] = [];
            const result = await Http.requestText('https://example.com/a', {
                http: {
                    fetch: async function(input) {
                        asked.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
                        return new Response('from the adapter', { status: 201 });
                    },
                },
            });
            Assert.succeeded(result);
            Assert.equal(result.text, 'from the adapter');
            Assert.equal(asked, ['https://example.com/a']);

            await Assert.rejects(
                Http.requestText('https://example.com/a', {
                    http: {
                        fetch: async function() {
                            throw new RangeError('a bug in the adapter');
                        },
                    },
                }),
                { name: 'RangeError', message: 'a bug in the adapter' },
            );
        },
    );

    Test.table(
        "answers Unreachable for each browser's words for a request the network failed",
        [
            { name: 'Chromium', words: 'Failed to fetch' },
            { name: 'WebKit', words: 'Load failed' },
            { name: 'Firefox', words: 'NetworkError when attempting to fetch resource.' },
        ],
        async function(testContext, row) {
            const result = await Http.requestText('https://example.com/a', {
                http: {
                    fetch: async function() {
                        throw new TypeError(row.words);
                    },
                },
            });
            Assert.failed(result);
            Assert.equal(result.failure, 'Unreachable');
            Assert.equal(result.message, 'cannot reach https://example.com: failed');
        },
    );

    Test.case(
        'answers Unreachable for a Worker runtime losing the connection, which it says with a plain Error',
        async function() {
            const result = await Http.requestText('https://example.com/a', {
                http: {
                    fetch: async function() {
                        throw new Error('Network connection lost.');
                    },
                },
            });
            Assert.failed(result);
            Assert.equal(result.failure, 'Unreachable');
        },
    );

    Test.case(
        'answers BodyInterrupted for a Worker runtime losing the connection while the body arrives',
        async function() {
            const body = new ReadableStream<Uint8Array>({
                start: function(controller) {
                    controller.enqueue(utf8ToBytes('partial'));
                },
                pull: function(controller) {
                    controller.error(new Error('Network connection lost.'));
                },
            });
            const result = await Http.requestText('https://example.com/a', {
                http: {
                    fetch: async function() {
                        return new Response(body, { status: 200 });
                    },
                },
            });
            Assert.failed(result);
            Assert.equal(result.failure, 'BodyInterrupted');
        },
    );

    Test.case('lets any other plain Error from an adapter go on up as the bug it is', async function() {
        await Assert.rejects(
            Http.requestText('https://example.com/a', {
                http: {
                    fetch: async function() {
                        throw new Error('Network connection lost');
                    },
                },
            }),
            { name: 'Error', message: 'Network connection lost' },
        );
    });

    Test.case('throws on a request fetch refuses for what it was given, which no network failed', async function() {
        // A body on a `GET` is refused by fetch itself, with a TypeError of its own words, before any connection.
        await Assert.rejects(Http.requestText(`${origin}/text`, { method: 'GET', body: 'not allowed' }), {
            name: 'TypeError',
        });
    });
});

// Every piece of a streamed body to its end, as text, or the failure that stopped it.
async function readEveryPiece(body: HttpRequestStreamedBodyInterface): Promise<string[]> {
    const pieces: string[] = [];
    while(true) {
        const piece = await body.read();
        Assert.succeeded(piece);
        if(piece.ended) {
            return pieces;
        }
        pieces.push(bytesToUtf8(piece.bytes));
    }
}

Test.group('requestStream', function() {
    Test.case(
        'answers the status and headers once the answer begins, and the body a piece at a time',
        async function() {
            const result = await Http.requestStream(`${origin}/pieces`);
            Assert.succeeded(result);
            Assert.equal(result.status, 200);
            Assert.true(result.ok);
            Assert.equal(result.headers.get('x-answer'), 'streamed');
            Assert.equal(await readEveryPiece(result.body), ['one ', 'two ✓']);
        },
    );

    Test.case('answers ended again for a read after the body has ended', async function() {
        const result = await Http.requestStream(`${origin}/text`);
        Assert.succeeded(result);
        await readEveryPiece(result.body);
        const again = await result.body.read();
        Assert.succeeded(again);
        Assert.true(again.ended);
    });

    Test.case('reads the rest of the body as text', async function() {
        const result = await Http.requestStream(`${origin}/missing`);
        Assert.succeeded(result);
        Assert.false(result.ok);
        const text = await result.body.readText();
        Assert.succeeded(text);
        Assert.equal(text.text, 'no such thing');
    });

    Test.case('answers Unreachable for a port nothing listens on, as Http.requestText does', async function() {
        const result = await Http.requestStream(`${closedPortOrigin}/a/path?token=secret`);
        Assert.failed(result, { message: `cannot reach ${closedPortOrigin}: connection refused (ECONNREFUSED)` });
        Assert.equal(result.failure, 'Unreachable');
    });

    Test.case('answers TimedOut when no answer begins in time', async function() {
        const result = await Http.requestStream(`${origin}/silent`, { timeoutInMilliseconds: 100 });
        Assert.failed(result, { message: `${origin} didn't answer in full in time` });
        Assert.equal(result.failure, 'TimedOut');
    });

    Test.case('answers a read TimedOut, with the status, when the body stops arriving in time', async function() {
        const result = await Http.requestStream(`${origin}/drip`, { timeoutInMilliseconds: 100 });
        Assert.succeeded(result);
        const first = await result.body.read();
        Assert.succeeded(first);
        Assert.false(first.ended);
        const second = await result.body.read();
        Assert.failed(second, { message: `${origin} didn't answer in full in time` });
        Assert.equal(second.failure, 'TimedOut');
        Assert.equal(second.status, 200);
    });

    Test.case(
        "answers a read Stopped when the caller's stop is aborted mid-body, whatever its reason",
        async function() {
            const stop = new AbortController();
            const result = await Http.requestStream(`${origin}/drip`, { stop: stop.signal });
            Assert.succeeded(result);
            Assert.succeeded(await result.body.read());
            Clock.schedule(function() {
                stop.abort(new Error('the caller gave up'));
            }, 20);
            const stopped = await result.body.read();
            Assert.failed(stopped, { message: `the request to ${origin} was stopped` });
            Assert.equal(stopped.failure, 'Stopped');
        },
    );

    Test.case('answers a read BodyInterrupted when the connection ends before the body does', async function() {
        const result = await Http.requestStream(`${origin}/cut`);
        Assert.succeeded(result);
        const pieces: string[] = [];
        let piece = await result.body.read();
        while(piece.outcome === 'Success' && !piece.ended) {
            pieces.push(bytesToUtf8(piece.bytes));
            piece = await result.body.read();
        }
        Assert.failed(piece);
        Assert.equal(piece.failure, 'BodyInterrupted');
        Assert.equal(piece.status, 200);
        Assert.equal(pieces.join(''), 'partial');
    });

    Test.case('answers readText BodyInterrupted for a body cut off before its end', async function() {
        const result = await Http.requestStream(`${origin}/cut`);
        Assert.succeeded(result);
        const text = await result.body.readText();
        Assert.failed(text);
        Assert.equal(text.failure, 'BodyInterrupted');
    });

    Test.case('releases a body the caller leaves before its end, and reads it as ended after', async function() {
        const result = await Http.requestStream(`${origin}/drip`);
        Assert.succeeded(result);
        Assert.succeeded(await result.body.read());
        await result.body.release();
        const after = await result.body.read();
        Assert.succeeded(after);
        Assert.true(after.ended);
    });

    Test.case('reads a response with no body as already ended', async function() {
        const result = await Http.requestStream('https://example.com/a', {
            http: {
                fetch: async function() {
                    return new Response(null, { status: 204 });
                },
            },
        });
        Assert.succeeded(result);
        Assert.equal(result.status, 204);
        Assert.equal(await readEveryPiece(result.body), []);
    });

    Test.case('throws on what an adapter throws that is no failure of the network', async function() {
        await Assert.rejects(
            Http.requestStream('https://example.com/a', {
                http: {
                    fetch: async function() {
                        throw new RangeError('a bug in the adapter');
                    },
                },
            }),
            { name: 'RangeError', message: 'a bug in the adapter' },
        );
    });
});

Test.group('requestBytes', function() {
    Test.case('answers the whole body as bytes', async function() {
        const result = await Http.requestBytes(`${origin}/text`);
        Assert.succeeded(result);
        Assert.equal(bytesToUtf8(result.bytes), 'hello ✓');
    });
});

// An adapter whose body is 64 pieces of a kibibyte each, far past any bound below, declaring the length given and
// counting how many pieces it was asked for. It ends, so a bound that fails reads it whole rather than hanging.
function longBodyAdapter(declaredLength: string | undefined): {
    http: HttpAdapterInterface;
    piecesAsked: () => number;
} {
    let piecesAsked = 0;
    return {
        http: {
            fetch: async function() {
                const stream = new ReadableStream<Uint8Array>({
                    pull: function(controller) {
                        piecesAsked += 1;
                        controller.enqueue(new Uint8Array(1024));
                        if(piecesAsked === 64) {
                            controller.close();
                        }
                    },
                });
                return new Response(stream, {
                    headers: declaredLength === undefined ? {} : { 'content-length': declaredLength },
                });
            },
        },
        piecesAsked: function() {
            return piecesAsked;
        },
    };
}

Test.group('maximumBytes', function() {
    Test.case('reads a body exactly at the bound whole, declared or counted', async function() {
        const declared = await Http.requestText(`${origin}/sized`, { maximumBytes: 10 });
        Assert.succeeded(declared);
        Assert.equal(declared.text, '0123456789');
        const counted = await Http.requestText(`${origin}/chunked`, { maximumBytes: 11 });
        Assert.succeeded(counted);
        Assert.equal(counted.text, '0123456789!');
    });

    Test.case('answers TooLarge for a counted body one byte past the bound', async function() {
        const result = await Http.requestText(`${origin}/chunked`, { maximumBytes: 10 });
        Assert.failed(result, { message: `${origin}'s answer is larger than 10 bytes` });
        Assert.equal(result.failure, 'TooLarge');
        Assert.equal(result.status, 200);
    });

    Test.case('answers TooLarge for a declared length past the bound', async function() {
        const result = await Http.requestBytes(`${origin}/sized`, { maximumBytes: 9 });
        Assert.failed(result, { message: `${origin}'s answer is larger than 9 bytes` });
        Assert.equal(result.failure, 'TooLarge');
    });

    Test.case('counts a body whose declared length is under the bound but whose body is not', async function() {
        const lying = longBodyAdapter('4');
        const result = await Http.requestBytes('https://example.com/a', {
            maximumBytes: 2_500,
            http: lying.http,
        });
        Assert.failed(result);
        Assert.equal(result.failure, 'TooLarge');
    });

    Test.case('reads no further than the bound and one piece past it', async function() {
        const long = longBodyAdapter(undefined);
        const result = await Http.requestBytes('https://example.com/a', {
            maximumBytes: 2_500,
            http: long.http,
        });
        Assert.failed(result);
        Assert.equal(result.failure, 'TooLarge');
        // Three pieces pass the bound; a stream may ask one piece ahead of the read.
        Assert.true(long.piecesAsked() <= 4);
    });

    Test.case('bounds Http.requestJson, which reads through Http.requestText', async function() {
        const result = await Http.requestJson(`${origin}/json`, named, { maximumBytes: 4 });
        Assert.failed(result);
        Assert.equal(result.failure, 'TooLarge');
    });

    Test.case('throws on a bound that is not a positive whole number, which is a bug in the caller', async function() {
        await Assert.rejects(Http.requestText(`${origin}/text`, { maximumBytes: 0 }), { name: 'RangeError' });
        await Assert.rejects(Http.requestText(`${origin}/text`, { maximumBytes: 1.5 }), { name: 'RangeError' });
    });
});

Test.group('requestJson', function() {
    Test.case('answers the body as the shape asked for', async function() {
        const result = await Http.requestJson(`${origin}/json`, named);
        Assert.succeeded(result);
        Assert.equal(result.value, { name: 'value' });
    });

    Test.case('answers Status, with the body, for a status outside 200 to 299', async function() {
        const result = await Http.requestJson(`${origin}/missing`, named);
        Assert.failed(result, { message: `${origin} answered 404` });
        Assert.equal(result.failure, 'Status');
        Assert.equal(result.status, 404);
        Assert.equal(result.text, 'no such thing');
    });

    Test.case('answers Invalid for a body that is not JSON', async function() {
        const result = await Http.requestJson(`${origin}/not-json`, named);
        Assert.failed(result, { message: `${origin}'s answer is not JSON` });
        Assert.equal(result.failure, 'Invalid');
        Assert.equal(result.text, '<html>');
    });

    Test.case('answers Invalid for JSON that is not the shape asked for', async function() {
        const result = await Http.requestJson(`${origin}/json`, Schema.object({ other: Schema.number() }));
        Assert.failed(result, { message: `${origin}'s answer is not the shape asked for` });
        Assert.equal(result.failure, 'Invalid');
    });

    Test.case('answers a failure to reach the server as Http.requestText does', async function() {
        const result = await Http.requestJson(`${closedPortOrigin}/json`, named);
        Assert.failed(result);
        Assert.equal(result.failure, 'Unreachable');
    });
});

// A fetch that answers from what each URL's path names, without the network, keeping every URL it was asked for.
function answeringFetch(): { readonly http: HttpAdapterInterface; readonly asked: string[] } {
    const asked: string[] = [];
    return {
        http: {
            fetch: async function(input) {
                const url = input instanceof Request ? input.url : String(input);
                asked.push(url);
                return url.endsWith('/json')
                    ? new Response('{"name":"stand-in"}', { status: 200 })
                    : new Response('from the stand-in', { status: 201, headers: { 'x-answer': 'stand-in' } });
            },
        },
        asked,
    };
}

// A fetch that never answers, rejecting only when its signal aborts, with the signal's reason, as the platform's does;
// each reason it was aborted with is kept.
function silentFetch(): { readonly http: HttpAdapterInterface; readonly reasons: unknown[] } {
    const reasons: unknown[] = [];
    return {
        http: {
            fetch: function(input, initial) {
                return new Promise(function(resolve, reject) {
                    initial?.signal?.addEventListener('abort', function() {
                        const reason: unknown = initial.signal?.reason;
                        reasons.push(reason);
                        reject(reason instanceof Error ? reason : new Error(String(reason)));
                    });
                });
            },
        },
        reasons,
    };
}

Test.group('timeoutInMilliseconds', function() {
    Test.case('aborts the fetch with a DOMException named TimeoutError, as AbortSignal.timeout does', async function() {
        const silent = silentFetch();
        const result = await httpClientOver(silent.http).requestText('https://example.com/silent', {
            timeoutInMilliseconds: 20,
        });
        Assert.has(result, { outcome: 'Failure', failure: 'TimedOut' });
        Assert.count(silent.reasons, 1);
        const reason = silent.reasons[0];
        Assert.instanceOf(reason, DOMException);
        Assert.equal(reason.name, 'TimeoutError');
    });

    Test.case(
        'is timed on the clock in effect, ending only when that clock passes it',
        { manualClock: true },
        async function(testContext) {
            const silent = silentFetch();
            let settled = false;
            const asking = httpClientOver(silent.http)
                .requestText('https://example.com/silent', { timeoutInMilliseconds: 1_000 })
                .finally(function() {
                    settled = true;
                });
            await testContext.clock.advanceAsynchronously(999);
            Assert.false(settled, 'a millisecond short of the timeout, the request still waits');
            await testContext.clock.advanceAsynchronously(1);
            Assert.has(await asking, { outcome: 'Failure', failure: 'TimedOut' });
        },
    );
});

Test.group('httpClientOver', function() {
    Test.case('asks every request through the fetch it is bound to', async function() {
        const standIn = answeringFetch();
        const client = httpClientOver(standIn.http);
        Assert.has(await client.requestText('https://example.com/a'), {
            outcome: 'Success',
            status: 201,
            text: 'from the stand-in',
        });
        const bytes = await client.requestBytes('https://example.com/b', { maximumBytes: 1_000 });
        Assert.succeeded(bytes);
        Assert.equal(bytesToUtf8(bytes.bytes), 'from the stand-in');
        Assert.has(await client.requestJson('https://example.com/json', named), {
            outcome: 'Success',
            value: { name: 'stand-in' },
        });
        const streamed = await client.requestStream('https://example.com/c');
        Assert.succeeded(streamed);
        Assert.has(await streamed.body.readText(), { outcome: 'Success', text: 'from the stand-in' });
        const original = await client.requestResponse('https://example.com/d');
        Assert.succeeded(original);
        Assert.equal(original.response.headers.get('x-answer'), 'stand-in');
        Assert.equal(standIn.asked, [
            'https://example.com/a',
            'https://example.com/b',
            'https://example.com/json',
            'https://example.com/c',
            'https://example.com/d',
        ]);
    });
});

Test.group('the adapter in effect', function() {
    Test.case('is the one runWithHttp handed the work, which every Http request asks through', async function() {
        const standIn = answeringFetch();
        Assert.same(currentHttp(), HttpNativeAdapter);
        await runWithHttp(standIn.http, async function() {
            await Promise.resolve();
            Assert.has(await Http.requestText('https://example.com/a'), {
                outcome: 'Success',
                text: 'from the stand-in',
            });
            Assert.has(await Http.requestJson('https://example.com/json', named), { value: { name: 'stand-in' } });
            // A call that names its own adapter asks through that one, whatever adapter is in effect.
            const own = answeringFetch();
            Assert.succeeded(await Http.requestBytes('https://example.com/own', { http: own.http }));
            Assert.equal(own.asked, ['https://example.com/own']);
        });
        Assert.equal(standIn.asked, ['https://example.com/a', 'https://example.com/json']);
        Assert.same(currentHttp(), HttpNativeAdapter);
    });
});
