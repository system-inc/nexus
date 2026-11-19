// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import * as NodeDgram from 'node:dgram';
import { test } from 'node:test';

// Dependencies - Nexus
import { ipV4BroadcastAddress } from '@nexus/source/protocols/ip/IpAddress';
import {
    WakeOnLanSender,
    macAddressToBytes,
    wakeOnLanMagicPacket,
} from '@nexus/source/protocols/wake-on-lan/WakeOnLan';

const macBytes = [0xa0, 0xd0, 0x5b, 0xd6, 0x73, 0xe2];

void test('macAddressToBytes reads colons, dashes, dots and bare hexadecimal alike', function() {
    for(const written of ['a0:d0:5b:d6:73:e2', 'A0-D0-5B-D6-73-E2', 'a0d0.5bd6.73e2', 'a0d05bd673e2']) {
        NodeAssert.deepEqual([...(macAddressToBytes(written) ?? [])], macBytes, written);
    }
});

void test('macAddressToBytes answers null for text that is not six bytes of hexadecimal', function() {
    for(const written of ['', 'a0:d0:5b:d6:73', 'a0:d0:5b:d6:73:e2:01', 'g0:d0:5b:d6:73:e2', 'a0 d0 5b d6 73 e2']) {
        NodeAssert.equal(macAddressToBytes(written), null, written);
    }
});

void test('wakeOnLanMagicPacket is six 0xff bytes, then the address sixteen times', function() {
    const packet = wakeOnLanMagicPacket('a0:d0:5b:d6:73:e2');
    NodeAssert.equal(packet.length, 102);
    NodeAssert.deepEqual([...packet.subarray(0, 6)], [0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    for(let repetition = 0; repetition < 16; repetition++) {
        const start = 6 + repetition * 6;
        NodeAssert.deepEqual([...packet.subarray(start, start + 6)], macBytes, `repetition ${repetition}`);
    }
});

void test('wakeOnLanMagicPacket refuses text that is not a hardware address', function() {
    NodeAssert.throws(function() {
        wakeOnLanMagicPacket('not a mac');
    }, /isn't a hardware address/);
});

void test('ipV4BroadcastAddress sets every host bit the netmask leaves clear', function() {
    NodeAssert.equal(ipV4BroadcastAddress('10.10.102.1', '255.255.0.0'), '10.10.255.255');
    NodeAssert.equal(ipV4BroadcastAddress('192.168.1.42', '255.255.255.0'), '192.168.1.255');
    NodeAssert.equal(ipV4BroadcastAddress('172.16.5.9', '255.255.240.0'), '172.16.15.255');
    NodeAssert.equal(ipV4BroadcastAddress('10.0.0.7', '255.255.255.255'), '10.0.0.7');
    NodeAssert.throws(function() {
        ipV4BroadcastAddress('10.0.0', '255.0.0.0');
    }, /isn't an IPv4 address and netmask/);
});

// A real socket on loopback, because what is under test is the packet that crosses the wire
void test('WakeOnLanSender sends the magic packet to each address it is given', async function() {
    const listener = NodeDgram.createSocket('udp4');
    await new Promise<void>(function(resolve) {
        listener.bind(0, '127.0.0.1', resolve);
    });
    const received = new Promise<Buffer>(function(resolve) {
        listener.once('message', resolve);
    });

    const sender = await WakeOnLanSender.open('a0:d0:5b:d6:73:e2', {
        addresses: ['127.0.0.1'],
        port: listener.address().port,
    });
    try {
        const result = await sender.send();
        NodeAssert.deepEqual(result, { sentTo: ['127.0.0.1'], failures: [] });
        NodeAssert.deepEqual([...(await received)], [...wakeOnLanMagicPacket('a0:d0:5b:d6:73:e2')]);
    }
    finally {
        sender.close();
        listener.close();
    }
});

void test('WakeOnLanSender reports an address it could not send to instead of rejecting', async function() {
    // Port 0 can't be sent to, which Node refuses before any packet leaves, so nothing reaches the network
    const sender = await WakeOnLanSender.open('a0:d0:5b:d6:73:e2', { addresses: ['127.0.0.1'], port: 0 });
    try {
        const result = await sender.send();
        NodeAssert.deepEqual(result.sentTo, []);
        NodeAssert.equal(result.failures.length, 1);
        NodeAssert.equal(result.failures[0]?.address, '127.0.0.1');
    }
    finally {
        sender.close();
    }
});
