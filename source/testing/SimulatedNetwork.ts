/*
 * A network held in memory for a simulation (environment/environments/SimulatedEnvironment.ts): hosts with addresses,
 * the ports listened on at each, and the links between them, every message and every stream's segment arriving as an
 * event on the simulation's clock after a delay the seed draws. So a server and its client run inside one simulation,
 * and the seed decides what the network does to what passes between them, each decision named in SimulationFaults.ts:
 * - NetworkLatency: each crossing of a link takes from 1 to 50 milliseconds; the loopback takes none and never fails.
 * - NetworkDrops: a message is lost; a stream's segment is sent again, arriving 200 milliseconds later, since a stream
 *   delivers in order, whole, or not at all.
 * - NetworkDuplicates: a message arrives twice; a stream never delivers a segment twice.
 * - NetworkReorders: a message is held up for up to a second, so later ones pass it; a stream keeps its order.
 * - NetworkPartitions: a link goes down for up to ten seconds, dropping every message across it and resetting every
 *   stream that sends across it, as a connection timing out does.
 *
 * The program is one host, SimulatedLocalAddress, 10.0.0.1, and each host the options name is another, from 10.0.0.2 in
 * the order named; localhost is 127.0.0.1. A server the program starts listens on one of them, so its client's requests
 * cross the link from the program's host to the server's, which the network can delay, drop or cut.
 *
 * Its adapters (simulated-network/) give the capabilities over it: Socket's streams, byte for byte; Http's fetch and
 * HttpServer's exchanges, as whole requests and whole answers, each one message, with no HTTP/1.1 spoken between them;
 * and Dns, from the hosts it knows. An HTTP server and a socket's listener don't speak to each other, so a fetch to a
 * socket's port is reset, and a socket opened to an HTTP server's port is refused. There is no TLS: an https URL is
 * carried as http, and a socket asked for TLS is refused. A life of the program (Simulation.ts's lives) holds its own
 * adapters, and a crash closes every listener and stream the life opened, as a process that dies closes its sockets.
 */

// Dependencies - Nexus
import type { DnsAdapterInterface } from '@nexus/source/protocols/Dns';
import type { HttpAdapterInterface } from '@nexus/source/protocols/Http';
import type { SocketAdapterHearingInterface, SocketAdapterInterface } from '@nexus/source/protocols/Socket';
import type {
    HttpServerAdapterHearingInterface,
    HttpServerAdapterInterface,
} from '@nexus/source/protocols/http/HttpServer';
import type {
    SimulationFaultNameType,
    SimulationFaultRatesType,
    SimulationFaults,
} from '@nexus/source/testing/SimulationFaults';
import { dnsSimulatedAdapter } from '@nexus/source/testing/simulated-network/DnsSimulatedAdapter';
import {
    httpServerSimulatedAdapter,
    httpSimulatedAdapter,
} from '@nexus/source/testing/simulated-network/HttpSimulatedAdapter';
import { SimulatedNetworkLife } from '@nexus/source/testing/simulated-network/SimulatedNetworkLife';
import { socketSimulatedAdapter } from '@nexus/source/testing/simulated-network/SocketSimulatedAdapter';
import type { ClockSimulatedAdapter } from '@nexus/source/time/clock/ClockSimulatedAdapter';

// The program's own host, which every client it runs connects from.
export const SimulatedLocalAddress = '10.0.0.1';

const loopbackAddress = '127.0.0.1';

// The hosts a server listens on to listen on every address the program has.
const wildcardHosts: ReadonlySet<string> = new Set(['0.0.0.0', '::']);

// The first port given to a listener asked for port 0, or to a client's end of a stream, as a machine's ephemeral range.
const firstEphemeralPort = 49_152;

// How long a stream's segment lost on its way takes to arrive, sent again.
const retransmitInMilliseconds = 200;

// The longest a held-up message is held, and the longest a link stays down.
const longestReorderInMilliseconds = 1_000;
const longestPartitionInMilliseconds = 10_000;

// What listens at an address and port: an HTTP server, taking whole requests, or a socket's listener, taking streams;
// and the life that opened it, which holds what it accepts.
export type SimulatedNetworkListenerType =
    | {
          readonly kind: 'Http';
          readonly hearing: HttpServerAdapterHearingInterface;
          readonly life: SimulatedNetworkLife;
      }
    | { readonly kind: 'Socket'; readonly hearing: SocketAdapterHearingInterface; readonly life: SimulatedNetworkLife };

// Where a listener was bound, or the world's name for why not.
export type SimulatedNetworkBindType =
    | { readonly outcome: 'Success'; readonly key: string; readonly host: string; readonly port: number }
    | { readonly outcome: 'Failure'; readonly code: string; readonly message: string };

// What one life of the program reaches the network through, and how its end closes what it opened.
export interface SimulatedNetworkAdaptersInterface {
    readonly socket: SocketAdapterInterface;
    readonly http: HttpAdapterInterface;
    readonly httpServer: HttpServerAdapterInterface;
    readonly dns: DnsAdapterInterface;
    // Closes every listener and stream the life opened, as a process that dies closes its sockets.
    readonly end: () => void;
}

export class SimulatedNetwork {
    readonly clock: ClockSimulatedAdapter;
    private readonly faults: SimulationFaults;
    private readonly rates: SimulationFaultRatesType;
    // Every host by name, and localhost, to its address.
    private readonly addresses = new Map<string, string>([['localhost', loopbackAddress]]);
    private readonly listeners = new Map<string, SimulatedNetworkListenerType>();
    // Each link that is down, by its two addresses, to the elapsed time it comes back up.
    private readonly partitionedUntil = new Map<string, number>();
    private nextPort = firstEphemeralPort;

    constructor(
        clock: ClockSimulatedAdapter,
        faults: SimulationFaults,
        rates: SimulationFaultRatesType,
        hosts: readonly string[],
    ) {
        this.clock = clock;
        this.faults = faults;
        this.rates = rates;
        for(const [index, host] of hosts.entries()) {
            this.addresses.set(host, `10.0.0.${String(index + 2)}`);
        }
    }

    // The address a host name or an address names on this network, or undefined for one it doesn't know.
    addressOf(host: string): string | undefined {
        if(host === loopbackAddress || host === SimulatedLocalAddress) {
            return host;
        }
        return this.addresses.get(host) ?? ([...this.addresses.values()].includes(host) ? host : undefined);
    }

    // The address the program reaches address from: the loopback's own, or the program's host.
    localAddressFor(address: string): string {
        return address === loopbackAddress ? loopbackAddress : SimulatedLocalAddress;
    }

    // A port no listener holds, for a client's end of a stream or a listener asked for port 0.
    ephemeralPort(): number {
        return this.nextPort++;
    }

    // Binds listener at host and port, port 0 taking an ephemeral one, or the world's name for why not.
    bind(host: string, port: number, listener: SimulatedNetworkListenerType): SimulatedNetworkBindType {
        const address = wildcardHosts.has(host) ? '*' : this.addressOf(host);
        if(address === undefined) {
            return {
                outcome: 'Failure',
                code: 'EADDRNOTAVAIL',
                message: `${host} is no host of the simulated network`,
            };
        }
        const boundPort = port === 0 ? this.ephemeralPort() : port;
        const key = `${address}:${String(boundPort)}`;
        if(this.listeners.has(key) || this.listeners.has(`*:${String(boundPort)}`)) {
            return { outcome: 'Failure', code: 'EADDRINUSE', message: `${key} is already listened on` };
        }
        this.listeners.set(key, listener);
        return {
            outcome: 'Success',
            key,
            host: address === '*' ? SimulatedLocalAddress : address,
            port: boundPort,
        };
    }

    // Unbinds the listener at key, as a closed server or a dead process's does.
    unbind(key: string): void {
        this.listeners.delete(key);
    }

    // What listens at address and port, on that address or every one, or undefined when nothing does.
    listenerAt(address: string, port: number): SimulatedNetworkListenerType | undefined {
        return this.listeners.get(`${address}:${String(port)}`) ?? this.listeners.get(`*:${String(port)}`);
    }

    // Runs work after delayInMilliseconds on the simulation's clock, as a message's arrival does.
    after(delayInMilliseconds: number, work: () => void): void {
        this.clock.schedule(work, delayInMilliseconds);
    }

    /*
     * When a message sent now from one address to another arrives, as delays from now: none when it is lost or the link
     * is down, two when it is duplicated, one otherwise. subject says what it is in the trace.
     */
    messageDelays(from: string, to: string, subject: string): number[] {
        if(this.isLoopback(from, to)) {
            return [0];
        }
        if(this.linkIsDown(from, to, subject) || this.happens('NetworkDrops', subject)) {
            return [];
        }
        const delay =
            this.latency(subject) +
            (this.happens('NetworkReorders', subject)
                ? this.faults.integerBelow('NetworkReorderDelay', longestReorderInMilliseconds, subject)
                : 0);
        return this.happens('NetworkDuplicates', subject) ? [delay, delay + this.latency(subject)] : [delay];
    }

    // How long a stream's segment sent now takes to arrive, or undefined when the link is down and the stream is lost.
    segmentDelay(from: string, to: string, subject: string): number | undefined {
        if(this.isLoopback(from, to)) {
            return 0;
        }
        if(this.linkIsDown(from, to, subject)) {
            return undefined;
        }
        return this.latency(subject) + (this.happens('NetworkDrops', subject) ? retransmitInMilliseconds : 0);
    }

    // The adapters one life of the program reaches the network through.
    adaptersForLife(): SimulatedNetworkAdaptersInterface {
        const life = new SimulatedNetworkLife(this);
        return {
            socket: socketSimulatedAdapter(this, life),
            http: httpSimulatedAdapter(this, life),
            httpServer: httpServerSimulatedAdapter(this, life),
            dns: dnsSimulatedAdapter(this),
            end: function() {
                life.end();
            },
        };
    }

    private isLoopback(from: string, to: string): boolean {
        return from === loopbackAddress || to === loopbackAddress || from === to;
    }

    private happens(name: SimulationFaultNameType, subject: string): boolean {
        return this.faults.happens(name, this.rates[name] ?? 0, subject);
    }

    // How long crossing a link takes, from the seed.
    private latency(subject: string): number {
        return 1 + this.faults.integerBelow('NetworkLatency', 50, subject);
    }

    // Whether the link between the two addresses is down now, or goes down as this is sent across it.
    private linkIsDown(from: string, to: string, subject: string): boolean {
        const link = [from, to].sort().join(' ');
        const now = this.clock.elapsedInMilliseconds();
        if((this.partitionedUntil.get(link) ?? 0) > now) {
            return true;
        }
        if(!this.happens('NetworkPartitions', subject)) {
            return false;
        }
        this.partitionedUntil.set(
            link,
            now + 1 + this.faults.integerBelow('NetworkPartitionLength', longestPartitionInMilliseconds, link),
        );
        return true;
    }
}
