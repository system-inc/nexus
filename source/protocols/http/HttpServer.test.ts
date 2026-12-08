// Holds HttpServer to what it hands a handler and what it sends back, and to leaving nothing open once closed, against
// servers on loopback each case starts itself, asked through Socket and requestDeviceText.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { requestDeviceText } from '@nexus/source/protocols/http/HttpDeviceRequest';
import { HttpServer, type HttpServerRequestInterface } from '@nexus/source/protocols/http/HttpServer';
import { Socket } from '@nexus/source/protocols/socket/Socket';
import { loopbackCertificate } from '@nexus/source/protocols/socket/tests/LoopbackCertificate';
import { Test } from '@nexus/source/testing/Test';

Test.group('serveOnLoopback', function() {
    Test.case('hands the handler the request whole and sends what it answers', async function(testContext) {
        const handed = Promise.withResolvers<HttpServerRequestInterface>();
        const served = requireSuccessOutcome(
            await HttpServer.serveOnLoopback(function(request) {
                handed.resolve(request);
                return {
                    status: 201,
                    headers: { 'content-type': 'text/plain', 'set-cookie': ['first=1', 'second=2'] },
                    body: 'made ✓',
                };
            }),
        );
        testContext.afterTest(served.server.close);
        Assert.equal(served.server.origin, `http://127.0.0.1:${String(served.server.port)}`);
        const answer = await requestDeviceText(`${served.server.origin}/things/1?size=large`, {
            method: 'POST',
            headers: { 'X-Asked': 'yes' },
            body: 'a body ✓',
            timeoutInMilliseconds: 2_000,
        });
        Assert.succeeded(answer);
        Assert.equal(answer.status, 201);
        Assert.equal(answer.text, 'made ✓');
        Assert.equal(answer.headers.getSetCookie(), ['first=1', 'second=2']);
        const request = await handed.promise;
        Assert.equal(request.method, 'POST');
        Assert.equal(request.target, '/things/1?size=large');
        Assert.equal(request.path, '/things/1');
        Assert.equal(request.query.get('size'), 'large');
        Assert.equal(request.headers.get('x-asked'), 'yes');
        Assert.equal(request.text, 'a body ✓');
    });

    Test.case('answers 500 for a handler that throws, and writes why', async function(testContext) {
        const written = Promise.withResolvers<string>();
        const served = requireSuccessOutcome(
            await HttpServer.serveOnLoopback(
                function() {
                    throw new Error('the handler gave up');
                },
                { writeFailure: written.resolve },
            ),
        );
        testContext.afterTest(served.server.close);
        const answer = await requestDeviceText(`${served.server.origin}/broken`, { timeoutInMilliseconds: 2_000 });
        Assert.has(answer, { outcome: 'Success', status: 500 });
        Assert.equal(
            await written.promise,
            `answering a request at 127.0.0.1:${String(served.server.port)} failed: the handler gave up`,
        );
    });

    Test.case('writes a bug a handler throws with its stack', async function(testContext) {
        const written = Promise.withResolvers<string>();
        const served = requireSuccessOutcome(
            await HttpServer.serveOnLoopback(
                function() {
                    throw new TypeError('the handler is wrong');
                },
                { writeFailure: written.resolve },
            ),
        );
        testContext.afterTest(served.server.close);
        Assert.has(await requestDeviceText(`${served.server.origin}/broken`, { timeoutInMilliseconds: 2_000 }), {
            status: 500,
        });
        Assert.matches(
            await written.promise,
            /^bug in answering GET \/broken at 127\.0\.0\.1:\d+: TypeError: the handler is wrong/u,
        );
    });

    Test.case('answers 413 for a body longer than allowed, without calling the handler', async function(testContext) {
        let called = false;
        const served = requireSuccessOutcome(
            await HttpServer.serveOnLoopback(
                function() {
                    called = true;
                    return { status: 200 };
                },
                { maximumRequestBytes: 4 },
            ),
        );
        testContext.afterTest(served.server.close);
        const answer = await requestDeviceText(`${served.server.origin}/`, {
            method: 'POST',
            body: 'longer than four',
            timeoutInMilliseconds: 2_000,
        });
        Assert.has(answer, { outcome: 'Success', status: 413 });
        Assert.false(called);
    });

    Test.case('serves HTTPS with the certificate given', async function(testContext) {
        const made = loopbackCertificate(testContext);
        const served = requireSuccessOutcome(
            await HttpServer.serveOnLoopback(
                function() {
                    return { status: 200, body: 'secret' };
                },
                { tls: made },
            ),
        );
        testContext.afterTest(served.server.close);
        Assert.equal(served.server.origin, `https://127.0.0.1:${String(served.server.port)}`);
        const answer = await requestDeviceText(served.server.origin, {
            tls: { certificateAuthorities: [made.certificate] },
            timeoutInMilliseconds: 2_000,
        });
        Assert.has(answer, { outcome: 'Success', status: 200, text: 'secret' });
    });
});

Test.group('close', function() {
    Test.case('closes a kept-alive connection, and leaves nothing listening', async function() {
        const served = requireSuccessOutcome(
            await HttpServer.serveOnLoopback(function() {
                return { status: 200, body: 'kept' };
            }),
        );
        const address = { host: '127.0.0.1', port: served.server.port };
        const connected = requireSuccessOutcome(await Socket.connect(address, { timeoutInMilliseconds: 2_000 }));
        requireSuccessOutcome(await connected.connection.write('GET / HTTP/1.1\r\nHost: loopback\r\n\r\n'));
        const statusLine = await connected.connection.readLine();
        Assert.has(statusLine, { outcome: 'Success', line: 'HTTP/1.1 200 OK' });
        // Read the rest of the answer, then wait on the connection the server keeps alive.
        while(true) {
            const line = await connected.connection.readLine();
            if(line.outcome === 'Failure' || line.ended || line.line === '') {
                break;
            }
        }
        Assert.succeeded(await connected.connection.readBytes(4));
        const waiting = connected.connection.read();
        await served.server.close();
        Assert.has(await waiting, { outcome: 'Success', ended: true });
        connected.connection.close();
        Assert.false(await Socket.answers(address, { timeoutInMilliseconds: 500 }));
        // Closing again answers the same.
        await served.server.close();
    });
});

Test.group('serveOnPort', function() {
    Test.case('answers InUse for a port a server already holds', async function(testContext) {
        const first = requireSuccessOutcome(
            await HttpServer.serveOnLoopback(function() {
                return { status: 200 };
            }),
        );
        testContext.afterTest(first.server.close);
        const second = await HttpServer.serveOnPort({ host: '127.0.0.1', port: first.server.port }, function() {
            return { status: 200 };
        });
        Assert.failed(second, {
            message: `cannot serve 127.0.0.1:${String(first.server.port)}: address in use (EADDRINUSE)`,
        });
        Assert.equal(second.failure, 'InUse');
    });

    Test.case('throws for an address no server can have', async function() {
        function handler(): { readonly status: number } {
            return { status: 200 };
        }
        await Assert.rejects(HttpServer.serveOnPort({ host: '127.0.0.1', port: 70_000 }, handler), {
            name: 'RangeError',
        });
        await Assert.rejects(HttpServer.serveOnPort({ host: '', port: 0 }, handler), { name: 'TypeError' });
    });
});
