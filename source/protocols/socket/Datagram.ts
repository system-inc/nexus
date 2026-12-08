/*
 * Datagram sockets: a socket bound to a port, sending a datagram to an address and receiving the next one as a
 * value, within a deadline when one is given. Node hands datagrams over as 'message' events and says a failure with an
 * 'error' event that crashes the process when nothing listens for it, which a socket left without a listener did; a
 * send's failure went the same way unless the caller passed a callback. Here the socket listens for its errors from
 * before it binds until it closes, a failure is kept and answered by every later call, a datagram that arrives while no
 * receive waits is held for the next, and each call answers a value in Socket's kinds (SocketFailure.ts).
 *
 * `Datagram` is a const typed by DatagramInterface, so code that sends datagrams can later be handed one rather than import
 * it.
 */

// Dependencies - Node
import * as NodeDgram from 'node:dgram';

// Dependencies - Nexus
import { BugError } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import {
    socketAddressWords,
    socketFailure,
    type SocketFailureInterface,
    socketFailureOfError,
    type SocketResultType,
} from '@nexus/source/protocols/socket/SocketFailure';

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

/*
 * How many datagrams a socket holds unreceived before it drops the ones that arrive after, as a network drops what a
 * full buffer can't take, so a sender faster than its receiver can't fill this process's memory.
 */
const heldDatagramsMost = 1_024;

// Refuses a timeout that isn't a finite number no less than zero, the caller's defect.
function refuseUnlessTimeout(timeoutInMilliseconds: number | undefined): void {
    if(timeoutInMilliseconds !== undefined && (!Number.isFinite(timeoutInMilliseconds) || timeoutInMilliseconds < 0)) {
        throw new RangeError(
            `timeoutInMilliseconds must be a finite number no less than zero, not ${String(timeoutInMilliseconds)}`,
        );
    }
}

// A remote datagram port must name a service. Only a local bind may ask for port zero.
export function isDatagramDestinationPort(port: number): boolean {
    return Number.isSafeInteger(port) && port >= 1 && port <= 65_535;
}

// Refuses a port that isn't a whole number from lowest to 65535, the caller's defect.
function refuseUnlessPort(port: number, lowest: 0 | 1): void {
    if(!(lowest === 0 && port === 0) && !isDatagramDestinationPort(port)) {
        throw new RangeError(`port must be a whole number from ${String(lowest)} to 65535, not ${String(port)}`);
    }
}

// The socket over a Node socket already bound, which from here owns it and every listener it needs.
function datagramSocketOver(socket: NodeDgram.Socket, sendOnly: boolean): DatagramSocketInterface {
    const bound = socket.address();
    const addressWords = socketAddressWords({ host: bound.address, port: bound.port });
    const held: { readonly bytes: Uint8Array; readonly from: DatagramAddressInterface }[] = [];
    // The failure that ended the socket, kept for every call after it.
    let failure: SocketFailureInterface | undefined;
    let closed = false;
    let receiving = false;
    // Wakes the one receive waiting, when anything changes.
    let wakeReceiver: (() => void) | undefined;
    const closedResolvers = Promise.withResolvers<void>();
    let closing: Promise<void> | undefined;

    function wake(): void {
        const waking = wakeReceiver;
        wakeReceiver = undefined;
        waking?.();
    }

    socket.on('error', function(error: unknown) {
        failure ??= socketFailureOfError(error, `the datagram socket on ${addressWords} failed`);
        wake();
    });
    if(!sendOnly) {
        socket.on('message', function(message: Uint8Array, remote: NodeDgram.RemoteInfo) {
            if(held.length < heldDatagramsMost) {
                held.push({
                    bytes: new Uint8Array(message.buffer, message.byteOffset, message.byteLength),
                    from: { host: remote.address, port: remote.port },
                });
            }
            wake();
        });
    }
    socket.on('close', function() {
        closed = true;
        wake();
        closedResolvers.resolve();
    });

    function closedFailure(): SocketFailureInterface {
        return socketFailure('Stopped', `the datagram socket on ${addressWords} was closed`);
    }

    return {
        port: bound.port,
        send: function(bytes, to) {
            if(to.host === '') {
                throw new TypeError('a host to send to must not be empty');
            }
            refuseUnlessPort(to.port, 1);
            if(failure !== undefined) {
                return Promise.resolve(failure);
            }
            if(closed || closing !== undefined) {
                return Promise.resolve(closedFailure());
            }
            return new Promise(function(resolve) {
                socket.send(bytes, to.port, to.host, function(error) {
                    if(error === null || error === undefined) {
                        resolve({ outcome: 'Success' });
                        return;
                    }
                    resolve(socketFailureOfError(error, `cannot send to ${socketAddressWords(to)}`));
                });
            });
        },
        receive: async function(options = {}) {
            if(sendOnly) throw new BugError(`cannot receive on the send-only datagram socket on ${addressWords}`);
            refuseUnlessTimeout(options.timeoutInMilliseconds);
            if(receiving) {
                throw new BugError(
                    `a receive on the datagram socket on ${addressWords} began while another waited; receive one at a time`,
                );
            }
            receiving = true;
            const startedAt = Date.now();
            try {
                while(true) {
                    const first = held.shift();
                    if(first !== undefined) {
                        return { outcome: 'Success', bytes: first.bytes, from: first.from };
                    }
                    if(failure !== undefined) {
                        return failure;
                    }
                    if(closed || closing !== undefined) {
                        return closedFailure();
                    }
                    if(options.stop?.aborted === true) {
                        return socketFailure('Stopped', `receiving on ${addressWords} was stopped`);
                    }
                    const left =
                        options.timeoutInMilliseconds === undefined
                            ? undefined
                            : options.timeoutInMilliseconds - (Date.now() - startedAt);
                    if(left !== undefined && left <= 0) {
                        return socketFailure(
                            'TimedOut',
                            `nothing arrived at ${addressWords} in ${String(options.timeoutInMilliseconds)} ms`,
                        );
                    }
                    // Whatever ends the wait, a datagram, the time, the stop or the close, the loop above reads why.
                    await new Promise<void>(function(resolve) {
                        let timer: ReturnType<typeof setTimeout> | undefined;
                        function ended(): void {
                            clearTimeout(timer);
                            options.stop?.removeEventListener('abort', ended);
                            resolve();
                        }
                        timer = left === undefined ? undefined : setTimeout(ended, left);
                        wakeReceiver = ended;
                        options.stop?.addEventListener('abort', ended, { once: true });
                    });
                    wakeReceiver = undefined;
                }
            }
            finally {
                receiving = false;
            }
        },
        close: function() {
            if(closing === undefined) {
                closing = closedResolvers.promise;
                if(!closed) {
                    socket.close();
                }
                // A receive waiting answers Stopped at once, before the system's close is heard.
                wake();
            }
            return closing;
        },
    };
}

export const Datagram: DatagramInterface = {
    bind: async function(options = {}) {
        if(options.host === '') {
            throw new TypeError('a host to bind must not be empty');
        }
        refuseUnlessPort(options.port ?? 0, 0);
        const socket = NodeDgram.createSocket({ type: options.family === 'IpV6' ? 'udp6' : 'udp4' });
        const askedWords = socketAddressWords({
            host: options.host ?? (options.family === 'IpV6' ? '::' : '0.0.0.0'),
            port: options.port ?? 0,
        });
        const bound = await new Promise<SocketResultType>(function(resolve) {
            const failed = function(error: unknown): void {
                resolve(socketFailureOfError(error, `cannot bind ${askedWords}`));
            };
            socket.once('error', failed);
            socket.bind(
                { port: options.port ?? 0, ...(options.host === undefined ? {} : { address: options.host }) },
                function() {
                    socket.off('error', failed);
                    resolve({ outcome: 'Success' });
                },
            );
        });
        if(bound.outcome === 'Failure') {
            socket.on('error', function() {
                // A socket given up on can still say an error on its way down, heard so that it does not crash this
                // process, since the failure is answered already.
            });
            socket.close();
            return bound;
        }
        const datagramSocket = datagramSocketOver(socket, options.sendOnly === true);
        if(options.broadcast === true) {
            try {
                socket.setBroadcast(true);
            }
            catch(error) {
                await datagramSocket.close();
                if(!isErrorNumberException(error)) throw error;
                return socketFailureOfError(error, `cannot enable broadcast on ${askedWords}`);
            }
        }
        return { outcome: 'Success', socket: datagramSocket };
    },
};
