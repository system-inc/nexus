/*
 * The machine's own datagram sockets, through node:dgram: the Datagram every call in Datagram.ts asks outside every run
 * of runWithDatagram, and the only code that opens one.
 *
 * Node hands datagrams over as 'message' events and says a failure with an 'error' event that crashes the process when
 * nothing listens for it, which a socket left without a listener did; a send's failure went the same way unless the
 * caller passed a callback. Here the socket listens for its errors from before it binds until it closes, a failure is
 * kept and answered by every later call, and a datagram that arrives while no receive waits is held for the next. A
 * receive's deadline is timed on the clock in effect (Clock.ts).
 */

// Dependencies - Node
import * as NodeDgram from 'node:dgram';

// Dependencies - Nexus
import { BugError } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import {
    type DatagramAdapterInterface,
    type DatagramAddressInterface,
    type DatagramSocketInterface,
    isDatagramDestinationPort,
} from '@nexus/source/protocols/Datagram';
import {
    socketAddressWords,
    socketFailure,
    type SocketFailureInterface,
    socketFailureOfError,
    type SocketResultType,
} from '@nexus/source/protocols/SocketFailure';
import { type ClockTimerInterface, currentClock } from '@nexus/source/time/Clock';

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
            // The deadline is read and waited on from one clock, the one in effect, so a manual clock moves both. It is
            // read on elapsed time, so the machine setting its clock neither ends the wait early nor holds it open.
            const clock = currentClock();
            const startInMilliseconds = clock.elapsedInMilliseconds();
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
                            : options.timeoutInMilliseconds - (clock.elapsedInMilliseconds() - startInMilliseconds);
                    if(left !== undefined && left <= 0) {
                        return socketFailure(
                            'TimedOut',
                            `nothing arrived at ${addressWords} in ${String(options.timeoutInMilliseconds)} ms`,
                        );
                    }
                    // Whatever ends the wait, a datagram, the time, the stop or the close, the loop above reads why.
                    await new Promise<void>(function(resolve) {
                        let timer: ClockTimerInterface | undefined;
                        function ended(): void {
                            timer?.cancel();
                            options.stop?.removeEventListener('abort', ended);
                            resolve();
                        }
                        timer = left === undefined ? undefined : clock.schedule(ended, left);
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

export const DatagramNativeAdapter: DatagramAdapterInterface = {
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
