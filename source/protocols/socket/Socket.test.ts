// Holds Socket's connecting, conversing, probing and serving to what each answers, against Unix sockets in the case's
// own temporary directory and servers on loopback each case starts itself, plain and over TLS with a certificate the
// case makes for itself.

// Dependencies - Node
import * as NodeCrypto from 'node:crypto';
import type * as NodeNet from 'node:net';
import * as NodePath from 'node:path';
import * as NodeTls from 'node:tls';

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Socket } from '@nexus/source/protocols/socket/Socket';
import type { SocketConnectionInterface } from '@nexus/source/protocols/socket/SocketConnection';
import { Program } from '@nexus/source/system/Program';
import { Test, type TestContext } from '@nexus/source/testing/Test';

// A server side that answers each line it reads with the line said back, until the peer closes.
async function echoLines(connection: SocketConnectionInterface): Promise<void> {
    while(true) {
        const line = await connection.readLine();
        if(line.outcome === 'Failure' || line.ended) {
            connection.close();
            return;
        }
        const written = await connection.write(`said ${line.line}\n`);
        if(written.outcome === 'Failure') {
            return;
        }
    }
}

// A server side that hears everything sent and never answers, so the peer waits.
async function silent(connection: SocketConnectionInterface): Promise<void> {
    while(true) {
        const piece = await connection.read();
        if(piece.outcome === 'Failure' || piece.ended) {
            return;
        }
    }
}

// A Unix socket path in the case's own temporary directory.
function socketPathIn(testContext: TestContext, name: string): string {
    return NodePath.join(testContext.temporaryDirectory(), name);
}

// A port on loopback nothing listens on: one a server took, once it has closed.
async function closedPort(): Promise<number> {
    const served = requireSuccessOutcome(await Socket.serveOnLoopback(silent));
    await served.server.close();
    return served.server.port;
}

// A socket file a server left behind: one renamed away from under the server before it closed, which the system
// would otherwise remove.
async function staleSocketFile(testContext: TestContext, path: string): Promise<void> {
    const livePath = socketPathIn(testContext, 'live.socket');
    const served = requireSuccessOutcome(await Socket.serveAtPath(livePath, silent));
    requireSuccessOutcome(File.move(livePath, path));
    await served.server.close();
}

// What openssl reads as its whole configuration, so the case never reads the machine's own. LibreSSL's req refuses to
// run without a distinguished_name section, even an empty one, when -subj gives the name.
const opensslConfiguration = '[req]\ndistinguished_name = name\n[name]\n';

/*
 * A private key and a self-signed certificate for localhost and 127.0.0.1, made by openssl in the case's own temporary
 * directory, which is removed when the case ends. Made at run time, never kept in the repository, so no private key
 * sits there for secret scanners to flag or a reader to copy. openssl makes them because Node makes key pairs but not
 * X.509 certificates. The key's curve is written by name, as LibreSSL otherwise writes it out in full and Node refuses
 * it.
 */
function loopbackCertificate(testContext: TestContext): { readonly certificate: string; readonly key: string } {
    const directory = testContext.temporaryDirectory();
    const configurationPath = NodePath.join(directory, 'openssl.cnf');
    const keyPath = NodePath.join(directory, 'key.pem');
    const certificatePath = NodePath.join(directory, 'certificate.pem');
    requireSuccessOutcome(File.write(configurationPath, opensslConfiguration));
    const made = Program.run(
        'openssl',
        [
            'req',
            '-x509',
            '-config',
            configurationPath,
            '-newkey',
            'ec',
            '-pkeyopt',
            'ec_paramgen_curve:prime256v1',
            '-pkeyopt',
            'ec_param_enc:named_curve',
            '-nodes',
            '-keyout',
            keyPath,
            '-out',
            certificatePath,
            '-subj',
            '/CN=localhost',
            '-addext',
            'subjectAltName=DNS:localhost,IP:127.0.0.1',
            '-days',
            '1',
        ],
        // OpenSSL 3 loads the file OPENSSL_CONF names before any command runs, the machine's own when it is unset.
        { environmentChanges: { OPENSSL_CONF: configurationPath }, timeoutInMilliseconds: 30_000 },
    );
    if(made.outcome === 'Failure') {
        throw new Error(
            `the TLS cases make their certificate with openssl, which must be on the path: ${made.message}`,
        );
    }
    return {
        certificate: requireSuccessOutcome(File.readText(certificatePath)).text,
        key: requireSuccessOutcome(File.readText(keyPath)).text,
    };
}

// A TLS server on loopback with a certificate the case made, which says hello to each connection and closes it.
async function tlsServer(testContext: TestContext): Promise<{ readonly port: number; readonly certificate: string }> {
    const made = loopbackCertificate(testContext);
    const server = NodeTls.createServer({ cert: made.certificate, key: made.key }, function(socket) {
        socket.end('hello\n');
    });
    server.on('tlsClientError', function() {
        // A client that refuses the certificate ends the handshake, as the cases that answer Untrusted mean it to.
    });
    await new Promise<void>(function(resolve) {
        server.listen(0, '127.0.0.1', resolve);
    });
    testContext.afterTest(async function() {
        await new Promise<void>(function(resolve) {
            server.close(function() {
                resolve();
            });
        });
    });
    const address: NodeNet.AddressInfo | string | null = server.address();
    if(address === null || typeof address === 'string') {
        throw new Error('the TLS server is not listening on a port');
    }
    return { port: address.port, certificate: made.certificate };
}

Test.group('connect', function() {
    Test.case('connects to a Unix socket and talks over it', async function(testContext) {
        const path = socketPathIn(testContext, 'echo.socket');
        const served = requireSuccessOutcome(await Socket.serveAtPath(path, echoLines));
        testContext.afterTest(served.server.close);
        const connected = await Socket.connect({ path }, { timeoutInMilliseconds: 2_000 });
        Assert.succeeded(connected);
        testContext.afterTest(function() {
            connected.connection.close();
        });
        requireSuccessOutcome(await connected.connection.write('hello\n'));
        Assert.has(await connected.connection.readLine(), { outcome: 'Success', line: 'said hello' });
    });

    Test.case('answers NotFound for a path nothing is at', async function(testContext) {
        const path = socketPathIn(testContext, 'missing.socket');
        const result = await Socket.connect({ path });
        Assert.failed(result, { message: `cannot connect to ${path}: no such file (ENOENT)` });
        Assert.equal(result.failure, 'NotFound');
        Assert.equal(result.code, 'ENOENT');
    });

    Test.case('answers Refused for a socket file a server left behind', async function(testContext) {
        const path = socketPathIn(testContext, 'stale.socket');
        await staleSocketFile(testContext, path);
        const result = await Socket.connect({ path });
        Assert.failed(result, { message: `cannot connect to ${path}: connection refused (ECONNREFUSED)` });
        Assert.equal(result.failure, 'Refused');
    });

    Test.case('answers NotSocket for a file that is no socket', async function(testContext) {
        const path = socketPathIn(testContext, 'plain.txt');
        requireSuccessOutcome(File.write(path, 'text'));
        const result = await Socket.connect({ path });
        Assert.failed(result);
        Assert.equal(result.failure, 'NotSocket');
    });

    Test.case('answers Refused for a port nothing listens on', async function() {
        const port = await closedPort();
        const result = await Socket.connect({ host: '127.0.0.1', port });
        Assert.failed(result, {
            message: `cannot connect to 127.0.0.1:${String(port)}: connection refused (ECONNREFUSED)`,
        });
        Assert.equal(result.failure, 'Refused');
    });

    Test.case('answers TimedOut when the TLS handshake takes longer than the timeout', async function(testContext) {
        // A server that accepts and says nothing never finishes the handshake.
        const served = requireSuccessOutcome(await Socket.serveOnLoopback(silent));
        testContext.afterTest(served.server.close);
        const result = await Socket.connect(
            { host: '127.0.0.1', port: served.server.port },
            { tls: true, timeoutInMilliseconds: 100 },
        );
        Assert.failed(result, { message: `cannot connect to 127.0.0.1:${String(served.server.port)} in 100 ms` });
        Assert.equal(result.failure, 'TimedOut');
    });

    Test.case("answers Stopped when the caller's stop is aborted while connecting", async function(testContext) {
        const served = requireSuccessOutcome(await Socket.serveOnLoopback(silent));
        testContext.afterTest(served.server.close);
        const stop = new AbortController();
        const connecting = Socket.connect(
            { host: '127.0.0.1', port: served.server.port },
            { tls: true, stop: stop.signal },
        );
        setTimeout(function() {
            stop.abort();
        }, 50);
        const result = await connecting;
        Assert.failed(result, { message: `connecting to 127.0.0.1:${String(served.server.port)} was stopped` });
        Assert.equal(result.failure, 'Stopped');
    });

    Test.case('throws for an address no socket can have', async function() {
        await Assert.rejects(Socket.connect({ host: '127.0.0.1', port: 70_000 }), { name: 'RangeError' });
        await Assert.rejects(Socket.connect({ host: '127.0.0.1', port: 0 }), { name: 'RangeError' });
        await Assert.rejects(Socket.connect({ path: '' }), { name: 'TypeError' });
    });
});

Test.group('connect over TLS', function() {
    Test.case('trusts a server signed by an authority given', async function(testContext) {
        const server = await tlsServer(testContext);
        const connected = await Socket.connect(
            { host: 'localhost', port: server.port },
            { tls: { certificateAuthorities: [server.certificate] }, timeoutInMilliseconds: 2_000 },
        );
        Assert.succeeded(connected);
        testContext.afterTest(function() {
            connected.connection.close();
        });
        Assert.has(await connected.connection.readLine(), { outcome: 'Success', line: 'hello' });
    });

    Test.case(
        "answers Untrusted for a self-signed certificate under the system's authorities",
        async function(testContext) {
            const server = await tlsServer(testContext);
            const result = await Socket.connect({ host: '127.0.0.1', port: server.port }, { tls: true });
            Assert.failed(result, {
                message: `cannot connect to 127.0.0.1:${String(server.port)}: its certificate is self-signed (DEPTH_ZERO_SELF_SIGNED_CERT)`,
            });
            Assert.equal(result.failure, 'Untrusted');
        },
    );

    Test.case('answers Untrusted for a certificate made out to another name', async function(testContext) {
        const server = await tlsServer(testContext);
        const result = await Socket.connect(
            { host: '127.0.0.1', port: server.port },
            { tls: { certificateAuthorities: [server.certificate], serverName: 'example.com' } },
        );
        Assert.failed(result);
        Assert.equal(result.failure, 'Untrusted');
        Assert.equal(result.code, 'ERR_TLS_CERT_ALTNAME_INVALID');
    });

    Test.case('trusts the certificate pinned, and no other', async function(testContext) {
        const server = await tlsServer(testContext);
        const fingerprint = new NodeCrypto.X509Certificate(server.certificate).fingerprint256;
        const pinned = await Socket.connect(
            { host: '127.0.0.1', port: server.port },
            { tls: { pinnedCertificateSha256: fingerprint.replaceAll(':', '').toLowerCase() } },
        );
        Assert.succeeded(pinned);
        pinned.connection.close();
        const other = await Socket.connect(
            { host: '127.0.0.1', port: server.port },
            { tls: { pinnedCertificateSha256: '00'.repeat(32) } },
        );
        Assert.failed(other, {
            message: `cannot connect to 127.0.0.1:${String(server.port)}: its certificate is not the one pinned (${fingerprint})`,
        });
        Assert.equal(other.failure, 'Untrusted');
    });

    Test.case('trusts any certificate when told why', async function(testContext) {
        const server = await tlsServer(testContext);
        const connected = await Socket.connect(
            { host: '127.0.0.1', port: server.port },
            { tls: { trustAnyCertificateBecause: 'the test server signs its own' } },
        );
        Assert.succeeded(connected);
        connected.connection.close();
    });

    Test.case(
        'throws for trust given two ways, an empty reason, or a fingerprint of the wrong length',
        async function() {
            const address = { host: '127.0.0.1', port: 1 };
            await Assert.rejects(
                Socket.connect(address, { tls: { certificateAuthorities: [], trustAnyCertificateBecause: 'why' } }),
                { name: 'TypeError' },
            );
            await Assert.rejects(Socket.connect(address, { tls: { trustAnyCertificateBecause: ' ' } }), {
                name: 'TypeError',
            });
            await Assert.rejects(Socket.connect(address, { tls: { pinnedCertificateSha256: 'ab:cd' } }), {
                name: 'RangeError',
            });
        },
    );
});

Test.group('converse', function() {
    Test.case("answers the conversation's answer and closes the connection", async function(testContext) {
        const closedByPeer = Promise.withResolvers<boolean>();
        const served = requireSuccessOutcome(
            await Socket.serveOnLoopback(async function(connection) {
                await echoLines(connection);
                closedByPeer.resolve(true);
            }),
        );
        testContext.afterTest(served.server.close);
        const answer = await Socket.converse(
            { host: '127.0.0.1', port: served.server.port },
            async function(connection) {
                const written = await connection.write('ping\n');
                if(written.outcome === 'Failure') {
                    return written;
                }
                return connection.readLine();
            },
            { timeoutInMilliseconds: 2_000 },
        );
        Assert.has(answer, { outcome: 'Success', line: 'said ping' });
        Assert.true(await closedByPeer.promise);
    });

    Test.case('answers TimedOut when the peer is silent past the deadline', async function(testContext) {
        const served = requireSuccessOutcome(await Socket.serveOnLoopback(silent));
        testContext.afterTest(served.server.close);
        const answer = await Socket.converse(
            { host: '127.0.0.1', port: served.server.port },
            async function(connection) {
                return connection.readLine();
            },
            { timeoutInMilliseconds: 100 },
        );
        Assert.failed(answer, { message: `127.0.0.1:${String(served.server.port)} didn't finish in time` });
        Assert.equal(answer.failure, 'TimedOut');
    });

    Test.case(
        'answers TimedOut at the deadline for a conversation waiting on something else',
        async function(testContext) {
            const served = requireSuccessOutcome(await Socket.serveOnLoopback(silent));
            testContext.afterTest(served.server.close);
            const answer = await Socket.converse(
                { host: '127.0.0.1', port: served.server.port },
                async function() {
                    await delay(1_000);
                    return 'too late';
                },
                { timeoutInMilliseconds: 50 },
            );
            Assert.has(answer, { failure: 'TimedOut' });
        },
    );

    Test.case('answers TimedOut when connecting takes the whole deadline', async function(testContext) {
        const served = requireSuccessOutcome(await Socket.serveOnLoopback(silent));
        testContext.afterTest(served.server.close);
        const answer = await Socket.converse(
            { host: '127.0.0.1', port: served.server.port },
            // Answers a result, as a real conversation does, never reached here.
            async function() {
                return { outcome: 'Success' } as const;
            },
            { tls: true, timeoutInMilliseconds: 100 },
        );
        Assert.failed(answer, { message: `cannot connect to 127.0.0.1:${String(served.server.port)} in time` });
        Assert.equal(answer.failure, 'TimedOut');
    });

    Test.case('answers why connecting failed', async function(testContext) {
        const path = socketPathIn(testContext, 'missing.socket');
        const answer = await Socket.converse({ path }, async function() {
            return 'never asked';
        });
        Assert.has(answer, { failure: 'NotFound' });
    });
});

Test.group('answers', function() {
    Test.case('answers true where a server listens and false where none does', async function(testContext) {
        const path = socketPathIn(testContext, 'live.socket');
        const served = requireSuccessOutcome(await Socket.serveAtPath(path, silent));
        testContext.afterTest(served.server.close);
        Assert.true(await Socket.answers({ path }, { timeoutInMilliseconds: 1_000 }));
        const stalePath = socketPathIn(testContext, 'stale.socket');
        await staleSocketFile(testContext, stalePath);
        Assert.false(await Socket.answers({ path: stalePath }, { timeoutInMilliseconds: 1_000 }));
        Assert.false(
            await Socket.answers({ path: socketPathIn(testContext, 'none') }, { timeoutInMilliseconds: 1_000 }),
        );
    });
});

Test.group('waitUntilAnswers', function() {
    Test.case('answers Success once a server starting later listens', async function(testContext) {
        const path = socketPathIn(testContext, 'later.socket');
        setTimeout(function() {
            void Socket.serveAtPath(path, silent).then(function(served) {
                testContext.afterTest(requireSuccessOutcome(served).server.close);
            });
        }, 100);
        Assert.succeeded(await Socket.waitUntilAnswers({ path }, { timeoutInMilliseconds: 2_000 }));
    });

    Test.case('answers TimedOut when nothing answers in time', async function(testContext) {
        const path = socketPathIn(testContext, 'never.socket');
        const result = await Socket.waitUntilAnswers(
            { path },
            { timeoutInMilliseconds: 150, intervalInMilliseconds: 20 },
        );
        Assert.failed(result, { message: `nothing answered at ${path} in 150 ms` });
        Assert.equal(result.failure, 'TimedOut');
    });
});

Test.group('serveAtPath', function() {
    Test.case('sets the permissions asked for, and removes the socket file once closed', async function(testContext) {
        const path = socketPathIn(testContext, 'private.socket');
        const served = requireSuccessOutcome(await Socket.serveAtPath(path, silent, { permissions: 0o600 }));
        const status = File.status(path);
        Assert.succeeded(status);
        Assert.equal(status.type, 'Socket');
        Assert.equal(status.permissions, 0o600);
        await served.server.close();
        Assert.true(File.missing(path));
    });

    Test.case('clears a socket file a server left behind, and serves there', async function(testContext) {
        const path = socketPathIn(testContext, 'reused.socket');
        await staleSocketFile(testContext, path);
        const served = await Socket.serveAtPath(path, echoLines);
        Assert.succeeded(served);
        testContext.afterTest(served.server.close);
        Assert.true(await Socket.answers({ path }, { timeoutInMilliseconds: 1_000 }));
    });

    Test.case('answers InUse where a server already answers', async function(testContext) {
        const path = socketPathIn(testContext, 'taken.socket');
        const first = requireSuccessOutcome(await Socket.serveAtPath(path, silent));
        testContext.afterTest(first.server.close);
        const second = await Socket.serveAtPath(path, silent);
        Assert.failed(second, { message: `cannot serve ${path}: a server already answers there` });
        Assert.equal(second.failure, 'InUse');
    });

    Test.case('answers NotSocket for a file that is no socket, and leaves it', async function(testContext) {
        const path = socketPathIn(testContext, 'plain.txt');
        requireSuccessOutcome(File.write(path, 'kept'));
        const result = await Socket.serveAtPath(path, silent);
        Assert.failed(result, { message: `cannot serve ${path}: something other than a socket is there` });
        Assert.equal(result.failure, 'NotSocket');
        Assert.has(File.readText(path), { outcome: 'Success', text: 'kept' });
    });

    Test.case('closes the connections still open when the server closes', async function(testContext) {
        const path = socketPathIn(testContext, 'closing.socket');
        const served = requireSuccessOutcome(await Socket.serveAtPath(path, silent));
        const connected = requireSuccessOutcome(await Socket.connect({ path }));
        testContext.afterTest(function() {
            connected.connection.close();
        });
        const waiting = connected.connection.read();
        await served.server.close();
        Assert.has(await waiting, { outcome: 'Success', ended: true });
    });
});

Test.group('serveOnPort', function() {
    Test.case('answers InUse for a port a server already holds', async function(testContext) {
        const first = requireSuccessOutcome(await Socket.serveOnLoopback(silent));
        testContext.afterTest(first.server.close);
        const second = await Socket.serveOnPort({ host: '127.0.0.1', port: first.server.port }, silent);
        Assert.failed(second, {
            message: `cannot serve 127.0.0.1:${String(first.server.port)}: address in use (EADDRINUSE)`,
        });
        Assert.equal(second.failure, 'InUse');
    });

    Test.case('writes what a connection handler throws and closes its connection', async function(testContext) {
        const written = Promise.withResolvers<string>();
        const served = requireSuccessOutcome(
            await Socket.serveOnLoopback(
                function() {
                    throw new Error('the handler gave up');
                },
                { writeFailure: written.resolve },
            ),
        );
        testContext.afterTest(served.server.close);
        const connected = requireSuccessOutcome(await Socket.connect({ host: '127.0.0.1', port: served.server.port }));
        testContext.afterTest(function() {
            connected.connection.close();
        });
        Assert.has(await connected.connection.read(), { outcome: 'Success', ended: true });
        Assert.equal(
            await written.promise,
            `serving a connection at 127.0.0.1:${String(served.server.port)} failed: the handler gave up`,
        );
    });

    Test.case('writes a bug a connection handler throws with its stack', async function(testContext) {
        const written = Promise.withResolvers<string>();
        const served = requireSuccessOutcome(
            await Socket.serveOnLoopback(
                function() {
                    throw new TypeError('the handler is wrong');
                },
                { writeFailure: written.resolve },
            ),
        );
        testContext.afterTest(served.server.close);
        const connected = requireSuccessOutcome(await Socket.connect({ host: '127.0.0.1', port: served.server.port }));
        testContext.afterTest(function() {
            connected.connection.close();
        });
        Assert.matches(
            await written.promise,
            /^bug in serving a connection at 127\.0\.0\.1:\d+: TypeError: the handler is wrong/u,
        );
    });
});
