// Holds WebSocket's client and servers to RFC 6455 against servers each case starts itself: an HttpServer on loopback,
// plain and over TLS with a certificate the case makes, and a Unix socket in the case's own temporary directory. A
// client written by hand over Socket sends the frames this client never would; Node's own WebSocket and the ws package's
// server, where it is installed, check that both ends speak the protocol as others do.

// Dependencies - Node
import * as NodeNet from 'node:net';
import * as NodeTls from 'node:tls';

// Dependencies - Nexus
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Path } from '@nexus/source/file-system/Path';
import { Socket } from '@nexus/source/protocols/Socket';
import type { SocketConnectionInterface } from '@nexus/source/protocols/SocketConnection';
import {
    WebSocket,
    type WebSocketConnectOptionsInterface,
    type WebSocketEachConnectionType,
    type WebSocketServeOptionsInterface,
} from '@nexus/source/protocols/WebSocket';
import type {
    WebSocketConnectionInterface,
    WebSocketReceiveResultType,
} from '@nexus/source/protocols/WebSocketConnection';
import {
    webSocketClientRequest,
    webSocketKey,
    webSocketRejectionStatus,
} from '@nexus/source/protocols/WebSocketHandshake';
import { requestDeviceText } from '@nexus/source/protocols/http/HttpDeviceRequest';
import { HttpServer, type HttpServerListeningInterface } from '@nexus/source/protocols/http/HttpServer';
import { loopbackCertificate } from '@nexus/source/protocols/tests/LoopbackCertificate';
import {
    decodeWebSocketClosePayload,
    encodeWebSocketFrame,
    type WebSocketFrameInterface,
} from '@nexus/source/protocols/web-socket-connection/WebSocketFrame';
import { Test, type TestContext } from '@nexus/source/testing/Test';
import { isObjectRecord } from '@nexus/source/validation/Guard';

// The masking key the hand-written client masks every frame with.
const handMaskingKey = new Uint8Array([0x0a, 0x0b, 0x0c, 0x0d]);

// A server side that sends each message back as it came, until the connection ends.
async function echo(connection: WebSocketConnectionInterface): Promise<void> {
    while(true) {
        const received = await connection.receive();
        if(received.outcome === 'Failure' || received.ended) {
            return;
        }
        const sent = await connection.send(
            received.message.kind === 'Text' ? received.message.text : received.message.bytes,
        );
        if(sent.outcome === 'Failure') {
            return;
        }
    }
}

// An HttpServer on loopback that answers plain requests with text and opens a WebSocket for each upgrade.
async function servedOnLoopback(
    testContext: TestContext,
    eachConnection: WebSocketEachConnectionType,
    options: WebSocketServeOptionsInterface = {},
): Promise<HttpServerListeningInterface> {
    const served = requireSuccessOutcome(
        await HttpServer.serveOnLoopback(
            function() {
                return { status: 200, body: 'plain' };
            },
            { upgrade: WebSocket.upgradeHandler(eachConnection, options) },
        ),
    );
    testContext.afterTest(served.server.close);
    return served.server;
}

function urlOf(server: HttpServerListeningInterface, path = '/socket'): string {
    return `ws://127.0.0.1:${String(server.port)}${path}`;
}

// A WebSocket opened by this client, terminated when the case ends.
async function opened(
    testContext: TestContext,
    url: string,
    options: WebSocketConnectOptionsInterface = {},
): Promise<WebSocketConnectionInterface> {
    const result = requireSuccessOutcome(await WebSocket.connect(url, { timeoutInMilliseconds: 2_000, ...options }));
    testContext.afterTest(function() {
        result.connection.terminate();
    });
    return result.connection;
}

// The server side's connection and what its first receive answered, for a case to check.
function firstReceive(): {
    readonly eachConnection: WebSocketEachConnectionType;
    readonly connection: Promise<WebSocketConnectionInterface>;
    readonly received: Promise<WebSocketReceiveResultType>;
} {
    const connection = Promise.withResolvers<WebSocketConnectionInterface>();
    const received = Promise.withResolvers<WebSocketReceiveResultType>();
    return {
        eachConnection: async function(serverConnection) {
            connection.resolve(serverConnection);
            received.resolve(await serverConnection.receive());
        },
        connection: connection.promise,
        received: received.promise,
    };
}

// A client written by hand over a socket, its opening handshake done and the server's 101 read.
async function handWrittenClient(testContext: TestContext, port: number): Promise<SocketConnectionInterface> {
    const connected = requireSuccessOutcome(
        await Socket.connect({ host: '127.0.0.1', port }, { timeoutInMilliseconds: 2_000 }),
    );
    testContext.afterTest(function() {
        connected.connection.close();
    });
    requireSuccessOutcome(
        await connected.connection.write(
            webSocketClientRequest(new URL(`ws://127.0.0.1:${String(port)}/`), webSocketKey()),
        ),
    );
    Assert.has(await connected.connection.readLine({ timeoutInMilliseconds: 2_000 }), {
        line: 'HTTP/1.1 101 Switching Protocols',
    });
    while(true) {
        const line = requireSuccessOutcome(await connected.connection.readLine({ timeoutInMilliseconds: 2_000 }));
        if(line.ended || line.line === '') {
            return connected.connection;
        }
    }
}

// One frame a server sent, read by hand.
async function serverFrame(connection: SocketConnectionInterface): Promise<WebSocketFrameInterface> {
    const first = requireSuccessOutcome(await connection.readBytes(2, { timeoutInMilliseconds: 2_000 }));
    Assert.false(first.ended, 'the server sent a frame');
    const [firstByte = 0, secondByte = 0] = first.bytes;
    let length = secondByte & 0x7f;
    if(length === 126) {
        const extended = requireSuccessOutcome(await connection.readBytes(2, { timeoutInMilliseconds: 2_000 }));
        Assert.false(extended.ended);
        length = new DataView(extended.bytes.buffer).getUint16(0);
    }
    const payload = requireSuccessOutcome(await connection.readBytes(length, { timeoutInMilliseconds: 2_000 }));
    Assert.false(payload.ended);
    const opcodes = { 0x1: 'Text', 0x2: 'Binary', 0x8: 'Close', 0x9: 'Ping', 0xa: 'Pong' } as const;
    const opcode = opcodes[(firstByte & 0x0f) as keyof typeof opcodes];
    return { final: (firstByte & 0x80) !== 0, opcode, payload: payload.bytes };
}

function handFrame(frame: WebSocketFrameInterface): Uint8Array {
    return encodeWebSocketFrame(frame, handMaskingKey);
}

Test.group('connect', function() {
    Test.case(
        'opens a WebSocket on loopback, echoes text and bytes, and leaves plain requests answered',
        async function(testContext) {
            const server = await servedOnLoopback(testContext, echo);
            const connection = await opened(testContext, urlOf(server));
            Assert.true(connection.isOpen());
            Assert.succeeded(await connection.send('hello ✓'));
            Assert.equal(await connection.receive(), {
                outcome: 'Success',
                ended: false,
                message: { kind: 'Text', text: 'hello ✓' },
            });
            const bytes = new Uint8Array(70_000).map(function(value, index) {
                return index % 251;
            });
            Assert.succeeded(await connection.send(bytes));
            Assert.equal(await connection.receive(), {
                outcome: 'Success',
                ended: false,
                message: { kind: 'Binary', bytes },
            });
            Assert.has(await requestDeviceText(server.origin, { timeoutInMilliseconds: 2_000 }), {
                outcome: 'Success',
                status: 200,
                text: 'plain',
            });
        },
    );

    Test.case('offers subprotocols a server may choose none of', async function(testContext) {
        const offered = Promise.withResolvers<string | null>();
        const served = await servedOnLoopback(testContext, function(connection, request) {
            offered.resolve(request.headers.get('sec-websocket-protocol'));
            return echo(connection);
        });
        const result = requireSuccessOutcome(
            await WebSocket.connect(urlOf(served), {
                timeoutInMilliseconds: 2_000,
                protocols: ['codex-app-server', 'codex-client.ahra'],
            }),
        );
        testContext.afterTest(function() {
            result.connection.terminate();
        });
        Assert.equal(result.protocol, undefined);
        Assert.equal(await offered.promise, 'codex-app-server, codex-client.ahra');
    });

    Test.case('opens a WebSocket at a Unix socket path, asking the URL path', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'rpc.socket');
        const target = Promise.withResolvers<string>();
        const served = requireSuccessOutcome(
            await WebSocket.serveAtPath(path, function(connection, request) {
                target.resolve(request.target);
                return echo(connection);
            }),
        );
        testContext.afterTest(served.server.close);
        const connection = await opened(testContext, 'ws://localhost/rpc?client=test', { socketPath: path });
        Assert.succeeded(await connection.send('{"method":"initialize"}'));
        Assert.has(await connection.receive(), { message: { kind: 'Text', text: '{"method":"initialize"}' } });
        Assert.equal(await target.promise, '/rpc?client=test');
    });

    Test.case('opens a WebSocket over TLS to a wss: URL', async function(testContext) {
        const made = loopbackCertificate(testContext);
        const served = requireSuccessOutcome(
            await HttpServer.serveOnLoopback(
                function() {
                    return { status: 200 };
                },
                { tls: made, upgrade: WebSocket.upgradeHandler(echo) },
            ),
        );
        testContext.afterTest(served.server.close);
        const connection = await opened(testContext, `wss://127.0.0.1:${String(served.server.port)}/`, {
            tls: { certificateAuthorities: [made.certificate] },
        });
        Assert.succeeded(await connection.send('secret'));
        Assert.has(await connection.receive(), { message: { kind: 'Text', text: 'secret' } });
        // A device that signs its own certificate, as a Samsung TV does, is trusted by saying why.
        const device = await opened(testContext, `wss://127.0.0.1:${String(served.server.port)}/`, {
            tls: { trustAnyCertificateBecause: 'the case made the certificate itself' },
        });
        Assert.succeeded(await device.send('device'));
        Assert.has(await device.receive(), { message: { kind: 'Text', text: 'device' } });
    });

    // TLS's server name holds no address, and Node from 25 throws for one given as it, so over a path the URL's address
    // is checked against the certificate and never sent.
    Test.case(
        "opens a WebSocket over TLS at a Unix socket path, checking the certificate against the URL's address",
        async function(testContext) {
            const made = loopbackCertificate(testContext);
            const directory = testContext.temporaryDirectory();
            const plainPath = Path.join(directory, 'plain.socket');
            const securePath = Path.join(directory, 'secure.socket');
            const served = requireSuccessOutcome(await WebSocket.serveAtPath(plainPath, echo));
            testContext.afterTest(served.server.close);
            // Ends TLS at securePath and passes each connection's bytes to the plain server and back.
            const passing = new Set<NodeNet.Socket>();
            const secureServer = NodeTls.createServer({ cert: made.certificate, key: made.key }, function(secure) {
                const plain = NodeNet.connect(plainPath);
                for(const socket of [secure, plain]) {
                    passing.add(socket);
                    socket.on('error', function() {
                        // A side ended by the case's close says so here, which the case expects.
                    });
                    socket.once('close', function() {
                        secure.destroy();
                        plain.destroy();
                    });
                }
                secure.pipe(plain).pipe(secure);
            });
            secureServer.on('tlsClientError', function() {
                // A client that refuses the certificate ends the handshake, as the case means one to.
            });
            await new Promise<void>(function(resolve) {
                secureServer.listen(securePath, resolve);
            });
            testContext.afterTest(async function() {
                for(const socket of passing) {
                    socket.destroy();
                }
                await new Promise<void>(function(resolve) {
                    secureServer.close(function() {
                        resolve();
                    });
                });
            });
            const connection = await opened(testContext, 'wss://127.0.0.1/rpc', {
                socketPath: securePath,
                tls: { certificateAuthorities: [made.certificate] },
            });
            Assert.succeeded(await connection.send('over a path'));
            Assert.has(await connection.receive(), { message: { kind: 'Text', text: 'over a path' } });
            const elsewhere = await WebSocket.connect('wss://127.0.0.2/rpc', {
                socketPath: securePath,
                tls: { certificateAuthorities: [made.certificate] },
                timeoutInMilliseconds: 2_000,
            });
            Assert.failed(elsewhere);
            Assert.has(elsewhere, { failure: 'Untrusted', code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
        },
    );

    Test.case(
        'answers Rejected for a server that answers the handshake with another status',
        async function(testContext) {
            const served = requireSuccessOutcome(
                await HttpServer.serveOnLoopback(function() {
                    return { status: 404, body: 'no sockets here' };
                }),
            );
            testContext.afterTest(served.server.close);
            const result = await WebSocket.connect(`ws://127.0.0.1:${String(served.server.port)}/`, {
                timeoutInMilliseconds: 2_000,
            });
            Assert.failed(result);
            Assert.equal(result.failure, 'Rejected');
            Assert.equal(result.text, 'HTTP/1.1 404 Not Found');
            Assert.equal(webSocketRejectionStatus(result), 404);
        },
    );

    Test.case('answers TimedOut for a server that never answers the handshake', async function(testContext) {
        const served = requireSuccessOutcome(
            await Socket.serveOnLoopback(async function(connection) {
                while(true) {
                    const read = await connection.read();
                    if(read.outcome === 'Failure' || read.ended) {
                        return;
                    }
                }
            }),
        );
        testContext.afterTest(served.server.close);
        const result = await WebSocket.connect(`ws://127.0.0.1:${String(served.server.port)}/`, {
            timeoutInMilliseconds: 200,
        });
        Assert.failed(result, {
            message: `cannot open a WebSocket to 127.0.0.1:${String(served.server.port)} in 200 ms`,
        });
        Assert.equal(result.failure, 'TimedOut');
    });

    Test.case('throws for a URL that is no ws: or wss: URL', async function() {
        await Assert.rejects(WebSocket.connect('http://127.0.0.1/'), { name: 'TypeError' });
        await Assert.rejects(WebSocket.connect('not a url'), { name: 'TypeError' });
    });
});

Test.group('close', function() {
    Test.case(
        'runs the closing handshake from the client, the server hearing its code and reason',
        async function(testContext) {
            const server = firstReceive();
            const served = await servedOnLoopback(testContext, server.eachConnection);
            const connection = await opened(testContext, urlOf(served));
            await connection.close({ code: 4000, reason: 'done' });
            Assert.equal(await server.received, {
                outcome: 'Success',
                ended: true,
                closeCode: 4000,
                closeReason: 'done',
            });
            Assert.false(connection.isOpen());
            Assert.has(await connection.receive(), { outcome: 'Success', ended: true, closeCode: 4000 });
            Assert.has(await connection.send('late'), { outcome: 'Failure', failure: 'Stopped' });
            // Closing again does nothing more, and the end the server's close carried stays the answer.
            await connection.close();
            Assert.has(await connection.receive(), { outcome: 'Success', ended: true, closeCode: 4000 });
        },
    );

    Test.case('hears the server close while a receive waits', async function(testContext) {
        const serverClosed = Promise.withResolvers<WebSocketReceiveResultType>();
        const served = await servedOnLoopback(testContext, async function(connection) {
            await connection.close({ code: 1001, reason: 'going away' });
            serverClosed.resolve(await connection.receive());
        });
        const connection = await opened(testContext, urlOf(served));
        Assert.equal(await connection.receive(), {
            outcome: 'Success',
            ended: true,
            closeCode: 1001,
            closeReason: 'going away',
        });
        // The client answered the close with its code, which the server's receive answers after the close.
        Assert.has(await serverClosed.promise, { outcome: 'Success', ended: true, closeCode: 1001 });
    });

    Test.case('lets a receive already waiting take the peer close', async function(testContext) {
        const served = await servedOnLoopback(testContext, echo);
        const connection = await opened(testContext, urlOf(served));
        const waiting = connection.receive();
        await connection.close();
        Assert.has(await waiting, { outcome: 'Success', ended: true, closeCode: 1000 });
    });

    Test.case(
        'closes when the peer never answers the close, a receive after answering TimedOut',
        async function(testContext) {
            const release = Promise.withResolvers<void>();
            testContext.afterTest(function() {
                release.resolve();
            });
            const served = await servedOnLoopback(testContext, function() {
                // Never receives, so never hears the close.
                return release.promise;
            });
            const connection = await opened(testContext, urlOf(served));
            await connection.close({ timeoutInMilliseconds: 100 });
            Assert.false(connection.isOpen());
            Assert.has(await connection.receive(), { outcome: 'Failure', failure: 'TimedOut' });
        },
    );
});

Test.group('control frames', function() {
    Test.case(
        'answers a ping between the fragments of a message, and puts the message together',
        async function(testContext) {
            const served = await servedOnLoopback(testContext, echo);
            const client = await handWrittenClient(testContext, served.port);
            requireSuccessOutcome(
                await client.write(handFrame({ final: false, opcode: 'Text', payload: utf8ToBytes('Hel') })),
            );
            requireSuccessOutcome(
                await client.write(handFrame({ final: true, opcode: 'Ping', payload: utf8ToBytes('are you there') })),
            );
            requireSuccessOutcome(
                await client.write(handFrame({ final: true, opcode: 'Continuation', payload: utf8ToBytes('lo') })),
            );
            const pong = await serverFrame(client);
            Assert.equal(pong.opcode, 'Pong');
            Assert.equal(bytesToUtf8(pong.payload), 'are you there');
            const message = await serverFrame(client);
            Assert.equal(message.opcode, 'Text');
            Assert.equal(bytesToUtf8(message.payload), 'Hello');
        },
    );

    Test.case('throws for a second receive begun while one waits', async function(testContext) {
        const served = await servedOnLoopback(testContext, echo);
        const connection = await opened(testContext, urlOf(served));
        const waiting = connection.receive();
        await Assert.rejects(connection.receive(), { name: 'BugError' });
        connection.terminate();
        Assert.has(await waiting, { outcome: 'Failure', failure: 'Stopped' });
    });
});

Test.group('failures', function() {
    Test.case('answers ClosedEarly for a peer that drops in the middle of a frame', async function(testContext) {
        const server = firstReceive();
        const served = await servedOnLoopback(testContext, server.eachConnection);
        const client = await handWrittenClient(testContext, served.port);
        const frame = handFrame({ final: true, opcode: 'Text', payload: utf8ToBytes('cut short') });
        requireSuccessOutcome(await client.write(frame.subarray(0, 5)));
        client.close();
        Assert.has(await server.received, { outcome: 'Failure', failure: 'ClosedEarly' });
    });

    Test.case(
        'answers ClosedEarly for a peer that closes the connection without a close frame',
        async function(testContext) {
            const server = firstReceive();
            const served = await servedOnLoopback(testContext, server.eachConnection);
            const client = await handWrittenClient(testContext, served.port);
            client.close();
            Assert.has(await server.received, { outcome: 'Failure', failure: 'ClosedEarly' });
        },
    );

    Test.case(
        'answers TooLarge for a message over the limit, and tells the peer with 1009',
        async function(testContext) {
            const server = firstReceive();
            const served = await servedOnLoopback(testContext, server.eachConnection, { maximumMessageBytes: 16 });
            const connection = await opened(testContext, urlOf(served));
            Assert.succeeded(await connection.send('sixteen bytes ok'));
            Assert.has(await server.received, { message: { kind: 'Text', text: 'sixteen bytes ok' } });
            const serverConnection = await server.connection;
            Assert.succeeded(await connection.send('seventeen bytes!!'));
            Assert.has(await serverConnection.receive(), { outcome: 'Failure', failure: 'TooLarge' });
            Assert.has(await connection.receive(), { outcome: 'Success', ended: true, closeCode: 1009 });
        },
    );

    Test.case(
        'answers ProtocolError for an unmasked frame from a client, and tells it with 1002',
        async function(testContext) {
            const server = firstReceive();
            const served = await servedOnLoopback(testContext, server.eachConnection);
            const client = await handWrittenClient(testContext, served.port);
            requireSuccessOutcome(
                await client.write(encodeWebSocketFrame({ final: true, opcode: 'Text', payload: utf8ToBytes('bare') })),
            );
            Assert.has(await server.received, { outcome: 'Failure', failure: 'ProtocolError' });
            const close = await serverFrame(client);
            Assert.equal(close.opcode, 'Close');
            Assert.has(decodeWebSocketClosePayload(close.payload), { code: 1002 });
        },
    );

    // A Samsung Frame TV closes its channel this way once its work is done.
    Test.case(
        'answers ProtocolError for a close carrying 1005, a code no endpoint may send',
        async function(testContext) {
            const server = firstReceive();
            const served = await servedOnLoopback(testContext, server.eachConnection);
            const client = await handWrittenClient(testContext, served.port);
            requireSuccessOutcome(
                await client.write(handFrame({ final: true, opcode: 'Close', payload: new Uint8Array([0x03, 0xed]) })),
            );
            Assert.has(await server.received, { outcome: 'Failure', failure: 'ProtocolError' });
        },
    );

    Test.case(
        'a receive whose time passes mid-frame answers TimedOut, and the next finishes the frame',
        async function(testContext) {
            const results = Promise.withResolvers<readonly WebSocketReceiveResultType[]>();
            const firstAnswered = Promise.withResolvers<void>();
            const served = await servedOnLoopback(testContext, async function(connection) {
                const first = await connection.receive({ timeoutInMilliseconds: 100 });
                firstAnswered.resolve();
                const second = await connection.receive({ timeoutInMilliseconds: 2_000 });
                results.resolve([first, second]);
            });
            const client = await handWrittenClient(testContext, served.port);
            const frame = handFrame({ final: true, opcode: 'Text', payload: utf8ToBytes('patience') });
            requireSuccessOutcome(await client.write(frame.subarray(0, 4)));
            await firstAnswered.promise;
            requireSuccessOutcome(await client.write(frame.subarray(4)));
            const [first, second] = await results.promise;
            Assert.has(first, { outcome: 'Failure', failure: 'TimedOut' });
            Assert.has(second, { outcome: 'Success', message: { kind: 'Text', text: 'patience' } });
        },
    );
});

/*
 * The ws package's name, held in a constant so its import is typed as unknown rather than against ws's own types,
 * which need not be installed: the case runs where ws resolves and skips where it doesn't.
 */
const wsPackageName = 'ws';

// The few parts of the ws package's server the case uses.
interface WsSocketInterface {
    readonly on: (event: 'message', listener: (data: unknown, isBinary: boolean) => void) => void;
    readonly send: (data: unknown, options: { readonly binary: boolean }) => void;
    readonly terminate: () => void;
}
interface WsServerInterface {
    readonly clients: ReadonlySet<WsSocketInterface>;
    readonly on: (event: 'connection', listener: (socket: WsSocketInterface) => void) => void;
    readonly once: (event: 'listening', listener: () => void) => void;
    readonly address: () => { readonly port: number } | string | null;
    readonly close: (callback: () => void) => void;
}
interface WsModuleInterface {
    readonly WebSocketServer: new (options: { readonly host: string; readonly port: number }) => WsServerInterface;
}

// Whether an imported module is ws, by the server class it exports.
function isWsModule(value: unknown): value is WsModuleInterface {
    return isObjectRecord(value) && typeof value.WebSocketServer === 'function';
}

// Whether the ws package resolves from here, as it does beside an ahra checkout and not where nexus stands alone.
function wsIsInstalled(): boolean {
    try {
        import.meta.resolve(wsPackageName);
        return true;
    }
    catch {
        return false;
    }
}

Test.group('interoperability', function() {
    Test.case("talks with Node's own WebSocket client", async function(testContext) {
        const served = await servedOnLoopback(testContext, echo);
        const client = new globalThis.WebSocket(urlOf(served));
        testContext.afterTest(function() {
            client.close();
        });
        const answered = Promise.withResolvers<unknown>();
        const closed = Promise.withResolvers<number>();
        client.addEventListener('open', function() {
            client.send('from node ✓');
        });
        client.addEventListener('message', function(event) {
            answered.resolve(event.data);
            client.close(4001, 'thanks');
        });
        client.addEventListener('error', function() {
            answered.reject(new Error("Node's WebSocket failed"));
        });
        client.addEventListener('close', function(event) {
            closed.resolve(event.code);
        });
        Assert.equal(await answered.promise, 'from node ✓');
        Assert.equal(await closed.promise, 4001);
    });

    Test.case(
        "talks with the ws package's server",
        {
            skip: wsIsInstalled()
                ? undefined
                : 'the ws package is not installed beside nexus; install it to check this client against its server',
        },
        async function(testContext) {
            const imported: unknown = await import(wsPackageName);
            if(!isWsModule(imported)) {
                throw new Error('the ws package has no WebSocketServer');
            }
            const server = new imported.WebSocketServer({ host: '127.0.0.1', port: 0 });
            testContext.afterTest(async function() {
                for(const client of server.clients) {
                    client.terminate();
                }
                await new Promise<void>(function(resolve) {
                    server.close(function() {
                        resolve();
                    });
                });
            });
            server.on('connection', function(socket) {
                socket.on('message', function(data, isBinary) {
                    socket.send(data, { binary: isBinary });
                });
            });
            await new Promise<void>(function(resolve) {
                server.once('listening', resolve);
            });
            const address = server.address();
            if(address === null || typeof address === 'string') {
                throw new Error('the ws server listens on no port');
            }
            const connection = await opened(testContext, `ws://127.0.0.1:${String(address.port)}/`);
            Assert.succeeded(await connection.send('to ws ✓'));
            Assert.has(await connection.receive(), { message: { kind: 'Text', text: 'to ws ✓' } });
            Assert.succeeded(await connection.send(new Uint8Array([1, 2, 3])));
            Assert.has(await connection.receive(), { message: { kind: 'Binary', bytes: new Uint8Array([1, 2, 3]) } });
            await connection.close({ code: 4002 });
            Assert.has(await connection.receive(), { outcome: 'Success', ended: true, closeCode: 4002 });
            // ws's server chooses the first subprotocol offered.
            const chosen = requireSuccessOutcome(
                await WebSocket.connect(`ws://127.0.0.1:${String(address.port)}/`, {
                    timeoutInMilliseconds: 2_000,
                    protocols: ['first', 'second'],
                }),
            );
            testContext.afterTest(function() {
                chosen.connection.terminate();
            });
            Assert.equal(chosen.protocol, 'first');
        },
    );
});
