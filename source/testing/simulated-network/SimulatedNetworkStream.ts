/*
 * A stream between two ends of the simulated network (SimulatedNetwork.ts), as a TCP connection is: each write a
 * segment that arrives at the other end in order, after the delay the network draws for it, and once. A segment lost on
 * its way arrives late rather than not at all, as one sent again does, and a link that goes down resets both ends, as
 * a connection that times out does. An end destroyed before it ended its writing resets the other end's reading.
 *
 * A write answers as soon as its segment is sent, so a writer is never held back by a reader that falls behind: the
 * simulated network has room for everything, where a machine's buffers would fill.
 */

// Dependencies - Nexus
import type { SocketAdapterStreamInterface } from '@nexus/source/protocols/Socket';
import type { SocketNetworkAddressInterface } from '@nexus/source/protocols/SocketConnection';
import type { ByteStreamFailureInterface, ByteStreamResultType } from '@nexus/source/streams/ByteStream';
import type { SimulatedNetwork } from '@nexus/source/testing/SimulatedNetwork';

// What one end sends the other: bytes, the end of its writing, or a reset.
type SimulatedSegmentType =
    { readonly kind: 'Data'; readonly bytes: Uint8Array } | { readonly kind: 'End' } | { readonly kind: 'Reset' };

const succeeded: ByteStreamResultType = { outcome: 'Success' };

const resetFailure: ByteStreamFailureInterface = {
    outcome: 'Failure',
    failure: 'Reset',
    message: 'the stream was reset by its other side',
    code: 'ECONNRESET',
};

const stoppedFailure: ByteStreamFailureInterface = {
    outcome: 'Failure',
    failure: 'Stopped',
    message: 'this side stopped reading before the stream ended',
    code: undefined,
};

const closedFailure: ByteStreamFailureInterface = {
    outcome: 'Failure',
    failure: 'Closed',
    message: 'the stream was closed before the bytes could go',
    code: undefined,
};

export class SimulatedNetworkStreamEnd implements SocketAdapterStreamInterface {
    readonly localAddress: SocketNetworkAddressInterface;
    readonly remoteAddress: SocketNetworkAddressInterface;
    readonly peerCertificateSha256 = undefined;
    readonly closed: Promise<ByteStreamResultType>;
    private readonly network: SimulatedNetwork;
    private settleClosed: (result: ByteStreamResultType) => void = function() {
        // Replaced as closed is made.
    };
    private peer: SimulatedNetworkStreamEnd | undefined;
    // The bytes arrived and not yet read, in order.
    private readonly arrived: Uint8Array[] = [];
    private peerEnded = false;
    private readingStopped = false;
    // Why the stream failed, a reset of the peer's or the network's, after which reading ends and writing fails.
    private failure: ByteStreamFailureInterface | undefined;
    private writingEnded = false;
    private destroyed = false;
    private wakeReader: (() => void) | undefined;
    // The segments on their way to the peer, in the order sent, each handed over by one arrival.
    private readonly inFlight: SimulatedSegmentType[] = [];
    private lastArrivalInMilliseconds = 0;

    constructor(
        network: SimulatedNetwork,
        localAddress: SocketNetworkAddressInterface,
        remoteAddress: SocketNetworkAddressInterface,
    ) {
        this.network = network;
        this.localAddress = localAddress;
        this.remoteAddress = remoteAddress;
        this.closed = new Promise((resolve) => {
            this.settleClosed = resolve;
        });
    }

    // Two ends joined, each the other's peer: the one opened from opener's address and the one accepted at accepter's.
    static pair(
        network: SimulatedNetwork,
        opener: SocketNetworkAddressInterface,
        accepter: SocketNetworkAddressInterface,
    ): { readonly opened: SimulatedNetworkStreamEnd; readonly accepted: SimulatedNetworkStreamEnd } {
        const opened = new SimulatedNetworkStreamEnd(network, opener, accepter);
        const accepted = new SimulatedNetworkStreamEnd(network, accepter, opener);
        opened.peer = accepted;
        accepted.peer = opened;
        return { opened, accepted };
    }

    readonly pieces = (): AsyncIterable<Uint8Array> => this.readPieces();

    readonly stopReading = (): void => {
        this.readingStopped = true;
        this.arrived.length = 0;
        this.settleClosed(stoppedFailure);
        this.wake();
    };

    readonly write = (bytes: Uint8Array): Promise<ByteStreamResultType> => {
        if(this.writingEnded && !this.destroyed) {
            throw new TypeError('a simulated stream was written to after its writing ended');
        }
        if(this.failure !== undefined) {
            return Promise.resolve(this.failure);
        }
        if(this.destroyed) {
            return Promise.resolve(closedFailure);
        }
        this.send({ kind: 'Data', bytes: new Uint8Array(bytes) });
        return Promise.resolve(succeeded);
    };

    readonly end = (): Promise<ByteStreamResultType> => {
        if(this.failure !== undefined) {
            return Promise.resolve(this.failure);
        }
        if(!this.writingEnded) {
            this.writingEnded = true;
            this.send({ kind: 'End' });
        }
        return Promise.resolve(succeeded);
    };

    readonly destroy = (): void => {
        if(this.destroyed) {
            return;
        }
        this.destroyed = true;
        if(!this.writingEnded && this.failure === undefined) {
            this.send({ kind: 'Reset' });
        }
        this.writingEnded = true;
        this.readingStopped = true;
        this.settleClosed(stoppedFailure);
        this.wake();
    };

    // Takes a segment the peer sent, as it arrives.
    private receive(segment: SimulatedSegmentType): void {
        if(segment.kind === 'Reset') {
            this.fail();
        }
        else if(segment.kind === 'End') {
            this.peerEnded = true;
        }
        else if(!this.readingStopped) {
            this.arrived.push(segment.bytes);
        }
        this.wake();
    }

    // Fails the stream with a reset: its reading ends after what has arrived, and every write after fails.
    private fail(): void {
        this.failure ??= resetFailure;
        this.wake();
    }

    // Sends a segment to the peer, arriving after every segment sent before it; a link that goes down resets both ends.
    private send(segment: SimulatedSegmentType): void {
        const peer = this.peer;
        if(peer === undefined) {
            return;
        }
        const delay = this.network.segmentDelay(
            this.localAddress.host,
            this.remoteAddress.host,
            `${segment.kind} ${this.localAddress.host}:${String(this.localAddress.port)} to ` +
                `${this.remoteAddress.host}:${String(this.remoteAddress.port)}`,
        );
        if(delay === undefined) {
            this.fail();
            peer.fail();
            return;
        }
        const now = this.network.clock.elapsedInMilliseconds();
        const arrival = Math.max(this.lastArrivalInMilliseconds, now + delay);
        this.lastArrivalInMilliseconds = arrival;
        this.inFlight.push(segment);
        // Each arrival hands over the oldest segment still on its way, so segments due at once keep their order.
        this.network.after(arrival - now, () => {
            const next = this.inFlight.shift();
            if(next !== undefined) {
                peer.receive(next);
            }
        });
    }

    private wake(): void {
        const wakeReader = this.wakeReader;
        this.wakeReader = undefined;
        wakeReader?.();
    }

    // The arrived bytes, in order, until the peer's end, a failure or this side's stop; closed then says which.
    private async *readPieces(): AsyncGenerator<Uint8Array> {
        for(;;) {
            const piece = this.arrived.shift();
            if(piece !== undefined) {
                yield piece;
                continue;
            }
            if(this.readingStopped) {
                return;
            }
            if(this.failure !== undefined) {
                this.settleClosed(this.failure);
                return;
            }
            if(this.peerEnded) {
                this.settleClosed(succeeded);
                return;
            }
            await new Promise<void>((resolve) => {
                this.wakeReader = resolve;
            });
        }
    }
}
