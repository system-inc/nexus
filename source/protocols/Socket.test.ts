// Holds Socket's connecting, conversing, probing and serving to what each answers, against Unix sockets in the case's
// own temporary directory and servers on loopback each case starts itself, plain and over TLS with a certificate the
// case makes for itself.

// Dependencies - Node
import type * as NodeNet from 'node:net';
import * as NodeTls from 'node:tls';

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import {
    currentSocket,
    runWithSocket,
    Socket,
    type SocketAdapterHearingInterface,
    type SocketAdapterInterface,
    type SocketAdapterOpenOptionsInterface,
    type SocketAdapterStreamInterface,
} from '@nexus/source/protocols/Socket';
import type { SocketConnectionInterface } from '@nexus/source/protocols/SocketConnection';
import { SocketNativeAdapter } from '@nexus/source/protocols/socket/SocketNativeAdapter';
import { loopbackCertificate } from '@nexus/source/protocols/tests/LoopbackCertificate';
import { socketLoopbackOnlyAdapter } from '@nexus/source/protocols/tests/SocketLoopbackOnlyAdapter';
import { Test, type TestContext } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';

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
    return Path.join(testContext.temporaryDirectory(), name);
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

/*
 * A TLS server on loopback with a certificate the case made, which says hello to each connection and closes it, and
 * keeps the server name each handshake sent, false for one that sent none.
 */
async function tlsServer(testContext: TestContext): Promise<{
    readonly port: number;
    readonly certificate: string;
    readonly fingerprint: string;
    readonly serverNamesHeard: readonly (string | false | null)[];
}> {
    const made = loopbackCertificate(testContext);
    const serverNamesHeard: (string | false | null)[] = [];
    const server = NodeTls.createServer({ cert: made.certificate, key: made.key }, function(socket) {
        serverNamesHeard.push(socket.servername);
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
    return { port: address.port, certificate: made.certificate, fingerprint: made.fingerprint, serverNamesHeard };
}

// A stream of a pretend world's, which hands over the pieces given and ends, and keeps what is written to it.
function pretendStream(
    incoming: readonly string[],
    peerCertificateSha256: string | undefined,
): { readonly stream: SocketAdapterStreamInterface; readonly written: string[]; readonly isDestroyed: () => boolean } {
    const written: string[] = [];
    let destroyed = false;
    const stream: SocketAdapterStreamInterface = {
        localAddress: { host: '10.0.0.2', port: 50_000 },
        remoteAddress: { host: '::ffff:10.0.0.1', port: 7_000 },
        peerCertificateSha256,
        pieces: async function*() {
            for(const piece of incoming) {
                yield utf8ToBytes(piece);
            }
        },
        closed: Promise.resolve({ outcome: 'Success' }),
        stopReading: function() {
            destroyed = true;
        },
        write: async function(bytes) {
            written.push(bytesToUtf8(bytes));
            return { outcome: 'Success' };
        },
        end: async function() {
            return { outcome: 'Success' };
        },
        destroy: function() {
            destroyed = true;
        },
    };
    return {
        stream,
        written,
        isDestroyed: function() {
            return destroyed;
        },
    };
}

// A pretend world's Socket whose open answers what open says, keeping what each open was told.
function pretendSocket(open: SocketAdapterInterface['open']): {
    readonly socket: SocketAdapterInterface;
    readonly told: SocketAdapterOpenOptionsInterface[];
} {
    const told: SocketAdapterOpenOptionsInterface[] = [];
    return {
        socket: {
            open: function(address, options) {
                told.push(options);
                return open(address, options);
            },
            listen: function() {
                throw new Error('this pretend world only opens');
            },
        },
        told,
    };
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
        Clock.schedule(function() {
            stop.abort();
        }, 50);
        const result = await connecting;
        Assert.failed(result, { message: `connecting to 127.0.0.1:${String(served.server.port)} was stopped` });
        Assert.equal(result.failure, 'Stopped');
    });

    /*
     * Whether a socket holds small writes back can't be seen from here, and on loopback a peer acknowledges at once, so
     * the case holds no-delay to talking as any connection does, both ends asking for it and over TLS too.
     */
    Test.case('talks with no delay asked for at both ends, plain and over TLS', async function(testContext) {
        const served = requireSuccessOutcome(await Socket.serveOnLoopback(echoLines, { noDelay: true }));
        testContext.afterTest(served.server.close);
        const connected = requireSuccessOutcome(
            await Socket.connect(
                { host: '127.0.0.1', port: served.server.port },
                { noDelay: true, timeoutInMilliseconds: 2_000 },
            ),
        );
        testContext.afterTest(function() {
            connected.connection.close();
        });
        for(const word of ['one', 'two', 'three']) {
            requireSuccessOutcome(await connected.connection.write(`${word}\n`));
            Assert.has(await connected.connection.readLine(), { outcome: 'Success', line: `said ${word}` });
        }
        const server = await tlsServer(testContext);
        const overTls = requireSuccessOutcome(
            await Socket.connect(
                { host: 'localhost', port: server.port },
                {
                    tls: { certificateAuthorities: [server.certificate] },
                    noDelay: true,
                    timeoutInMilliseconds: 2_000,
                },
            ),
        );
        testContext.afterTest(function() {
            overTls.connection.close();
        });
        Assert.has(await overTls.connection.readLine(), { outcome: 'Success', line: 'hello' });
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
            Assert.equal(result.untrustedBecause, 'SelfSigned');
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
        Assert.equal(result.untrustedBecause, 'NameMismatch');
    });

    // TLS's server name holds no address, and Node from 25 throws for one given as it, so an address is checked
    // against the certificate and never sent, where a name is sent too.
    Test.table(
        'checks the certificate against the address or name connected to or named, sending only a name',
        [
            { name: 'an address connected to', host: '127.0.0.1', serverName: undefined, heard: undefined },
            { name: 'an address named', host: '127.0.0.1', serverName: '127.0.0.1', heard: undefined },
            {
                name: 'an address named for a name connected to',
                host: 'localhost',
                serverName: '127.0.0.1',
                heard: undefined,
            },
            { name: 'a name connected to', host: 'localhost', serverName: undefined, heard: 'localhost' },
        ],
        async function(testContext, row) {
            const server = await tlsServer(testContext);
            const connected = await Socket.connect(
                { host: row.host, port: server.port },
                {
                    tls: {
                        certificateAuthorities: [server.certificate],
                        ...(row.serverName === undefined ? {} : { serverName: row.serverName }),
                    },
                    timeoutInMilliseconds: 2_000,
                },
            );
            Assert.succeeded(connected);
            testContext.afterTest(function() {
                connected.connection.close();
            });
            Assert.has(await connected.connection.readLine(), { outcome: 'Success', line: 'hello' });
            // Node says false for a handshake that sent no name.
            Assert.equal(server.serverNamesHeard, [row.heard ?? false]);
        },
    );

    Test.case('answers Untrusted for a certificate made out to another address', async function(testContext) {
        const server = await tlsServer(testContext);
        const result = await Socket.connect(
            { host: '127.0.0.1', port: server.port },
            { tls: { certificateAuthorities: [server.certificate], serverName: '127.0.0.2' } },
        );
        Assert.failed(result);
        Assert.has(result, {
            failure: 'Untrusted',
            code: 'ERR_TLS_CERT_ALTNAME_INVALID',
            untrustedBecause: 'NameMismatch',
        });
    });

    Test.case('trusts the certificate pinned, and no other', async function(testContext) {
        const server = await tlsServer(testContext);
        const pinned = await Socket.connect(
            { host: '127.0.0.1', port: server.port },
            { tls: { pinnedCertificateSha256: server.fingerprint.replaceAll(':', '').toLowerCase() } },
        );
        Assert.succeeded(pinned);
        pinned.connection.close();
        const other = await Socket.connect(
            { host: '127.0.0.1', port: server.port },
            { tls: { pinnedCertificateSha256: '00'.repeat(32) } },
        );
        Assert.failed(other, {
            message: `cannot connect to 127.0.0.1:${String(server.port)}: its certificate is not the one pinned (${server.fingerprint})`,
        });
        Assert.equal(other.failure, 'Untrusted');
        Assert.equal(other.untrustedBecause, 'Other');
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
        Clock.schedule(function() {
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

    Test.case(
        'reads its deadline and waits between asks on the clock in effect',
        { manualClock: true },
        async function(testContext) {
            const path = socketPathIn(testContext, 'never.socket');
            let result: Awaited<ReturnType<typeof Socket.waitUntilAnswers>> | undefined;
            const waiting = Socket.waitUntilAnswers(
                { path },
                { timeoutInMilliseconds: 1_000, intervalInMilliseconds: 100 },
            ).then(function(answered) {
                result = answered;
            });
            // Each ask fails at once for a path nothing is at; the clock moves only while a wait between asks holds it.
            for(let turn = 0; turn < 10_000 && result === undefined; turn++) {
                if(testContext.clock.pendingCount() > 0) {
                    await testContext.clock.advanceAsynchronously(100);
                }
                else {
                    await new Promise(function(resolve) {
                        setImmediate(resolve);
                    });
                }
            }
            await waiting;
            Assert.has(result, { outcome: 'Failure', failure: 'TimedOut' });
            Assert.equal(
                testContext.clock.nowInMilliseconds(),
                1_000,
                'the deadline passed on the manual clock, as it moved',
            );
        },
    );
});

Test.group('the Socket in effect', function() {
    Test.case('is the one runWithSocket handed the work, which every Socket call asks', async function() {
        const loopbackOnly = socketLoopbackOnlyAdapter();
        Assert.same(currentSocket(), SocketNativeAdapter);
        await runWithSocket(loopbackOnly.socket, async function() {
            Assert.has(await Socket.connect({ host: '192.0.2.1', port: 80 }, { timeoutInMilliseconds: 1_000 }), {
                outcome: 'Failure',
                failure: 'NotPermitted',
            });
            Assert.false(await Socket.answers({ host: '192.0.2.1', port: 80 }, { timeoutInMilliseconds: 1_000 }));
            const served = requireSuccessOutcome(await Socket.serveOnLoopback(echoLines));
            try {
                const answer = await Socket.converse(
                    { host: '127.0.0.1', port: served.server.port },
                    async function(connection) {
                        requireSuccessOutcome(await connection.write('hello\n'));
                        return connection.readLine();
                    },
                    { timeoutInMilliseconds: 2_000 },
                );
                Assert.has(answer, { outcome: 'Success', line: 'said hello' });
            }
            finally {
                await served.server.close();
            }
        });
        Assert.equal(loopbackOnly.refused, ['192.0.2.1', '192.0.2.1']);
        Assert.same(currentSocket(), SocketNativeAdapter);
    });
});

Test.group('Socket over a world of its own', function() {
    Test.case(
        "frames a pretend world's stream, and checks its pin against the certificate the world saw",
        async function() {
            const fingerprint = 'ab'.repeat(32);
            const opened: ReturnType<typeof pretendStream>[] = [];
            const world = pretendSocket(async function() {
                const each = pretendStream(['first li', 'ne\r\nsecond\n'], fingerprint);
                opened.push(each);
                return { outcome: 'Success', stream: each.stream };
            });
            await runWithSocket(world.socket, async function() {
                const address = { host: 'device.local', port: 7_000 };
                const connected = requireSuccessOutcome(
                    await Socket.connect(address, { tls: { pinnedCertificateSha256: fingerprint.toUpperCase() } }),
                );
                Assert.equal(connected.connection.remoteAddress, { host: '10.0.0.1', port: 7_000 });
                Assert.has(await connected.connection.readLine(), { line: 'first line' });
                Assert.has(await connected.connection.readLine(), { line: 'second' });
                Assert.has(await connected.connection.readLine(), { outcome: 'Success', ended: true });
                requireSuccessOutcome(await connected.connection.writeJsonLine({ asked: true }));
                Assert.equal(opened[0]?.written, ['{"asked":true}\n']);
                connected.connection.close();
                Assert.true(opened[0]?.isDestroyed() ?? false);

                const other = await Socket.connect(address, { tls: { pinnedCertificateSha256: '00'.repeat(32) } });
                Assert.failed(other, {
                    message: `cannot connect to device.local:7000: its certificate is not the one pinned (${'AB:'.repeat(31)}AB)`,
                });
                Assert.equal(other.untrustedBecause, 'Other');
                Assert.true(opened[1]?.isDestroyed() ?? false);
            });
            Assert.has(world.told[0], { noDelay: false, tls: { checksCertificate: false, serverName: undefined } });
        },
    );

    Test.case(
        'answers TimedOut on the clock in effect, and tells a world still opening to stop',
        { manualClock: true },
        async function(testContext) {
            const world = pretendSocket(function(_, options) {
                return new Promise(function(resolve) {
                    options.signal.addEventListener('abort', function() {
                        resolve({ outcome: 'Failure', code: undefined, message: 'stopped' });
                    });
                });
            });
            await runWithSocket(world.socket, async function() {
                const connecting = Socket.connect({ host: '192.0.2.1', port: 80 }, { timeoutInMilliseconds: 5_000 });
                await testContext.clock.advanceAsynchronously(5_000);
                Assert.failed(await connecting, { message: 'cannot connect to 192.0.2.1:80 in 5000 ms' });
            });
            Assert.true(world.told[0]?.signal.aborted ?? false);
            Assert.equal(testContext.clock.pendingCount(), 0, 'connect lets its timer go');
        },
    );

    Test.case(
        'serves each stream its world hands over, and closes those still open when the server closes',
        async function() {
            const hearings: SocketAdapterHearingInterface[] = [];
            let listenerClosed = false;
            const world: SocketAdapterInterface = {
                open: function() {
                    throw new Error('this pretend world only listens');
                },
                listen: async function(_, __, hearing) {
                    hearings.push(hearing);
                    return {
                        outcome: 'Success',
                        listener: {
                            address: { host: '127.0.0.1', port: 4_000 },
                            close: async function() {
                                listenerClosed = true;
                            },
                        },
                    };
                },
            };
            await runWithSocket(world, async function() {
                const heard = Promise.withResolvers<string>();
                const served = requireSuccessOutcome(
                    await Socket.serveOnLoopback(async function(connection) {
                        const line = await connection.readLine();
                        heard.resolve(line.outcome === 'Success' && !line.ended ? line.line : 'nothing');
                        // Held open, for the server's close to close.
                    }),
                );
                Assert.equal(served.server.port, 4_000);
                const accepted = pretendStream(['hello\n'], undefined);
                Assert.exists(hearings[0]).eachStream(accepted.stream);
                Assert.equal(await heard.promise, 'hello');
                Assert.false(accepted.isDestroyed());
                await served.server.close();
                Assert.true(listenerClosed);
                Assert.true(accepted.isDestroyed());
            });
        },
    );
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
