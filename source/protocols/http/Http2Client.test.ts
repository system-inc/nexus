// Holds Http2Client to connecting, asking many requests over one connection, and saying when the connection has gone,
// against HTTP/2 servers on loopback each case starts itself.

// Dependencies - Node
import * as NodeHttp2 from 'node:http2';

// Dependencies - Nexus
import { Utf8StreamDecoder } from '@nexus/source/encoding/Utf8StreamDecoder';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Socket, type SocketPortServerInterface } from '@nexus/source/protocols/Socket';
import {
    currentHttp2Client,
    Http2Client,
    type Http2ClientAdapterInterface,
    type Http2ConnectionInterface,
    runWithHttp2Client,
} from '@nexus/source/protocols/http/Http2Client';
import { requestFailure } from '@nexus/source/protocols/http/HttpRequest';
import { Http2ClientNativeAdapter } from '@nexus/source/protocols/http/http2-client/Http2ClientNativeAdapter';
import { loopbackCertificate } from '@nexus/source/protocols/tests/LoopbackCertificate';
import { Test, type TestContext } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';

// How many requests to /together the server holds before it answers them all, so each answer proves the rest were
// open on the connection at the same time.
const togetherCount = 3;

// What the server answers each path with, the streams held at /together kept in waiting.
function answerer(): (stream: NodeHttp2.ServerHttp2Stream, headers: NodeHttp2.IncomingHttpHeaders) => void {
    const waiting: NodeHttp2.ServerHttp2Stream[] = [];
    return function(stream, headers) {
        stream.on('error', function() {
            // A stream the client resets says so here, which the case expects.
        });
        switch(headers[':path']) {
            case '/text':
                stream.respond({ ':status': 200, 'content-type': 'text/plain', 'x-answer': 'yes' });
                stream.end('hello ✓');
                return;
            case '/echo': {
                const decoder = new Utf8StreamDecoder();
                let body = '';
                stream.on('data', function(piece: Uint8Array) {
                    body += decoder.decode(piece);
                });
                stream.on('end', function() {
                    body += decoder.finish();
                    const asked = headers['x-asked'];
                    stream.respond({ ':status': 201 });
                    stream.end(`${String(headers[':method'])} ${typeof asked === 'string' ? asked : ''} ${body}`);
                });
                return;
            }
            case '/missing':
                stream.respond({ ':status': 404 });
                stream.end('no such thing');
                return;
            case '/together':
                waiting.push(stream);
                if(waiting.length === togetherCount) {
                    for(const [index, each] of waiting.entries()) {
                        each.respond({ ':status': 200 });
                        each.end(`together ${String(index)}`);
                    }
                }
                return;
            case '/silent':
                // Never answers; the client's deadline or stop ends the request.
                return;
            case '/drip':
                // One piece, then silence.
                stream.respond({ ':status': 200 });
                stream.write('first');
                return;
            case '/sized':
                stream.respond({ ':status': 200, 'content-length': '10' });
                stream.end('0123456789');
                return;
            case '/counted':
                // Eleven bytes in two pieces with no declared length, so only counting can bound it.
                stream.respond({ ':status': 200 });
                stream.write('01234');
                Clock.schedule(function() {
                    stream.end('56789!');
                }, 10);
                return;
            case '/close':
                // The server ends the whole connection, mid-request, without a word.
                stream.session?.destroy();
                return;
            case undefined:
            default:
                stream.respond({ ':status': 500 });
                stream.end();
        }
    };
}

// A server listening on loopback, its sessions kept so the case can close every one.
interface ServedInterface {
    readonly origin: string;
    readonly sessions: Set<NodeHttp2.ServerHttp2Session>;
    readonly certificate: string;
    // The certificate's SHA-256 fingerprint, as TLS writes it, for the cases that pin it.
    readonly fingerprint: string;
}

// Starts an HTTP/2 server on loopback, over TLS unless asked for cleartext, closed with every session once the case ends.
async function serve(testContext: TestContext, cleartext = false): Promise<ServedInterface> {
    const made = loopbackCertificate(testContext);
    const server = cleartext
        ? NodeHttp2.createServer()
        : NodeHttp2.createSecureServer({ key: made.key, cert: made.certificate });
    server.on('stream', answerer());
    const sessions = new Set<NodeHttp2.ServerHttp2Session>();
    server.on('session', function(session) {
        sessions.add(session);
        session.on('error', function() {
            // A session the client leaves says so here, which the case expects.
        });
        session.once('close', function() {
            sessions.delete(session);
        });
    });
    await new Promise<void>(function(resolve) {
        server.listen(0, '127.0.0.1', resolve);
    });
    testContext.afterTest(async function() {
        for(const session of sessions) {
            session.destroy();
        }
        await new Promise<void>(function(resolve) {
            server.close(function() {
                resolve();
            });
        });
    });
    const address = server.address();
    if(address === null || typeof address === 'string') {
        throw new Error('the server is not listening on a port');
    }
    const scheme = cleartext ? 'http' : 'https';
    return {
        origin: `${scheme}://127.0.0.1:${String(address.port)}`,
        sessions,
        certificate: made.certificate,
        fingerprint: made.fingerprint,
    };
}

// A server on loopback that takes each connection and never speaks, so a TLS handshake with it never finishes.
async function serveSilence(testContext: TestContext): Promise<{ readonly server: SocketPortServerInterface }> {
    const served = requireSuccessOutcome(
        await Socket.serveOnLoopback(async function(connection) {
            // cohere-disable-next-line nexus/correctness-require-used-outcome -- the read only waits for the client to leave, whichever way it does
            await connection.read();
        }),
    );
    testContext.afterTest(served.server.close);
    return served;
}

// A connection to the server, trusting its certificate, closed once the case ends.
async function connectTo(testContext: TestContext, served: ServedInterface): Promise<Http2ConnectionInterface> {
    const connected = requireSuccessOutcome(
        await Http2Client.connect(served.origin, {
            timeoutInMilliseconds: 5_000,
            ...(served.origin.startsWith('https:') ? { tls: { certificateAuthorities: [served.certificate] } } : {}),
        }),
    );
    testContext.afterTest(connected.connection.close);
    return connected.connection;
}

Test.group('connect', function() {
    Test.case('connects over TLS to a server whose authority it is given', async function(testContext) {
        const served = await serve(testContext);
        const connection = await connectTo(testContext, served);
        Assert.equal(connection.origin, served.origin);
        Assert.false(connection.isGone());
    });

    Test.case('connects in cleartext to an http origin', async function(testContext) {
        const served = await serve(testContext, true);
        const connection = await connectTo(testContext, served);
        Assert.has(await connection.requestText('/text'), { outcome: 'Success', status: 200, text: 'hello ✓' });
    });

    Test.case('answers Unreachable for a certificate no authority it trusts signed', async function(testContext) {
        const served = await serve(testContext);
        const result = await Http2Client.connect(served.origin, { timeoutInMilliseconds: 5_000 });
        Assert.failed(result);
        Assert.equal(result.failure, 'Unreachable');
        Assert.equal(result.code, 'DEPTH_ZERO_SELF_SIGNED_CERT');
    });

    Test.case('trusts the certificate pinned, and no other', async function(testContext) {
        const served = await serve(testContext);
        const pinned = requireSuccessOutcome(
            await Http2Client.connect(served.origin, {
                timeoutInMilliseconds: 5_000,
                tls: { pinnedCertificateSha256: served.fingerprint.replaceAll(':', '').toLowerCase() },
            }),
        );
        testContext.afterTest(pinned.connection.close);
        Assert.has(await pinned.connection.requestText('/text'), { outcome: 'Success', text: 'hello ✓' });
        const other = await Http2Client.connect(served.origin, {
            timeoutInMilliseconds: 5_000,
            tls: { pinnedCertificateSha256: '00'.repeat(32) },
        });
        Assert.failed(other, {
            message: `cannot reach ${served.origin}: its certificate is not the one pinned (${served.fingerprint})`,
        });
        Assert.equal(other.failure, 'Unreachable');
    });

    Test.case('trusts any certificate when told why', async function(testContext) {
        const served = await serve(testContext);
        const connected = requireSuccessOutcome(
            await Http2Client.connect(served.origin, {
                timeoutInMilliseconds: 5_000,
                tls: { trustAnyCertificateBecause: 'the case made the certificate itself' },
            }),
        );
        testContext.afterTest(connected.connection.close);
        Assert.has(await connected.connection.requestText('/text'), { outcome: 'Success', text: 'hello ✓' });
    });

    Test.case(
        'throws for trust given two ways, an empty reason, or a fingerprint of the wrong length',
        async function(testContext) {
            const served = await serve(testContext);
            await Assert.rejects(
                Http2Client.connect(served.origin, {
                    tls: { certificateAuthorities: [served.certificate], trustAnyCertificateBecause: 'why' },
                }),
                { name: 'TypeError' },
            );
            await Assert.rejects(Http2Client.connect(served.origin, { tls: { trustAnyCertificateBecause: ' ' } }), {
                name: 'TypeError',
            });
            await Assert.rejects(Http2Client.connect(served.origin, { tls: { pinnedCertificateSha256: 'ab:cd' } }), {
                name: 'RangeError',
            });
            Assert.equal(served.sessions.size, 0, 'nothing was opened');
        },
    );

    Test.case('answers Unreachable for a port nothing listens on, naming only the origin', async function() {
        // A port taken and let go, which nothing listens on once its server has closed.
        const listening = requireSuccessOutcome(
            await Socket.serveOnLoopback(function(connection) {
                connection.close();
            }),
        );
        await listening.server.close();
        const origin = `https://127.0.0.1:${String(listening.server.port)}`;
        const result = await Http2Client.connect(`${origin}/a/path?token=secret`, { timeoutInMilliseconds: 5_000 });
        Assert.failed(result, { message: `cannot reach ${origin}: connection refused (ECONNREFUSED)` });
        Assert.equal(result.failure, 'Unreachable');
    });

    Test.case('answers TimedOut when the handshake does not finish in time', async function(testContext) {
        const silent = await serveSilence(testContext);
        const origin = `https://127.0.0.1:${String(silent.server.port)}`;
        const result = await Http2Client.connect(origin, { timeoutInMilliseconds: 100 });
        Assert.failed(result, { message: `${origin} didn't answer in full in time` });
        Assert.equal(result.failure, 'TimedOut');
    });

    Test.case('answers Stopped when the stop is aborted while connecting', async function(testContext) {
        const silent = await serveSilence(testContext);
        const stop = new AbortController();
        const connecting = Http2Client.connect(`https://127.0.0.1:${String(silent.server.port)}`, {
            stop: stop.signal,
            timeoutInMilliseconds: 5_000,
        });
        Clock.schedule(function() {
            stop.abort();
        }, 50);
        Assert.has(await connecting, { outcome: 'Failure', failure: 'Stopped' });
    });

    Test.case(
        'answers InvalidUrl for text that is no URL, and for a scheme HTTP/2 is not spoken over',
        async function() {
            Assert.has(await Http2Client.connect('not a url'), { outcome: 'Failure', failure: 'InvalidUrl' });
            Assert.has(await Http2Client.connect('ftp://127.0.0.1'), { outcome: 'Failure', failure: 'InvalidUrl' });
        },
    );
});

Test.group('requestText', function() {
    Test.case('answers the status, headers and whole body as text', async function(testContext) {
        const connection = await connectTo(testContext, await serve(testContext));
        const result = await connection.requestText('/text');
        Assert.succeeded(result);
        Assert.equal(result.status, 200);
        Assert.true(result.ok);
        Assert.equal(result.headers.get('x-answer'), 'yes');
        Assert.false(
            [...result.headers.keys()].some(function(name) {
                return name.startsWith(':');
            }),
            'the pseudo-headers are left out',
        );
        Assert.equal(result.text, 'hello ✓');
    });

    Test.case("sends the request's method, headers and body", async function(testContext) {
        const connection = await connectTo(testContext, await serve(testContext));
        const result = await connection.requestText('/echo', {
            method: 'POST',
            headers: { 'x-asked': 'h' },
            body: 'a body ✓',
        });
        Assert.has(result, { outcome: 'Success', status: 201, text: 'POST h a body ✓' });
    });

    Test.case(
        'answers Success for a status outside 200 to 299, with the body the server sent',
        async function(testContext) {
            const connection = await connectTo(testContext, await serve(testContext));
            const result = await connection.requestText('/missing');
            Assert.has(result, { outcome: 'Success', status: 404, ok: false, text: 'no such thing' });
        },
    );

    Test.case('carries several requests at once over the one connection', async function(testContext) {
        const served = await serve(testContext);
        const connection = await connectTo(testContext, served);
        const answers = await Promise.all(
            Array.from({ length: togetherCount }, function() {
                return connection.requestText('/together', { timeoutInMilliseconds: 5_000 });
            }),
        );
        Assert.equal(
            answers
                .map(function(answer) {
                    return answer.outcome === 'Success' ? answer.text : answer.message;
                })
                .sort(),
            ['together 0', 'together 1', 'together 2'],
        );
        Assert.equal(served.sessions.size, 1);
        // The connection carries on for the next request.
        Assert.has(await connection.requestText('/text'), { outcome: 'Success', text: 'hello ✓' });
    });

    Test.case(
        'answers TimedOut when no answer comes in time, and the connection carries on',
        async function(testContext) {
            const served = await serve(testContext);
            const connection = await connectTo(testContext, served);
            const result = await connection.requestText('/silent', { timeoutInMilliseconds: 100 });
            Assert.failed(result, { message: `${served.origin} didn't answer in full in time` });
            Assert.equal(result.failure, 'TimedOut');
            Assert.has(await connection.requestText('/text'), { outcome: 'Success', text: 'hello ✓' });
        },
    );

    Test.case('answers TimedOut with the status when the body does not end in time', async function(testContext) {
        const connection = await connectTo(testContext, await serve(testContext));
        const result = await connection.requestText('/drip', { timeoutInMilliseconds: 100 });
        Assert.has(result, { outcome: 'Failure', failure: 'TimedOut', status: 200 });
    });

    Test.case(
        "answers Stopped when the caller's stop is aborted, and the connection carries on",
        async function(testContext) {
            const served = await serve(testContext);
            const connection = await connectTo(testContext, served);
            const stop = new AbortController();
            const asking = connection.requestText('/silent', { stop: stop.signal, timeoutInMilliseconds: 5_000 });
            Clock.schedule(function() {
                stop.abort(new Error('the caller gave up'));
            }, 50);
            const result = await asking;
            Assert.failed(result, { message: `the request to ${served.origin} was stopped` });
            Assert.equal(result.failure, 'Stopped');
            Assert.false(connection.isGone());
            Assert.has(await connection.requestText('/text'), { outcome: 'Success', text: 'hello ✓' });
        },
    );

    Test.case(
        'answers TooLarge for a body past maximumBytes, by its declared length or by counting',
        async function(testContext) {
            const served = await serve(testContext);
            const connection = await connectTo(testContext, served);
            Assert.has(await connection.requestText('/sized', { maximumBytes: 10 }), {
                outcome: 'Success',
                text: '0123456789',
            });
            const declared = await connection.requestText('/sized', { maximumBytes: 9 });
            Assert.failed(declared, { message: `${served.origin}'s answer is larger than 9 bytes` });
            Assert.has(declared, { failure: 'TooLarge', status: 200 });
            Assert.has(await connection.requestText('/counted', { maximumBytes: 10, timeoutInMilliseconds: 5_000 }), {
                outcome: 'Failure',
                failure: 'TooLarge',
                status: 200,
            });
            Assert.has(await connection.requestText('/counted', { maximumBytes: 11 }), {
                outcome: 'Success',
                text: '0123456789!',
            });
        },
    );

    Test.case('throws for a request that can not mean anything', async function(testContext) {
        const connection = await connectTo(testContext, await serve(testContext));
        await Assert.rejects(connection.requestText('no-slash'), { name: 'TypeError' });
        await Assert.rejects(connection.requestText('/text', { headers: { ':authority': 'elsewhere' } }), {
            name: 'TypeError',
        });
        await Assert.rejects(connection.requestText('/text', { maximumBytes: 0 }), { name: 'RangeError' });
    });
});

Test.group('requestBytes', function() {
    Test.case('answers the whole body as bytes', async function(testContext) {
        const connection = await connectTo(testContext, await serve(testContext));
        const result = await connection.requestBytes('/sized');
        Assert.succeeded(result);
        Assert.equal(result.bytes.length, 10);
    });
});

Test.group('gone', function() {
    Test.case(
        'says the server closed the connection, and a request mid-way answers Unreachable',
        async function(testContext) {
            const served = await serve(testContext);
            const connection = await connectTo(testContext, served);
            const result = await connection.requestText('/close', { timeoutInMilliseconds: 5_000 });
            Assert.has(result, { outcome: 'Failure', failure: 'Unreachable' });
            const gone = await connection.gone;
            Assert.true(gone.gone === 'Closed' || gone.gone === 'Failed', `gone as ${gone.gone}`);
            Assert.true(connection.isGone());
            Assert.has(await connection.requestText('/text'), {
                outcome: 'Failure',
                failure: 'Unreachable',
                message: `cannot reach ${served.origin}: the connection has gone away`,
            });
        },
    );

    Test.case(
        "says the server's GOAWAY, after which a request answers Unreachable at once",
        async function(testContext) {
            const served = await serve(testContext);
            const connection = await connectTo(testContext, served);
            Assert.succeeded(await connection.requestText('/text'));
            for(const session of served.sessions) {
                session.goaway(NodeHttp2.constants.NGHTTP2_NO_ERROR);
            }
            Assert.has(await connection.gone, { gone: 'GoAway', code: 'NO_ERROR' });
            Assert.true(connection.isGone());
            Assert.has(await connection.requestText('/text'), { outcome: 'Failure', failure: 'Unreachable' });
        },
    );

    Test.case(
        'close ends requests still running as Stopped, and answers again once closed',
        async function(testContext) {
            const connection = await connectTo(testContext, await serve(testContext));
            const asking = connection.requestText('/silent', { timeoutInMilliseconds: 5_000 });
            await connection.close();
            Assert.has(await asking, { outcome: 'Failure', failure: 'Stopped' });
            Assert.has(await connection.gone, { gone: 'Stopped' });
            Assert.true(connection.isGone());
            await connection.close();
            Assert.has(await connection.requestText('/text'), { outcome: 'Failure', failure: 'Stopped' });
        },
    );

    Test.case("the connect's stop closes the connection once open", async function(testContext) {
        const served = await serve(testContext);
        const stop = new AbortController();
        const connected = requireSuccessOutcome(
            await Http2Client.connect(served.origin, {
                stop: stop.signal,
                tls: { certificateAuthorities: [served.certificate] },
            }),
        );
        testContext.afterTest(connected.connection.close);
        stop.abort();
        Assert.has(await connected.connection.gone, { gone: 'Stopped' });
    });
});

Test.group('runWithHttp2Client', function() {
    Test.case('hands the work, and everything it awaits, the client given, and the native one after', async function() {
        const client: Http2ClientAdapterInterface = {
            connect: function(origin) {
                return Promise.resolve(requestFailure('Unreachable', origin, { words: 'a stand-in connects nowhere' }));
            },
        };

        const connected = await runWithHttp2Client(client, async function() {
            await Promise.resolve();
            return Http2Client.connect('https://push.example.com');
        });

        Assert.has(connected, { outcome: 'Failure', failure: 'Unreachable' });
        Assert.contains(connected.outcome === 'Failure' ? connected.message : '', 'a stand-in connects nowhere');
        Assert.equal(currentHttp2Client(), Http2ClientNativeAdapter);
    });
});
