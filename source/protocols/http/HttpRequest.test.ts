// Holds requestText, requestBytes and requestJson to the answer each gives, against a server on loopback this file starts
// itself, and a port on loopback nothing listens on.

// Dependencies - Node
import * as NodeHttp from 'node:http';
import type * as NodeNet from 'node:net';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    type HttpRequestStreamedBodyInterface,
    requestBytes,
    requestJson,
    requestStream,
    requestText,
} from '@nexus/source/protocols/http/HttpRequest';
import { Test } from '@nexus/source/testing/Test';
import { isObjectRecord } from '@nexus/source/validation/Guard';

// What the server answers each path with.
function answer(request: NodeHttp.IncomingMessage, response: NodeHttp.ServerResponse): void {
    switch(request.url) {
        case '/text':
            response.writeHead(200, { 'content-type': 'text/plain', 'x-answer': 'yes' });
            response.end('hello ✓');
            return;
        case '/echo': {
            let body = '';
            request.on('data', function(chunk: Uint8Array) {
                body += new TextDecoder().decode(chunk);
            });
            request.on('end', function() {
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
            setTimeout(function() {
                response.socket?.destroy();
            }, 20);
            return;
        case '/pieces':
            // Two pieces with a pause between, so the second can't arrive with the first.
            response.writeHead(200, { 'content-type': 'text/plain', 'x-answer': 'streamed' });
            response.write('one ');
            setTimeout(function() {
                response.end('two ✓');
            }, 20);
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

// The body requestJson is asked for.
function isNamed(value: unknown): value is { name: string } {
    return isObjectRecord(value) && typeof value.name === 'string';
}

Test.group('requestText', function() {
    Test.case('answers the status, headers and whole body as text', async function() {
        const result = await requestText(`${origin}/text`);
        Assert.succeeded(result);
        Assert.equal(result.status, 200);
        Assert.true(result.ok);
        Assert.equal(result.headers.get('x-answer'), 'yes');
        Assert.equal(result.text, 'hello ✓');
    });

    Test.case("sends the request's method, headers and body", async function() {
        const result = await requestText(`${origin}/echo`, { method: 'POST', headers: { 'x-asked': 'h' }, body: 'b' });
        Assert.succeeded(result);
        Assert.equal(result.text, 'POST h b');
    });

    Test.case('answers Success for a status outside 200 to 299, with the body the server sent', async function() {
        const result = await requestText(`${origin}/missing`);
        Assert.succeeded(result);
        Assert.equal(result.status, 404);
        Assert.false(result.ok);
        Assert.equal(result.text, 'no such thing');
    });

    Test.case('answers Unreachable for a port nothing listens on, naming only the origin', async function() {
        const result = await requestText(`${closedPortOrigin}/a/path?token=secret`);
        Assert.failed(result, { message: `cannot reach ${closedPortOrigin}: connection refused (ECONNREFUSED)` });
        Assert.equal(result.failure, 'Unreachable');
        Assert.equal(result.code, 'ECONNREFUSED');
        Assert.equal(result.status, undefined);
    });

    Test.case('answers InvalidUrl for text that is no URL', async function() {
        const result = await requestText('not a url');
        Assert.failed(result, { message: 'cannot request the address given: it is not a valid URL' });
        Assert.equal(result.failure, 'InvalidUrl');
    });

    Test.case('answers TimedOut when no answer comes in time', async function() {
        const result = await requestText(`${origin}/silent`, { timeoutInMilliseconds: 100 });
        Assert.failed(result, { message: `${origin} didn't answer in full in time` });
        Assert.equal(result.failure, 'TimedOut');
    });

    Test.case("answers Stopped when the caller's stop is aborted, whatever its reason", async function() {
        const stop = new AbortController();
        const asking = requestText(`${origin}/silent`, { stop: stop.signal, timeoutInMilliseconds: 5_000 });
        setTimeout(function() {
            stop.abort(new Error('the caller gave up'));
        }, 50);
        const result = await asking;
        Assert.failed(result, { message: `the request to ${origin} was stopped` });
        Assert.equal(result.failure, 'Stopped');
    });

    Test.case('answers BodyInterrupted when the connection ends before the body does', async function() {
        const result = await requestText(`${origin}/cut`);
        Assert.failed(result);
        Assert.equal(result.failure, 'BodyInterrupted');
        Assert.equal(result.status, 200);
    });

    Test.case(
        'asks through the fetchable given, and throws on what it throws that is no failure of the network',
        async function() {
            const asked: string[] = [];
            const result = await requestText('https://example.com/a', {
                fetchable: {
                    fetch: async function(input) {
                        asked.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
                        return new Response('from the fetchable', { status: 201 });
                    },
                },
            });
            Assert.succeeded(result);
            Assert.equal(result.text, 'from the fetchable');
            Assert.equal(asked, ['https://example.com/a']);

            await Assert.rejects(
                requestText('https://example.com/a', {
                    fetchable: {
                        fetch: async function() {
                            throw new RangeError('a bug in the fetchable');
                        },
                    },
                }),
                { name: 'RangeError', message: 'a bug in the fetchable' },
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
            const result = await requestText('https://example.com/a', {
                fetchable: {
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

    Test.case('throws on a request fetch refuses for what it was given, which no network failed', async function() {
        // A body on a `GET` is refused by fetch itself, with a TypeError of its own words, before any connection.
        await Assert.rejects(requestText(`${origin}/text`, { method: 'GET', body: 'not allowed' }), {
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
        pieces.push(new TextDecoder().decode(piece.bytes));
    }
}

Test.group('requestStream', function() {
    Test.case(
        'answers the status and headers once the answer begins, and the body a piece at a time',
        async function() {
            const result = await requestStream(`${origin}/pieces`);
            Assert.succeeded(result);
            Assert.equal(result.status, 200);
            Assert.true(result.ok);
            Assert.equal(result.headers.get('x-answer'), 'streamed');
            Assert.equal(await readEveryPiece(result.body), ['one ', 'two ✓']);
        },
    );

    Test.case('answers ended again for a read after the body has ended', async function() {
        const result = await requestStream(`${origin}/text`);
        Assert.succeeded(result);
        await readEveryPiece(result.body);
        const again = await result.body.read();
        Assert.succeeded(again);
        Assert.true(again.ended);
    });

    Test.case('reads the rest of the body as text', async function() {
        const result = await requestStream(`${origin}/missing`);
        Assert.succeeded(result);
        Assert.false(result.ok);
        const text = await result.body.readText();
        Assert.succeeded(text);
        Assert.equal(text.text, 'no such thing');
    });

    Test.case('answers Unreachable for a port nothing listens on, as requestText does', async function() {
        const result = await requestStream(`${closedPortOrigin}/a/path?token=secret`);
        Assert.failed(result, { message: `cannot reach ${closedPortOrigin}: connection refused (ECONNREFUSED)` });
        Assert.equal(result.failure, 'Unreachable');
    });

    Test.case('answers TimedOut when no answer begins in time', async function() {
        const result = await requestStream(`${origin}/silent`, { timeoutInMilliseconds: 100 });
        Assert.failed(result, { message: `${origin} didn't answer in full in time` });
        Assert.equal(result.failure, 'TimedOut');
    });

    Test.case('answers a read TimedOut, with the status, when the body stops arriving in time', async function() {
        const result = await requestStream(`${origin}/drip`, { timeoutInMilliseconds: 100 });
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
            const result = await requestStream(`${origin}/drip`, { stop: stop.signal });
            Assert.succeeded(result);
            Assert.succeeded(await result.body.read());
            setTimeout(function() {
                stop.abort(new Error('the caller gave up'));
            }, 20);
            const stopped = await result.body.read();
            Assert.failed(stopped, { message: `the request to ${origin} was stopped` });
            Assert.equal(stopped.failure, 'Stopped');
        },
    );

    Test.case('answers a read BodyInterrupted when the connection ends before the body does', async function() {
        const result = await requestStream(`${origin}/cut`);
        Assert.succeeded(result);
        const pieces: string[] = [];
        let piece = await result.body.read();
        while(piece.outcome === 'Success' && !piece.ended) {
            pieces.push(new TextDecoder().decode(piece.bytes));
            piece = await result.body.read();
        }
        Assert.failed(piece);
        Assert.equal(piece.failure, 'BodyInterrupted');
        Assert.equal(piece.status, 200);
        Assert.equal(pieces.join(''), 'partial');
    });

    Test.case('answers readText BodyInterrupted for a body cut off before its end', async function() {
        const result = await requestStream(`${origin}/cut`);
        Assert.succeeded(result);
        const text = await result.body.readText();
        Assert.failed(text);
        Assert.equal(text.failure, 'BodyInterrupted');
    });

    Test.case('releases a body the caller leaves before its end, and reads it as ended after', async function() {
        const result = await requestStream(`${origin}/drip`);
        Assert.succeeded(result);
        Assert.succeeded(await result.body.read());
        await result.body.release();
        const after = await result.body.read();
        Assert.succeeded(after);
        Assert.true(after.ended);
    });

    Test.case('reads a response with no body as already ended', async function() {
        const result = await requestStream('https://example.com/a', {
            fetchable: {
                fetch: async function() {
                    return new Response(null, { status: 204 });
                },
            },
        });
        Assert.succeeded(result);
        Assert.equal(result.status, 204);
        Assert.equal(await readEveryPiece(result.body), []);
    });

    Test.case('throws on what a fetchable throws that is no failure of the network', async function() {
        await Assert.rejects(
            requestStream('https://example.com/a', {
                fetchable: {
                    fetch: async function() {
                        throw new RangeError('a bug in the fetchable');
                    },
                },
            }),
            { name: 'RangeError', message: 'a bug in the fetchable' },
        );
    });
});

Test.group('requestBytes', function() {
    Test.case('answers the whole body as bytes', async function() {
        const result = await requestBytes(`${origin}/text`);
        Assert.succeeded(result);
        Assert.equal(new TextDecoder().decode(result.bytes), 'hello ✓');
    });
});

Test.group('requestJson', function() {
    Test.case('answers the body as the shape asked for', async function() {
        const result = await requestJson(`${origin}/json`, isNamed);
        Assert.succeeded(result);
        Assert.equal(result.value, { name: 'value' });
    });

    Test.case('answers Status, with the body, for a status outside 200 to 299', async function() {
        const result = await requestJson(`${origin}/missing`, isNamed);
        Assert.failed(result, { message: `${origin} answered 404` });
        Assert.equal(result.failure, 'Status');
        Assert.equal(result.status, 404);
        Assert.equal(result.text, 'no such thing');
    });

    Test.case('answers Invalid for a body that is not JSON', async function() {
        const result = await requestJson(`${origin}/not-json`, isNamed);
        Assert.failed(result, { message: `${origin}'s answer is not JSON` });
        Assert.equal(result.failure, 'Invalid');
        Assert.equal(result.text, '<html>');
    });

    Test.case('answers Invalid for JSON that is not the shape asked for', async function() {
        const result = await requestJson(`${origin}/json`, function(value: unknown): value is { other: number } {
            return isObjectRecord(value) && typeof value.other === 'number';
        });
        Assert.failed(result, { message: `${origin}'s answer is not the shape asked for` });
        Assert.equal(result.failure, 'Invalid');
    });

    Test.case('answers a failure to reach the server as requestText does', async function() {
        const result = await requestJson(`${closedPortOrigin}/json`, isNamed);
        Assert.failed(result);
        Assert.equal(result.failure, 'Unreachable');
    });
});
