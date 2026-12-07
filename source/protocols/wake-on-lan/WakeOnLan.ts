// Wake-on-LAN
// Wakes a sleeping machine across the local network: a magic packet carrying its hardware address, sent by
// broadcast so it reaches a machine that answers to no address of its own while it sleeps

// Dependencies - Node
import * as NodeDgram from 'node:dgram';
import * as NodeOperatingSystem from 'node:os';

// Dependencies - Nexus
import { hexToBytes } from '@nexus/source/encoding/ByteEncoding';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { errorFromUnknown } from '@nexus/source/errors/ThrownValue';
import { ipV4BroadcastAddress } from '@nexus/source/protocols/ip/IpAddress';

/*
 * The discard port, where magic packets go by convention. A network card in standby reads every frame for its
 * own address and ignores the port, so any port reaches it, and 9 is the one routers and firewalls expect.
 */
export const WakeOnLanPort = 9;

const limitedBroadcastAddress = '255.255.255.255';

export interface WakeOnLanSendResultInterface {
    // The addresses the packet left for
    sentTo: string[];
    // The addresses it couldn't leave for, each with why (an interface that carries no broadcast, say)
    failures: { address: string; message: string }[];
}

/*
 * The six bytes of a hardware address written as hexadecimal pairs, separated by colons, dashes or dots or by
 * nothing (a0:d0:5b:d6:73:e2, A0-D0-5B-D6-73-E2, a0d0.5bd6.73e2), or null when the text isn't one.
 */
export function macAddressToBytes(macAddress: string): Uint8Array<ArrayBuffer> | null {
    const hexadecimal = macAddress.replace(/[:.-]/g, '');
    if(!/^[0-9a-fA-F]{12}$/.test(hexadecimal)) {
        return null;
    }
    return hexToBytes(hexadecimal);
}

// The magic packet: six 0xff bytes, then the hardware address sixteen times over, 102 bytes in all
export function wakeOnLanMagicPacket(macAddress: string): Uint8Array<ArrayBuffer> {
    const macBytes = macAddressToBytes(macAddress);
    if(macBytes === null) {
        throw new Error(`"${macAddress}" isn't a hardware address.`);
    }
    const packet = new Uint8Array(6 + 16 * macBytes.length).fill(0xff);
    for(let repetition = 0; repetition < 16; repetition++) {
        packet.set(macBytes, 6 + repetition * macBytes.length);
    }
    return packet;
}

/*
 * Everywhere a broadcast from this machine can land: the limited broadcast, which stays on the network the
 * default route leaves by, and the broadcast address of every IPv4 network an interface is on, so the sleeping
 * machine hears it whichever of them it sits on.
 */
export function localIpV4BroadcastAddresses(): string[] {
    const addresses = new Set([limitedBroadcastAddress]);
    for(const interfaceAddresses of Object.values(NodeOperatingSystem.networkInterfaces())) {
        for(const interfaceAddress of interfaceAddresses ?? []) {
            if(interfaceAddress.family === 'IPv4' && !interfaceAddress.internal) {
                addresses.add(ipV4BroadcastAddress(interfaceAddress.address, interfaceAddress.netmask));
            }
        }
    }
    return [...addresses];
}

/*
 * A socket held open to send one machine's magic packet again and again. One packet can wake a machine in deep
 * standby for only a few seconds before it falls back asleep, so a caller waiting for it to come all the way up
 * keeps sending, once a second say, until it answers. Close it when done.
 */
export class WakeOnLanSender {
    private readonly socket: NodeDgram.Socket;
    private readonly magicPacket: Uint8Array<ArrayBuffer>;
    private readonly addresses: string[];
    private readonly port: number;

    private constructor(
        socket: NodeDgram.Socket,
        magicPacket: Uint8Array<ArrayBuffer>,
        addresses: string[],
        port: number,
    ) {
        this.socket = socket;
        this.magicPacket = magicPacket;
        this.addresses = addresses;
        this.port = port;
    }

    /*
     * Opens a broadcast socket for the machine at this hardware address, which is checked before any socket opens.
     * The addresses default to every local broadcast and the port to the discard port; a caller names its own to
     * reach one network only, or a test its own loopback listener.
     */
    static async open(macAddress: string, options?: { addresses?: string[]; port?: number }): Promise<WakeOnLanSender> {
        const magicPacket = wakeOnLanMagicPacket(macAddress);
        const socket = NodeDgram.createSocket('udp4');
        await new Promise<void>(function(resolve, reject) {
            socket.once('error', reject);
            socket.bind(0, function() {
                socket.off('error', reject);
                resolve();
            });
        });
        socket.setBroadcast(true);
        return new WakeOnLanSender(
            socket,
            magicPacket,
            options?.addresses ?? localIpV4BroadcastAddresses(),
            options?.port ?? WakeOnLanPort,
        );
    }

    /*
     * Sends the packet to every address at once and settles when each send has. It never rejects for a failure: a
     * broadcast one interface can't carry (a VPN tunnel, say) fails on its own while the rest go out, so the result
     * says which left and which didn't, and the caller decides whether that is enough. A bug goes on up.
     */
    async send(): Promise<WakeOnLanSendResultInterface> {
        const outcomes = await Promise.all(
            this.addresses.map(
                (address) =>
                    new Promise<{ address: string; error: Error | null }>((resolve) => {
                        // Node refuses a bad port, or a socket already closed, by throwing here rather than through
                        // the callback, each with its code
                        try {
                            this.socket.send(this.magicPacket, this.port, address, function(error) {
                                resolve({ address, error: error === null ? null : errorFromUnknown(error) });
                            });
                        }
                        catch(error) {
                            if(
                                isErrorNumberException(error) &&
                                (error.code === 'ERR_SOCKET_BAD_PORT' || error.code === 'ERR_SOCKET_DGRAM_NOT_RUNNING')
                            ) {
                                resolve({ address, error });
                                return;
                            }
                            throw error;
                        }
                    }),
            ),
        );
        return {
            sentTo: outcomes
                .filter(function(outcome) {
                    return outcome.error === null;
                })
                .map(function(outcome) {
                    return outcome.address;
                }),
            failures: outcomes.flatMap(function(outcome) {
                return outcome.error === null ? [] : [{ address: outcome.address, message: outcome.error.message }];
            }),
        };
    }

    close(): void {
        this.socket.close();
    }
}

// One wake: opens, sends once to every local broadcast, closes. Throws when the packet left for no address at all.
export async function sendWakeOnLan(macAddress: string): Promise<WakeOnLanSendResultInterface> {
    const sender = await WakeOnLanSender.open(macAddress);
    try {
        const result = await sender.send();
        if(result.sentTo.length === 0) {
            throw new Error(
                `The magic packet for ${macAddress} left for no address: ${result.failures
                    .map(function(failure) {
                        return `${failure.address} (${failure.message})`;
                    })
                    .join(', ')}`,
            );
        }
        return result;
    }
    finally {
        sender.close();
    }
}
