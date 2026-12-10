// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import {
    Datagram,
    type DatagramAdapterBindAddressInterface,
    type DatagramAdapterInterface,
    runWithDatagram,
} from '@nexus/source/protocols/Datagram';
import {
    macAddressToBytes,
    sendWakeOnLan,
    wakeOnLanMagicPacket,
    WakeOnLanSender,
} from '@nexus/source/protocols/WakeOnLan';
import { ipV4BroadcastAddress } from '@nexus/source/protocols/ip/IpAddress';
import { currentMachine, type MachineAdapterInterface, runWithMachine } from '@nexus/source/system/Machine';
import { Test } from '@nexus/source/testing/Test';

const macBytes = [0xa0, 0xd0, 0x5b, 0xd6, 0x73, 0xe2];

Test.case('macAddressToBytes reads colons, dashes, dots and bare hexadecimal alike', function() {
    for(const written of ['a0:d0:5b:d6:73:e2', 'A0-D0-5B-D6-73-E2', 'a0d0.5bd6.73e2', 'a0d05bd673e2']) {
        Assert.equal([...(macAddressToBytes(written) ?? [])], macBytes, written);
    }
});

Test.case('macAddressToBytes answers null for text that is not six bytes of hexadecimal', function() {
    for(const written of ['', 'a0:d0:5b:d6:73', 'a0:d0:5b:d6:73:e2:01', 'g0:d0:5b:d6:73:e2', 'a0 d0 5b d6 73 e2']) {
        Assert.equal(macAddressToBytes(written), null, written);
    }
});

Test.case('wakeOnLanMagicPacket is six 0xff bytes, then the address sixteen times', function() {
    const packet = wakeOnLanMagicPacket('a0:d0:5b:d6:73:e2');
    Assert.equal(packet.length, 102);
    Assert.equal([...packet.subarray(0, 6)], [0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    for(let repetition = 0; repetition < 16; repetition++) {
        const start = 6 + repetition * 6;
        Assert.equal([...packet.subarray(start, start + 6)], macBytes, `repetition ${repetition}`);
    }
});

Test.case('wakeOnLanMagicPacket refuses text that is not a hardware address', function() {
    Assert.throws(
        function() {
            wakeOnLanMagicPacket('not a mac');
        },
        { message: /isn't a hardware address/ },
    );
});

Test.case('ipV4BroadcastAddress sets every host bit the netmask leaves clear', function() {
    Assert.equal(ipV4BroadcastAddress('10.10.102.1', '255.255.0.0'), '10.10.255.255');
    Assert.equal(ipV4BroadcastAddress('192.168.1.42', '255.255.255.0'), '192.168.1.255');
    Assert.equal(ipV4BroadcastAddress('172.16.5.9', '255.255.240.0'), '172.16.15.255');
    Assert.equal(ipV4BroadcastAddress('10.0.0.7', '255.255.255.255'), '10.0.0.7');
    Assert.throws(
        function() {
            ipV4BroadcastAddress('10.0.0', '255.0.0.0');
        },
        { message: /isn't an IPv4 address and netmask/ },
    );
});

// A real socket on loopback, because what is under test is the packet that crosses the wire
Test.case('WakeOnLanSender sends the magic packet to each address it is given', async function(testContext) {
    const listener = requireSuccessOutcome(await Datagram.bind({ host: '127.0.0.1' })).socket;
    testContext.afterTest(listener.close);
    const sender = await WakeOnLanSender.open('a0:d0:5b:d6:73:e2', {
        addresses: ['127.0.0.1', ''],
        port: listener.port,
    });
    try {
        Assert.equal(await sender.send(), { sentTo: ['127.0.0.1', ''], failures: [] });
        const first = requireSuccessOutcome(await listener.receive({ timeoutInMilliseconds: 2_000 }));
        const second = requireSuccessOutcome(await listener.receive({ timeoutInMilliseconds: 2_000 }));
        const expected = wakeOnLanMagicPacket('a0:d0:5b:d6:73:e2');
        Assert.equal([...first.bytes], [...expected]);
        Assert.equal([...second.bytes], [...expected]);
    }
    finally {
        sender.close();
    }
    Assert.equal(await sender.send(), {
        sentTo: [],
        failures: [
            { address: '127.0.0.1', message: 'Not running' },
            { address: '', message: 'Not running' },
        ],
    });
});

Test.case(
    "a wake sends to each broadcast of the machine in effect's interfaces, by the Datagram in effect",
    async function() {
        const machine: MachineAdapterInterface = {
            ...currentMachine(),
            networkInterfaceAddresses: function() {
                return [
                    {
                        interfaceName: 'lo0',
                        address: '127.0.0.1',
                        netmask: '255.0.0.0',
                        family: 'IpV4',
                        internal: true,
                    },
                    {
                        interfaceName: 'en0',
                        address: '192.168.1.42',
                        netmask: '255.255.255.0',
                        family: 'IpV4',
                        internal: false,
                    },
                    {
                        interfaceName: 'en0',
                        address: 'fe80::1',
                        netmask: 'ffff:ffff:ffff:ffff::',
                        family: 'IpV6',
                        internal: false,
                    },
                    {
                        interfaceName: 'en1',
                        address: '10.10.102.1',
                        netmask: '255.255.0.0',
                        family: 'IpV4',
                        internal: false,
                    },
                ];
            },
        };
        const sent: { readonly host: string; readonly port: number; readonly bytes: number[] }[] = [];
        const bound: (DatagramAdapterBindAddressInterface & { readonly hearsDatagrams: boolean })[] = [];
        let broadcastsEnabled = 0;
        let closed = 0;
        const datagram: DatagramAdapterInterface = {
            bind: async function(address, hearing) {
                bound.push({ ...address, hearsDatagrams: hearing.onDatagram !== undefined });
                return {
                    outcome: 'Success',
                    socket: {
                        address: { host: '0.0.0.0', port: 50_000 },
                        send: async function(bytes, to) {
                            sent.push({ host: to.host, port: to.port, bytes: [...bytes] });
                            return { outcome: 'Success' };
                        },
                        enableBroadcast: function() {
                            broadcastsEnabled++;
                            return { outcome: 'Success' };
                        },
                        close: async function() {
                            closed++;
                        },
                    },
                };
            },
        };
        const result = await runWithMachine(machine, function() {
            return runWithDatagram(datagram, function() {
                return sendWakeOnLan('a0:d0:5b:d6:73:e2');
            });
        });
        Assert.equal(result, { sentTo: ['255.255.255.255', '192.168.1.255', '10.10.255.255'], failures: [] });
        Assert.equal(bound, [{ family: 'IpV4', host: undefined, port: 0, hearsDatagrams: false }]);
        Assert.equal(broadcastsEnabled, 1);
        const packet = [...wakeOnLanMagicPacket('a0:d0:5b:d6:73:e2')];
        Assert.equal(sent, [
            { host: '255.255.255.255', port: 9, bytes: packet },
            { host: '192.168.1.255', port: 9, bytes: packet },
            { host: '10.10.255.255', port: 9, bytes: packet },
        ]);
        Assert.equal(closed, 1);
    },
);

Test.case('WakeOnLanSender reports an address it could not send to instead of rejecting', async function() {
    // Port 0 can't be sent to, which Node refuses before any packet leaves, so nothing reaches the network
    const sender = await WakeOnLanSender.open('a0:d0:5b:d6:73:e2', { addresses: ['127.0.0.1'], port: 0 });
    try {
        const result = await sender.send();
        Assert.equal(result.sentTo, []);
        Assert.count(result.failures, 1);
        Assert.equal(result.failures[0]?.address, '127.0.0.1');
    }
    finally {
        sender.close();
    }
});
