// Holds Datagram's binding, sending and receiving to what each answers, between sockets each case binds on loopback
// and closes after.

// Dependencies - Nexus
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import {
    currentDatagram,
    Datagram,
    type DatagramAdapterInterface,
    type DatagramBindOptionsInterface,
    type DatagramSocketInterface,
    runWithDatagram,
} from '@nexus/source/protocols/Datagram';
import { socketFailure } from '@nexus/source/protocols/SocketFailure';
import { DatagramNativeAdapter } from '@nexus/source/protocols/socket/DatagramNativeAdapter';
import { Test, type TestContext } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';

// A socket bound on loopback at a free port, closed when the case ends.
async function boundOnLoopback(testContext: TestContext): Promise<DatagramSocketInterface> {
    const bound = requireSuccessOutcome(await Datagram.bind({ host: '127.0.0.1' }));
    testContext.afterTest(bound.socket.close);
    return bound.socket;
}

Test.group('send and receive', function() {
    Test.case('receives what another socket sends, with where it came from', async function(testContext) {
        const receiver = await boundOnLoopback(testContext);
        const sender = requireSuccessOutcome(await Datagram.bind({ host: '127.0.0.1', sendOnly: true })).socket;
        testContext.afterTest(sender.close);
        await Assert.rejects(sender.receive(), { name: 'BugError', message: /send-only/ });
        Assert.succeeded(await sender.send(utf8ToBytes('hello'), { host: '127.0.0.1', port: receiver.port }));
        const received = await receiver.receive({ timeoutInMilliseconds: 2_000 });
        Assert.succeeded(received);
        Assert.equal(bytesToUtf8(received.bytes), 'hello');
        Assert.equal(received.from, { host: '127.0.0.1', port: sender.port });
    });

    Test.case('holds what arrives while no receive waits, in the order it came', async function(testContext) {
        const receiver = await boundOnLoopback(testContext);
        const sender = await boundOnLoopback(testContext);
        // cohere-disable-next-line nexus/performance-no-independent-await-in-loop -- the order sent is the order held
        for(const word of ['one', 'two', 'three']) {
            requireSuccessOutcome(await sender.send(utf8ToBytes(word), { host: '127.0.0.1', port: receiver.port }));
        }
        const words: string[] = [];
        for(let index = 0; index < 3; index++) {
            const received = requireSuccessOutcome(await receiver.receive({ timeoutInMilliseconds: 2_000 }));
            words.push(bytesToUtf8(received.bytes));
        }
        Assert.equal(words, ['one', 'two', 'three']);
    });

    Test.case('answers TimedOut when nothing arrives in time', async function(testContext) {
        const receiver = await boundOnLoopback(testContext);
        const received = await receiver.receive({ timeoutInMilliseconds: 50 });
        Assert.failed(received, { message: `nothing arrived at 127.0.0.1:${String(receiver.port)} in 50 ms` });
        Assert.equal(received.failure, 'TimedOut');
    });

    Test.case('times a receive on the clock in effect', { manualClock: true }, async function(testContext) {
        const receiver = await boundOnLoopback(testContext);
        let received: Awaited<ReturnType<DatagramSocketInterface['receive']>> | undefined;
        const receiving = receiver.receive({ timeoutInMilliseconds: 60_000 }).then(function(answered) {
            received = answered;
        });
        await testContext.clock.advanceAsynchronously(59_999);
        Assert.equal(received, undefined, 'a minute has not passed on the manual clock');
        await testContext.clock.advanceAsynchronously(1);
        await receiving;
        Assert.has(received, { outcome: 'Failure', failure: 'TimedOut' });
    });

    Test.case(
        'times a receive out on time though the clock is set back an hour during the wait',
        { manualClock: true },
        async function(testContext) {
            const receiver = await boundOnLoopback(testContext);
            let received: Awaited<ReturnType<DatagramSocketInterface['receive']>> | undefined;
            const receiving = receiver.receive({ timeoutInMilliseconds: 60_000 }).then(function(answered) {
                received = answered;
            });
            await testContext.clock.advanceAsynchronously(30_000);
            testContext.clock.jumpWallTime(-3_600_000);
            await testContext.clock.advanceAsynchronously(29_999);
            Assert.equal(received, undefined, 'a minute has not passed');
            await testContext.clock.advanceAsynchronously(1);
            await receiving;
            Assert.has(received, { outcome: 'Failure', failure: 'TimedOut' });
        },
    );

    Test.case(
        "answers Stopped when the caller's stop is aborted, and the socket stays open",
        async function(testContext) {
            const receiver = await boundOnLoopback(testContext);
            const sender = await boundOnLoopback(testContext);
            const stop = new AbortController();
            Clock.schedule(function() {
                stop.abort();
            }, 20);
            Assert.has(await receiver.receive({ stop: stop.signal }), { outcome: 'Failure', failure: 'Stopped' });
            requireSuccessOutcome(await sender.send(utf8ToBytes('after'), { host: '127.0.0.1', port: receiver.port }));
            Assert.has(await receiver.receive({ timeoutInMilliseconds: 2_000 }), { outcome: 'Success' });
        },
    );

    Test.case('answers Stopped to a receive waiting when the socket closes, and to every call after', async function() {
        const receiver = requireSuccessOutcome(await Datagram.bind({ host: '127.0.0.1' })).socket;
        const waiting = receiver.receive();
        await receiver.close();
        Assert.has(await waiting, { outcome: 'Failure', failure: 'Stopped' });
        Assert.has(await receiver.send(utf8ToBytes('late'), { host: '127.0.0.1', port: 9 }), {
            outcome: 'Failure',
            failure: 'Stopped',
        });
        // Closing again answers the same.
        await receiver.close();
    });

    Test.case('throws for a receive begun while another waits', async function(testContext) {
        const receiver = await boundOnLoopback(testContext);
        const first = receiver.receive({ timeoutInMilliseconds: 50 });
        await Assert.rejects(receiver.receive({ timeoutInMilliseconds: 50 }), { name: 'BugError' });
        Assert.has(await first, { failure: 'TimedOut' });
    });
});

Test.group('bind', function() {
    Test.case('answers InUse for a port a socket already holds', async function(testContext) {
        const first = await boundOnLoopback(testContext);
        const second = await Datagram.bind({ host: '127.0.0.1', port: first.port });
        Assert.failed(second, {
            message: `cannot bind 127.0.0.1:${String(first.port)}: address in use (EADDRINUSE)`,
        });
        Assert.equal(second.failure, 'InUse');
    });

    Test.case('throws for a port or a host no socket can have', async function() {
        await Assert.rejects(Datagram.bind({ port: 70_000 }), { name: 'RangeError' });
        await Assert.rejects(Datagram.bind({ host: '' }), { name: 'TypeError' });
    });
});

Test.group('the Datagram in effect', function() {
    Test.case('is the one runWithDatagram handed the work, which Datagram asks', async function() {
        const asked: DatagramBindOptionsInterface[] = [];
        const refusing: DatagramAdapterInterface = {
            bind: async function(options = {}) {
                asked.push(options);
                return socketFailure('NotPermitted', 'the test binds no socket');
            },
        };
        Assert.same(currentDatagram(), DatagramNativeAdapter);
        const bound = await runWithDatagram(refusing, function() {
            return Datagram.bind({ broadcast: true, sendOnly: true });
        });
        Assert.has(bound, { outcome: 'Failure', failure: 'NotPermitted' });
        Assert.equal(asked, [{ broadcast: true, sendOnly: true }]);
        Assert.same(currentDatagram(), DatagramNativeAdapter);
    });
});
