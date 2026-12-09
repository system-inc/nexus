/*
 * Datagram sockets: a socket bound to a port, sending a datagram to an address and receiving the next one as a
 * value, within a deadline when one is given, each call answering a value in Socket's kinds (SocketFailure.ts).
 *
 * Datagrams are a capability. `Datagram` is a door: each call asks currentDatagram(), the Datagram runWithDatagram
 * handed the work, or the entered environment's (see environment/Environment.ts), NativeDatagram (NativeDatagram.ts) in
 * Node's, the machine's own, outside every run, so a test can run its
 * work against datagram sockets of its own without one call site changing.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
// The native default, which stays until every entry enters an environment (#4pqzaac).
import { NativeDatagram } from '@nexus/source/protocols/socket/NativeDatagram';
import type { SocketResultType } from '@nexus/source/protocols/socket/SocketFailure';

export type DatagramFamilyType = 'IpV4' | 'IpV6';

// Where a datagram goes, or came from.
export interface DatagramAddressInterface {
    readonly host: string;
    readonly port: number;
}

export interface DatagramBindOptionsInterface {
    // The family of addresses the socket speaks; IpV4 unless given.
    readonly family?: DatagramFamilyType;
    // The address to bind, as '127.0.0.1' for this machine alone; absent is every address of the family.
    readonly host?: string;
    // The port to bind; 0 unless given, which takes a free port, which the socket says.
    readonly port?: number;
    // Lets the socket send to a broadcast address, as a Wake-on-LAN packet goes.
    readonly broadcast?: boolean;
    // Discards incoming datagrams. Calling receive on this socket is a caller error.
    readonly sendOnly?: boolean;
}

export interface DatagramReceiveOptionsInterface {
    /*
     * How long to wait for a datagram before answering TimedOut. Absent waits until one arrives, the stop is aborted,
     * or the socket is closed, which answers Stopped: for a responder that answers every datagram until its owner
     * closes it.
     */
    readonly timeoutInMilliseconds?: number;
    // Ends the wait when aborted, answering Stopped; the socket stays open.
    readonly stop?: AbortSignal;
}

// A datagram received: its bytes, and the address it came from, to answer to.
export type DatagramReceiveResultType = SocketResultType<{
    readonly bytes: Uint8Array;
    readonly from: DatagramAddressInterface;
}>;

/*
 * A socket bound to a port, which belongs to whoever bound it and is closed by them. Receives go one at a time, since
 * two waiting at once would race for the same datagram: one begun while another waits is the caller's defect, so it
 * throws.
 */
export interface DatagramSocketInterface {
    // The port bound, the one taken when port 0 was asked for.
    readonly port: number;
    // Sends one datagram, answering once the system has taken it, or why it couldn't, as a host with no address.
    readonly send: (bytes: Uint8Array, to: DatagramAddressInterface) => Promise<SocketResultType>;
    // The next datagram, held or still to come.
    readonly receive: (options?: DatagramReceiveOptionsInterface) => Promise<DatagramReceiveResultType>;
    // Closes the socket, so a receive waiting answers Stopped, as does every call after, and answers once it has
    // closed. Closing again answers the same.
    readonly close: () => Promise<void>;
}

export interface DatagramInterface {
    /**
     * Binds a datagram socket, answering it once it is bound, or why it couldn't be, as InUse for a port taken.
     *
     * @example
     * const bound = await Datagram.bind();
     * if(bound.outcome === 'Failure') return bound;
     * await bound.socket.send(packet, { host: receiver, port: 6001 });
     */
    readonly bind: (options?: DatagramBindOptionsInterface) => Promise<
        SocketResultType<{
            readonly socket: DatagramSocketInterface;
        }>
    >;
}

// A remote datagram port must name a service. Only a local bind may ask for port zero.
export function isDatagramDestinationPort(port: number): boolean {
    return Number.isSafeInteger(port) && port >= 1 && port <= 65_535;
}

const datagrams = defineCapability<DatagramInterface>(
    'Datagram',
    function(environment) {
        return environment.datagram;
    },
    // The native default stays until every entry enters an environment (#4pqzaac).
    function() {
        return NativeDatagram;
    },
);

// The Datagram this work was handed, the innermost when runs are nested, or the entered environment's outside every
// run.
export function currentDatagram(): DatagramInterface {
    return datagrams.current();
}

// Runs work, and everything it awaits or schedules, against datagram, answering what work answers.
export function runWithDatagram<Result>(datagram: DatagramInterface, work: () => Result): Result {
    return runWithEnvironment({ datagram }, work);
}

// The door: each call goes to the Datagram in effect.
export const Datagram: DatagramInterface = {
    bind: function(options) {
        return currentDatagram().bind(options);
    },
};
