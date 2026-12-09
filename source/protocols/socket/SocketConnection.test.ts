// Holds a connection's reads, writes and ends to what each answers, against a server on loopback, or at a Unix socket
// in the case's own temporary directory, each case starts itself, which writes its side of the conversation in the
// pieces the case gives, with pauses between, as a network cuts them.

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Path } from '@nexus/source/file-system/Path';
import { Socket } from '@nexus/source/protocols/socket/Socket';
import type { SocketConnectionInterface } from '@nexus/source/protocols/socket/SocketConnection';
import { Test, type TestContext } from '@nexus/source/testing/Test';
import { isObjectRecord } from '@nexus/source/validation/Guard';

// A server on loopback that answers each connection with serverSide, and the case's own connection to it, both closed
// when the case ends.
async function connectedTo(
    testContext: TestContext,
    serverSide: (connection: SocketConnectionInterface) => Promise<void>,
): Promise<SocketConnectionInterface> {
    const served = requireSuccessOutcome(await Socket.serveOnLoopback(serverSide));
    testContext.afterTest(served.server.close);
    const connected = requireSuccessOutcome(
        await Socket.connect({ host: '127.0.0.1', port: served.server.port }, { timeoutInMilliseconds: 2_000 }),
    );
    testContext.afterTest(function() {
        connected.connection.close();
    });
    return connected.connection;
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

// A server side that writes each piece in turn, 20 ms apart so none arrives with the one before, then closes.
function writesInPieces(
    pieces: readonly (string | Uint8Array)[],
): (connection: SocketConnectionInterface) => Promise<void> {
    return async function(connection) {
        for(const piece of pieces) {
            // A case that has read what it needs closes its end, after which the rest is no one's to hear.
            const written = await connection.write(piece);
            if(written.outcome === 'Failure') {
                return;
            }
            await delay(20);
        }
        connection.close();
    };
}

// Four bytes saying length, in the byte order named.
function lengthBytes(length: number, littleEndian: boolean): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(4);
    new DataView(bytes.buffer).setUint32(0, length, littleEndian);
    return bytes;
}

// The shape readJsonLine is asked for.
function isNamed(value: unknown): value is { name: string } {
    return isObjectRecord(value) && typeof value.name === 'string';
}

Test.group('read', function() {
    Test.case('answers each piece as it arrives, then the end once the peer closes', async function(testContext) {
        const connection = await connectedTo(testContext, writesInPieces(['one', 'two']));
        const first = await connection.read();
        Assert.succeeded(first);
        Assert.false(first.ended);
        Assert.equal(bytesToUtf8(first.bytes), 'one');
        const second = await connection.read();
        Assert.succeeded(second);
        Assert.false(second.ended);
        Assert.equal(bytesToUtf8(second.bytes), 'two');
        Assert.has(await connection.read(), { outcome: 'Success', ended: true });
        Assert.has(await connection.read(), { outcome: 'Success', ended: true });
    });

    Test.case('throws when a read begins while another waits', async function(testContext) {
        const connection = await connectedTo(testContext, silent);
        const waiting = connection.read();
        await Assert.rejects(connection.read(), { name: 'BugError', message: /began while another waited/u });
        connection.close();
        Assert.has(await waiting, { outcome: 'Failure', failure: 'Stopped' });
    });

    Test.case(
        'answers Stopped to a read waiting when the connection is closed, and to every read after',
        async function(testContext) {
            const connection = await connectedTo(testContext, silent);
            const waiting = connection.read();
            connection.close();
            const result = await waiting;
            Assert.failed(result, { message: /^the connection to 127\.0\.0\.1:\d+ was closed$/u });
            Assert.equal(result.failure, 'Stopped');
            Assert.has(await connection.readLine(), { outcome: 'Failure', failure: 'Stopped' });
            Assert.has(await connection.write('late'), { outcome: 'Failure', failure: 'Stopped' });
        },
    );

    Test.case(
        "answers TimedOut when a read's own time passes, keeping what came for the next read",
        async function(testContext) {
            const connection = await connectedTo(testContext, async function(serverSide) {
                Assert.succeeded(await serverSide.write('ab'));
                await delay(200);
                Assert.succeeded(await serverSide.write('cdef'));
                serverSide.close();
            });
            const early = await connection.readBytes(6, { timeoutInMilliseconds: 50 });
            Assert.failed(early, {
                message: /^127\.0\.0\.1:\d+ didn't send what the read waited for in 50 ms$/u,
            });
            Assert.equal(early.failure, 'TimedOut');
            const whole = await connection.readBytes(6, { timeoutInMilliseconds: 2_000 });
            Assert.succeeded(whole);
            Assert.false(whole.ended);
            Assert.equal(bytesToUtf8(whole.bytes), 'abcdef');
        },
    );

    Test.case("times a read's own timeout on the clock in effect", { manualClock: true }, async function(testContext) {
        const connection = await connectedTo(testContext, silent);
        let read: Awaited<ReturnType<SocketConnectionInterface['read']>> | undefined;
        const reading = connection.read({ timeoutInMilliseconds: 60_000 }).then(function(answered) {
            read = answered;
        });
        await testContext.clock.advanceAsynchronously(59_999);
        Assert.equal(read, undefined, 'a minute has not passed on the manual clock');
        await testContext.clock.advanceAsynchronously(1);
        await reading;
        Assert.has(read, { outcome: 'Failure', failure: 'TimedOut' });
        Assert.equal(testContext.clock.pendingCount(), 0, 'the read lets its timer go');
    });

    Test.case("answers at once what is held, whatever the read's own time", async function(testContext) {
        const connection = await connectedTo(testContext, writesInPieces(['first\nsecond\n']));
        Assert.has(await connection.readLine({ timeoutInMilliseconds: 2_000 }), { line: 'first' });
        Assert.has(await connection.readLine({ timeoutInMilliseconds: 0 }), { line: 'second' });
    });

    Test.case('throws a RangeError for a read timeout no read can wait', async function(testContext) {
        const connection = await connectedTo(testContext, silent);
        await Assert.rejects(connection.read({ timeoutInMilliseconds: -1 }), { name: 'RangeError' });
        await Assert.rejects(connection.read({ timeoutInMilliseconds: Number.NaN }), { name: 'RangeError' });
    });

    Test.case("answers Stopped when the caller's stop is aborted while a read waits", async function(testContext) {
        const served = requireSuccessOutcome(await Socket.serveOnLoopback(silent));
        testContext.afterTest(served.server.close);
        const stop = new AbortController();
        const connection = requireSuccessOutcome(
            await Socket.connect({ host: '127.0.0.1', port: served.server.port }, { stop: stop.signal }),
        ).connection;
        const waiting = connection.read();
        stop.abort(new Error('the caller gave up'));
        Assert.has(await waiting, { outcome: 'Failure', failure: 'Stopped' });
    });
});

Test.group('localAddress and remoteAddress', function() {
    Test.case('answer each end of a connection, the one seen from the other side', async function(testContext) {
        const serverSides = Promise.withResolvers<SocketConnectionInterface>();
        const served = requireSuccessOutcome(
            await Socket.serveOnLoopback(async function(serverSide) {
                serverSides.resolve(serverSide);
                await silent(serverSide);
            }),
        );
        testContext.afterTest(served.server.close);
        const connection = requireSuccessOutcome(
            await Socket.connect({ host: '127.0.0.1', port: served.server.port }, { timeoutInMilliseconds: 2_000 }),
        ).connection;
        testContext.afterTest(function() {
            connection.close();
        });
        const serverSide = await serverSides.promise;
        Assert.equal(connection.remoteAddress, { host: '127.0.0.1', port: served.server.port });
        Assert.equal(serverSide.localAddress, { host: '127.0.0.1', port: served.server.port });
        const clientEnd = Assert.exists(connection.localAddress);
        Assert.equal(clientEnd.host, '127.0.0.1');
        Assert.equal(serverSide.remoteAddress, clientEnd);
        // Kept once the connection has closed, as the system no longer says them.
        connection.close();
        Assert.equal(connection.remoteAddress, { host: '127.0.0.1', port: served.server.port });
    });

    Test.case(
        'answer an IPv4 address the system writes as IPv6 as the IPv4 address it stands for',
        async function(testContext) {
            const serverSides = Promise.withResolvers<SocketConnectionInterface>();
            // A server on IPv6 at loopback's IPv4-mapped address, whose system writes each end in IPv6.
            const served = requireSuccessOutcome(
                await Socket.serveOnPort({ host: '::ffff:127.0.0.1', port: 0 }, async function(serverSide) {
                    serverSides.resolve(serverSide);
                    await silent(serverSide);
                }),
            );
            testContext.afterTest(served.server.close);
            const connection = requireSuccessOutcome(
                await Socket.connect({ host: '127.0.0.1', port: served.server.port }, { timeoutInMilliseconds: 2_000 }),
            ).connection;
            testContext.afterTest(function() {
                connection.close();
            });
            const serverSide = await serverSides.promise;
            Assert.equal(serverSide.localAddress, { host: '127.0.0.1', port: served.server.port });
            Assert.equal(serverSide.remoteAddress?.host, '127.0.0.1');
        },
    );

    Test.case('answer undefined over a Unix socket, whose ends have no address', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'ends.socket');
        const served = requireSuccessOutcome(await Socket.serveAtPath(path, silent));
        testContext.afterTest(served.server.close);
        const connection = requireSuccessOutcome(await Socket.connect({ path })).connection;
        testContext.afterTest(function() {
            connection.close();
        });
        Assert.equal(connection.localAddress, undefined);
        Assert.equal(connection.remoteAddress, undefined);
    });
});

Test.group('readBytes', function() {
    Test.case('answers exactly the count asked for, joining pieces and leaving the rest', async function(testContext) {
        const connection = await connectedTo(testContext, writesInPieces(['ab', 'cdef', 'g']));
        const first = await connection.readBytes(5);
        Assert.succeeded(first);
        Assert.false(first.ended);
        Assert.equal(bytesToUtf8(first.bytes), 'abcde');
        const second = await connection.readBytes(2);
        Assert.succeeded(second);
        Assert.false(second.ended);
        Assert.equal(bytesToUtf8(second.bytes), 'fg');
        Assert.has(await connection.readBytes(1), { outcome: 'Success', ended: true });
    });

    Test.case('answers Interrupted when the peer closes partway through', async function(testContext) {
        const connection = await connectedTo(testContext, writesInPieces(['abc']));
        const result = await connection.readBytes(10);
        Assert.failed(result, {
            message: /^the connection to 127\.0\.0\.1:\d+ ended in the middle of a frame, 3 bytes into it$/u,
        });
        Assert.equal(result.failure, 'Interrupted');
        Assert.equal(result.code, undefined);
    });

    Test.case('reads a frame larger than the connection holds unread before pausing', async function(testContext) {
        const large = new Uint8Array(3_000_000).map(function(_, index) {
            return index % 251;
        });
        const connection = await connectedTo(testContext, writesInPieces([large]));
        // Waits first, so the bytes pile up past the bound with no read asking.
        await delay(100);
        const result = await connection.readBytes(large.length);
        Assert.succeeded(result);
        Assert.false(result.ended);
        Assert.equal(result.bytes, large);
    });

    Test.case('throws a RangeError for a count that is no whole number', async function(testContext) {
        const connection = await connectedTo(testContext, silent);
        await Assert.rejects(connection.readBytes(-1), { name: 'RangeError' });
        await Assert.rejects(connection.readBytes(1.5), { name: 'RangeError' });
    });
});

Test.group('readLengthPrefixed', function() {
    Test.table(
        'reads each frame by the length before it, in either byte order',
        [
            { name: 'little endian', byteOrder: 'LittleEndian', littleEndian: true },
            { name: 'big endian', byteOrder: 'BigEndian', littleEndian: false },
        ] as const,
        async function(testContext, row) {
            const connection = await connectedTo(
                testContext,
                writesInPieces([
                    // Two whole frames in one piece, then a third cut across two pieces.
                    new Uint8Array([
                        ...lengthBytes(3, row.littleEndian),
                        ...utf8ToBytes('one'),
                        ...lengthBytes(0, row.littleEndian),
                        ...lengthBytes(5, row.littleEndian),
                        ...utf8ToBytes('th'),
                    ]),
                    'ree',
                ]),
            );
            const frames: string[] = [];
            while(true) {
                const frame = await connection.readLengthPrefixed({ byteOrder: row.byteOrder });
                Assert.succeeded(frame);
                if(frame.ended) {
                    break;
                }
                frames.push(bytesToUtf8(frame.bytes));
            }
            Assert.equal(frames, ['one', '', 'three']);
        },
    );

    Test.case(
        'answers TooLarge for a frame past maximumBytes, and the same to every read after',
        async function(testContext) {
            const connection = await connectedTo(
                testContext,
                writesInPieces([new Uint8Array([...lengthBytes(1_000, true), 1, 2, 3])]),
            );
            const result = await connection.readLengthPrefixed({ byteOrder: 'LittleEndian', maximumBytes: 100 });
            Assert.failed(result, { message: /sent a frame of 1000 bytes, more than the 100 allowed$/u });
            Assert.equal(result.failure, 'TooLarge');
            Assert.same(await connection.readBytes(1), result);
        },
    );

    Test.case('writes a frame its peer reads back whole', async function(testContext) {
        const connection = await connectedTo(testContext, async function(serverSide) {
            const frame = await serverSide.readLengthPrefixed({ byteOrder: 'BigEndian' });
            if(frame.outcome === 'Success' && !frame.ended) {
                Assert.succeeded(await serverSide.writeLengthPrefixed(frame.bytes, { byteOrder: 'BigEndian' }));
            }
        });
        requireSuccessOutcome(await connection.writeLengthPrefixed(utf8ToBytes('echo ✓'), { byteOrder: 'BigEndian' }));
        const echoed = await connection.readLengthPrefixed({ byteOrder: 'BigEndian' });
        Assert.succeeded(echoed);
        Assert.false(echoed.ended);
        Assert.equal(bytesToUtf8(echoed.bytes), 'echo ✓');
    });
});

Test.group('readLine', function() {
    Test.case(
        'reads each line without its line feed, a character cut across pieces whole, and a last line without one',
        async function(testContext) {
            const check = utf8ToBytes('✓');
            const connection = await connectedTo(
                testContext,
                writesInPieces([
                    'first\r\nsec',
                    new Uint8Array([...utf8ToBytes('ond '), ...check.subarray(0, 1)]),
                    new Uint8Array([...check.subarray(1), 0x0a]),
                    '\nlast',
                ]),
            );
            const lines: string[] = [];
            while(true) {
                const line = await connection.readLine();
                Assert.succeeded(line);
                if(line.ended) {
                    break;
                }
                lines.push(line.line);
            }
            Assert.equal(lines, ['first', 'second ✓', '', 'last']);
        },
    );

    Test.case(
        'answers TooLarge for a line past maximumBytes, before its line feed arrives',
        async function(testContext) {
            const connection = await connectedTo(testContext, writesInPieces(['0123456789', 'more']));
            const result = await connection.readLine({ maximumBytes: 8 });
            Assert.failed(result, { message: /sent a line longer than the 8 bytes allowed$/u });
            Assert.equal(result.failure, 'TooLarge');
        },
    );

    Test.case('takes a line exactly maximumBytes long', async function(testContext) {
        const connection = await connectedTo(testContext, writesInPieces(['01234567\n']));
        Assert.has(await connection.readLine({ maximumBytes: 8 }), { outcome: 'Success', line: '01234567' });
    });
});

Test.group('readJsonLine', function() {
    Test.case(
        'reads each line as the shape asked for, and answers Invalid with the line for one that is not',
        async function(testContext) {
            const connection = await connectedTo(
                testContext,
                writesInPieces(['{"name":"first"}\n<html>\n{"other":1}\n{"name":"last"}\n']),
            );
            Assert.has(await connection.readJsonLine(isNamed), { outcome: 'Success', value: { name: 'first' } });
            const notJson = await connection.readJsonLine(isNamed);
            Assert.failed(notJson, { message: /sent a line that is not JSON$/u });
            Assert.equal(notJson.failure, 'Invalid');
            Assert.equal(notJson.text, '<html>');
            const notShape = await connection.readJsonLine(isNamed);
            Assert.failed(notShape, { message: /sent a line that is not the shape asked for$/u });
            Assert.equal(notShape.text, '{"other":1}');
            Assert.has(await connection.readJsonLine(isNamed), { outcome: 'Success', value: { name: 'last' } });
            Assert.has(await connection.readJsonLine(isNamed), { outcome: 'Success', ended: true });
        },
    );

    Test.case('writes a value its peer reads back as the same line', async function(testContext) {
        const connection = await connectedTo(testContext, async function(serverSide) {
            const line = await serverSide.readLine();
            if(line.outcome === 'Success' && !line.ended) {
                Assert.succeeded(await serverSide.write(`${line.line}\n`));
            }
        });
        requireSuccessOutcome(await connection.writeJsonLine({ name: 'asked' }));
        Assert.has(await connection.readJsonLine(isNamed), { outcome: 'Success', value: { name: 'asked' } });
    });

    Test.case('throws a TypeError for a value JSON cannot hold', async function(testContext) {
        const connection = await connectedTo(testContext, silent);
        Assert.throws(
            function() {
                return connection.writeJsonLine(undefined);
            },
            { name: 'TypeError' },
        );
    });
});

Test.group('endWriting', function() {
    Test.case(
        'tells the peer the request is whole, and keeps reading open for its answer',
        async function(testContext) {
            const connection = await connectedTo(testContext, async function(serverSide) {
                let count = 0;
                while(true) {
                    const piece = await serverSide.read();
                    if(piece.outcome === 'Failure' || piece.ended) {
                        break;
                    }
                    count += piece.bytes.length;
                }
                Assert.succeeded(await serverSide.write(`${String(count)} bytes\n`));
                serverSide.close();
            });
            requireSuccessOutcome(await connection.write('twelve bytes'));
            requireSuccessOutcome(await connection.endWriting());
            Assert.has(await connection.readLine(), { outcome: 'Success', line: '12 bytes' });
        },
    );
});
