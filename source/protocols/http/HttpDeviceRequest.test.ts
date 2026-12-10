// Holds requestDeviceText to the answer each server gives, against servers on loopback each case starts itself: an
// HttpServer for a well-made answer, and a socket that writes an answer byte for byte as a device's own server does,
// plain and over TLS with a certificate the case makes for itself.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { runWithSocket, Socket } from '@nexus/source/protocols/Socket';
import type { SocketConnectionInterface } from '@nexus/source/protocols/SocketConnection';
import { requestDeviceText } from '@nexus/source/protocols/http/HttpDeviceRequest';
import { HttpServer, type HttpServerRequestInterface } from '@nexus/source/protocols/http/HttpServer';
import { loopbackCertificate } from '@nexus/source/protocols/tests/LoopbackCertificate';
import { socketLoopbackOnlyAdapter } from '@nexus/source/protocols/tests/SocketLoopbackOnlyAdapter';
import { Test, type TestContext } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';

// Reads a request's head, to its blank line, as a device's server does before it answers.
async function readRequestHead(connection: SocketConnectionInterface): Promise<string[]> {
    const lines: string[] = [];
    while(true) {
        const line = await connection.readLine();
        if(line.outcome === 'Failure' || line.ended || line.line === '') {
            return lines;
        }
        lines.push(line.line);
    }
}

/*
 * A server on loopback that reads each request's head and then does what answer says: writes it, byte for byte, and
 * closes, or anything else with the connection. Answers the origin to ask.
 */
async function deviceServer(
    testContext: TestContext,
    answer: string | ((connection: SocketConnectionInterface) => Promise<void>),
): Promise<string> {
    const served = requireSuccessOutcome(
        await Socket.serveOnLoopback(async function(connection) {
            await readRequestHead(connection);
            if(typeof answer === 'string') {
                const written = await connection.write(answer);
                const ended = written.outcome === 'Failure' ? written : await connection.endWriting();
                // A client that left before the whole answer, as one past its maximumBytes does, ends the exchange.
                if(ended.outcome === 'Failure') {
                    connection.close();
                }
                return;
            }
            await answer(connection);
        }),
    );
    testContext.afterTest(served.server.close);
    return `http://127.0.0.1:${String(served.server.port)}`;
}

// Hears everything the client sends, answering nothing, until the client goes.
async function hearUntilClosed(connection: SocketConnectionInterface): Promise<void> {
    while(true) {
        const piece = await connection.read();
        if(piece.outcome === 'Failure' || piece.ended) {
            return;
        }
    }
}

// A server on loopback that hears everything sent and never answers.
async function silentServer(testContext: TestContext): Promise<number> {
    const served = requireSuccessOutcome(await Socket.serveOnLoopback(hearUntilClosed));
    testContext.afterTest(served.server.close);
    return served.server.port;
}

Test.group('requestDeviceText', function() {
    Test.case('sends the request and reads the answer whole', async function(testContext) {
        const handed = Promise.withResolvers<HttpServerRequestInterface>();
        const served = requireSuccessOutcome(
            await HttpServer.serveOnLoopback(function(request) {
                handed.resolve(request);
                return { status: 200, headers: { 'x-answer': 'yes' }, body: 'hello ✓' };
            }),
        );
        testContext.afterTest(served.server.close);
        const answer = await requestDeviceText(`${served.server.origin}/config?x=1`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{"on":true}',
            timeoutInMilliseconds: 2_000,
        });
        Assert.succeeded(answer);
        Assert.equal(answer.status, 200);
        Assert.true(answer.ok);
        Assert.equal(answer.text, 'hello ✓');
        Assert.equal(answer.headers.get('x-answer'), 'yes');
        const request = await handed.promise;
        Assert.equal(request.target, '/config?x=1');
        Assert.equal(request.headers.get('host'), `127.0.0.1:${String(served.server.port)}`);
        Assert.equal(request.headers.get('connection'), 'close');
        Assert.equal(request.headers.get('content-length'), '11');
        Assert.equal(request.text, '{"on":true}');
    });

    Test.case('answers a status outside 200 to 299 as an answer', async function(testContext) {
        const origin = await deviceServer(testContext, 'HTTP/1.1 404 Not Found\r\nContent-Length: 7\r\n\r\nmissing');
        Assert.has(await requestDeviceText(`${origin}/nothing`, { timeoutInMilliseconds: 2_000 }), {
            outcome: 'Success',
            status: 404,
            ok: false,
            text: 'missing',
        });
    });

    Test.case('reads a chunked body', async function(testContext) {
        const origin = await deviceServer(
            testContext,
            'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5;name=x\r\nhello\r\n6\r\n world\r\n0\r\nTrailer: t\r\n\r\n',
        );
        Assert.has(await requestDeviceText(origin, { timeoutInMilliseconds: 2_000 }), {
            outcome: 'Success',
            text: 'hello world',
        });
    });

    Test.case(
        'answers BodyInterrupted for a chunked body closed where the next chunk belongs, unless told to take it',
        async function(testContext) {
            const origin = await deviceServer(
                testContext,
                'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n',
            );
            const strict = await requestDeviceText(origin, { timeoutInMilliseconds: 2_000 });
            Assert.failed(strict, { message: `${origin}'s answer was cut off: failed` });
            Assert.equal(strict.failure, 'BodyInterrupted');
            Assert.equal(strict.status, 200);
            Assert.has(
                await requestDeviceText(origin, { timeoutInMilliseconds: 2_000, chunkedBodyMayEndByClosing: true }),
                { outcome: 'Success', text: 'hello' },
            );
        },
    );

    Test.case(
        'reads what devices write: bare line feeds, a folded header, a header Headers refuses, an interim head',
        async function(testContext) {
            const origin = await deviceServer(
                testContext,
                'HTTP/1.1 100 Continue\r\n\r\n' +
                    'HTTP/1.0 200\nX-Folded: one\n  two\nBad Name: left out\nSet-Cookie: a=1\nSet-Cookie: b=2\n\nto the close',
            );
            const answer = await requestDeviceText(origin, { timeoutInMilliseconds: 2_000 });
            Assert.succeeded(answer);
            Assert.equal(answer.status, 200);
            Assert.equal(answer.text, 'to the close');
            Assert.equal(answer.headers.get('x-folded'), 'one two');
            Assert.equal(answer.headers.getSetCookie(), ['a=1', 'b=2']);
            // Headers names each Set-Cookie apart, and the one whose name holds a space is left out.
            Assert.equal([...answer.headers.keys()], ['set-cookie', 'set-cookie', 'x-folded']);
        },
    );

    Test.case('reads no body for HEAD, 204 and 304', async function(testContext) {
        const origin = await deviceServer(testContext, 'HTTP/1.1 204 No Content\r\nContent-Length: 5\r\n\r\n');
        Assert.has(await requestDeviceText(origin, { timeoutInMilliseconds: 2_000 }), {
            outcome: 'Success',
            status: 204,
            text: '',
        });
    });

    Test.case('answers BodyInterrupted for a body shorter than its length', async function(testContext) {
        const origin = await deviceServer(testContext, 'HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\npartial');
        const answer = await requestDeviceText(origin, { timeoutInMilliseconds: 2_000 });
        Assert.failed(answer);
        Assert.equal(answer.failure, 'BodyInterrupted');
        Assert.equal(answer.status, 200);
    });

    Test.case(
        'answers Unreachable with ECONNRESET for a server that closes before answering',
        async function(testContext) {
            const origin = await deviceServer(testContext, async function(connection) {
                connection.close();
            });
            const answer = await requestDeviceText(origin, { timeoutInMilliseconds: 2_000 });
            Assert.failed(answer);
            Assert.equal(answer.failure, 'Unreachable');
            Assert.equal(answer.code, 'ECONNRESET');
        },
    );

    Test.case('answers Unreachable for a port nothing listens on', async function() {
        const served = requireSuccessOutcome(
            await HttpServer.serveOnLoopback(function() {
                return { status: 200 };
            }),
        );
        await served.server.close();
        const answer = await requestDeviceText(served.server.origin, { timeoutInMilliseconds: 2_000 });
        Assert.failed(answer, { message: `cannot reach ${served.server.origin}: connection refused (ECONNREFUSED)` });
        Assert.equal(answer.failure, 'Unreachable');
        Assert.equal(answer.code, 'ECONNREFUSED');
    });

    Test.case('answers Invalid for an answer that is not HTTP', async function(testContext) {
        const origin = await deviceServer(testContext, 'SSH-2.0-OpenSSH\r\n');
        Assert.failed(await requestDeviceText(origin, { timeoutInMilliseconds: 2_000 }), {
            message: `${origin}'s answer is not HTTP`,
        });
    });

    Test.case('answers TimedOut for a server that never answers, within the deadline', async function(testContext) {
        const port = await silentServer(testContext);
        const startedAt = Clock.elapsedInMilliseconds();
        const answer = await requestDeviceText(`http://127.0.0.1:${String(port)}/`, { timeoutInMilliseconds: 100 });
        Assert.failed(answer, { message: `http://127.0.0.1:${String(port)} didn't answer in full in time` });
        Assert.equal(answer.failure, 'TimedOut');
        Assert.true(Clock.elapsedInMilliseconds() - startedAt < 1_500);
    });

    Test.case('answers TimedOut when the TLS handshake takes the whole deadline', async function(testContext) {
        const port = await silentServer(testContext);
        const answer = await requestDeviceText(`https://127.0.0.1:${String(port)}/`, { timeoutInMilliseconds: 100 });
        Assert.has(answer, { outcome: 'Failure', failure: 'TimedOut' });
    });

    Test.case('answers TimedOut, with the status, for a body that stops arriving', async function(testContext) {
        const origin = await deviceServer(testContext, async function(connection) {
            const written = await connection.write('HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nsome');
            if(written.outcome === 'Success') {
                await hearUntilClosed(connection);
            }
        });
        const answer = await requestDeviceText(origin, { timeoutInMilliseconds: 100 });
        Assert.has(answer, { outcome: 'Failure', failure: 'TimedOut', status: 200 });
    });

    Test.case("answers Stopped when the caller's stop is aborted", async function(testContext) {
        const port = await silentServer(testContext);
        const stop = new AbortController();
        Clock.schedule(function() {
            stop.abort();
        }, 50);
        const answer = await requestDeviceText(`http://127.0.0.1:${String(port)}/`, {
            timeoutInMilliseconds: 5_000,
            stop: stop.signal,
        });
        Assert.has(answer, { outcome: 'Failure', failure: 'Stopped' });
    });

    Test.case('answers TooLarge by the declared length and by counting', async function(testContext) {
        const declared = await deviceServer(testContext, 'HTTP/1.1 200 OK\r\nContent-Length: 10\r\n\r\n0123456789');
        Assert.has(await requestDeviceText(declared, { timeoutInMilliseconds: 2_000, maximumBytes: 4 }), {
            outcome: 'Failure',
            failure: 'TooLarge',
            status: 200,
        });
        const counted = await deviceServer(testContext, 'HTTP/1.1 200 OK\r\n\r\n0123456789');
        Assert.has(await requestDeviceText(counted, { timeoutInMilliseconds: 2_000, maximumBytes: 4 }), {
            outcome: 'Failure',
            failure: 'TooLarge',
        });
    });

    Test.case('answers InvalidUrl for text that is no http or https URL', async function() {
        Assert.has(await requestDeviceText('not a url', { timeoutInMilliseconds: 100 }), { failure: 'InvalidUrl' });
        Assert.has(await requestDeviceText('ftp://127.0.0.1/', { timeoutInMilliseconds: 100 }), {
            failure: 'InvalidUrl',
        });
    });

    Test.case('throws for options that cannot mean anything', async function() {
        const url = 'http://127.0.0.1:1/';
        await Assert.rejects(
            requestDeviceText(url, { timeoutInMilliseconds: 100, tls: { trustAnyCertificateBecause: 'why' } }),
            { name: 'TypeError' },
        );
        await Assert.rejects(
            requestDeviceText(url, { timeoutInMilliseconds: 100, headers: { 'Content-Length': '1' } }),
            { name: 'TypeError' },
        );
        await Assert.rejects(
            requestDeviceText(url, { timeoutInMilliseconds: 100, headers: { 'X-Injected': 'a\r\nB: c' } }),
            { name: 'TypeError' },
        );
        await Assert.rejects(requestDeviceText(url, { timeoutInMilliseconds: -1 }), { name: 'RangeError' });
        await Assert.rejects(requestDeviceText(url, { timeoutInMilliseconds: 100, maximumBytes: 0 }), {
            name: 'RangeError',
        });
    });
});

Test.group('requestDeviceText over TLS', function() {
    // An HTTPS server on loopback with a certificate the case made.
    async function httpsServer(
        testContext: TestContext,
    ): Promise<{ readonly origin: string; readonly fingerprint: string }> {
        const made = loopbackCertificate(testContext);
        const served = requireSuccessOutcome(
            await HttpServer.serveOnLoopback(
                function() {
                    return { status: 200, body: 'over TLS' };
                },
                { tls: made },
            ),
        );
        testContext.afterTest(served.server.close);
        return { origin: served.server.origin, fingerprint: made.fingerprint };
    }

    Test.case('trusts the certificate pinned, and no other', async function(testContext) {
        const server = await httpsServer(testContext);
        Assert.has(
            await requestDeviceText(server.origin, {
                timeoutInMilliseconds: 2_000,
                tls: { pinnedCertificateSha256: server.fingerprint },
            }),
            { outcome: 'Success', text: 'over TLS' },
        );
        const other = await requestDeviceText(server.origin, {
            timeoutInMilliseconds: 2_000,
            tls: { pinnedCertificateSha256: '00'.repeat(32) },
        });
        Assert.failed(other, { message: `cannot reach ${server.origin}: its certificate is not the one pinned` });
        Assert.equal(other.failure, 'Unreachable');
    });

    Test.case('trusts any certificate when told why', async function(testContext) {
        const server = await httpsServer(testContext);
        Assert.has(
            await requestDeviceText(server.origin, {
                timeoutInMilliseconds: 2_000,
                tls: { trustAnyCertificateBecause: 'the test server signs its own' },
            }),
            { outcome: 'Success', text: 'over TLS' },
        );
    });

    Test.case(
        "answers Unreachable for a self-signed certificate under the system's authorities",
        async function(testContext) {
            const server = await httpsServer(testContext);
            const answer = await requestDeviceText(server.origin, { timeoutInMilliseconds: 2_000 });
            Assert.failed(answer, {
                message: `cannot reach ${server.origin}: its certificate is self-signed (DEPTH_ZERO_SELF_SIGNED_CERT)`,
            });
            Assert.equal(answer.code, 'DEPTH_ZERO_SELF_SIGNED_CERT');
        },
    );
});

Test.group('requestDeviceText through the Socket in effect', function() {
    Test.case('asks through the Socket runWithSocket handed the work', async function() {
        const loopbackOnly = socketLoopbackOnlyAdapter();
        const answer = await runWithSocket(loopbackOnly.socket, function() {
            return requestDeviceText('http://192.0.2.1/status', { timeoutInMilliseconds: 2_000 });
        });
        Assert.failed(answer, { message: 'cannot reach http://192.0.2.1: permission denied (EPERM)' });
        Assert.equal(answer.failure, 'Unreachable');
        Assert.equal(answer.code, 'EPERM');
        Assert.equal(loopbackOnly.refused, ['192.0.2.1']);
    });
});
