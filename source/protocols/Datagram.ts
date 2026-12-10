/*
 * Datagram sockets: a socket bound to a port, sending a datagram to an address and receiving the next one as a
 * value, within a deadline when one is given, each call answering a value in Socket's kinds (SocketFailure.ts).
 *
 * Datagrams are a capability. `Datagram` is what code calls: each bind asks currentDatagram(), the Datagram
 * runWithDatagram handed the work, or the entered environment's (see environment/Environment.ts), DatagramNativeAdapter
 * (DatagramNativeAdapter.ts) in Node's, the machine's own, outside every run, so a test can run its work against
 * datagram sockets of its own without one call site changing. A Datagram adapter only binds the world's socket, which
 * sends, closes, and tells each datagram and failure as it comes, in the world's own names. What is the same in every
 * world is built here once: the refusals, the datagrams held for the next receive, receive itself, one at a time and
 * within a deadline timed on the clock in effect (Clock.ts), the failure kept for every call after it, and the kinds
 * and words a failure is said in.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { BugError } from '@nexus/source/errors/Bug';
import {
    socketAddressWords,
    socketFailure,
    type SocketFailureInterface,
    socketFailureOfCode,
    type SocketResultType,
} from '@nexus/source/protocols/SocketFailure';
import { type ClockTimerInterface, currentClock } from '@nexus/source/time/Clock';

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

/*
 * What a world says when a call fails: its own name for why, as `POSIX` spells it (`EADDRINUSE`, `EACCES`), which
 * Datagram reads into a kind, or undefined when it gave none, and its own words for it, said only then.
 */
export interface DatagramAdapterFailureInterface {
    readonly outcome: 'Failure';
    readonly code: string | undefined;
    readonly message: string;
}

// A world's answer to a call: a success carrying the call's own fields, or the world's failure.
export type DatagramAdapterResultType<Fields extends object = object> =
    ({ readonly outcome: 'Success' } & Fields) | DatagramAdapterFailureInterface;

// Where a world binds a socket, every default already chosen by Datagram.
export interface DatagramAdapterBindAddressInterface {
    readonly family: DatagramFamilyType;
    // The address to bind; undefined is every address of the family.
    readonly host: string | undefined;
    // The port to bind; 0 takes a free one, which the bound socket says.
    readonly port: number;
}

// How a world tells Datagram what happens to a socket it has bound, each as it comes, from the bind until it closes.
export interface DatagramAdapterHearingInterface {
    // Each datagram that arrives, with where it came from; undefined discards every one, as a send-only socket does.
    readonly onDatagram: ((bytes: Uint8Array, from: DatagramAddressInterface) => void) | undefined;
    // A failure that ends the socket, which every call after it answers.
    readonly onFailure: (failure: DatagramAdapterFailureInterface) => void;
}

// A socket a world has bound, which Datagram owns from the bind until it closes it.
export interface DatagramAdapterSocketInterface {
    // The address and port bound, the port taken when 0 was asked for.
    readonly address: DatagramAddressInterface;
    // Sends one datagram, answering once the world has taken it, or why it couldn't, as a host with no address.
    readonly send: (bytes: Uint8Array, to: DatagramAddressInterface) => Promise<DatagramAdapterResultType>;
    // Lets the socket send to a broadcast address, or answers why it can't.
    readonly enableBroadcast: () => DatagramAdapterResultType;
    // Closes the socket, answering once the world has closed it. Datagram calls it once, and nothing after it.
    readonly close: () => Promise<void>;
}

/*
 * What a world provides for datagrams: a socket bound, or the world's own name for why it couldn't be, as `EADDRINUSE`
 * for a port taken. It answers what the world said and nothing more; the refusals, the held datagrams, receive and its
 * deadline, the kept failure and the words a failure is said in are Datagram's own, the same in every world. A bad
 * argument is still a bug, and a world throws it.
 */
export interface DatagramAdapterInterface {
    readonly bind: (
        address: DatagramAdapterBindAddressInterface,
        hearing: DatagramAdapterHearingInterface,
    ) => Promise<DatagramAdapterResultType<{ readonly socket: DatagramAdapterSocketInterface }>>;
}

/*
 * How many datagrams a socket holds unreceived before it drops the ones that arrive after, as a network drops what a
 * full buffer can't take, so a sender faster than its receiver can't fill this process's memory.
 */
const heldDatagramsMost = 1_024;

// The address a bind given no host takes: every address of the family.
const everyAddressOfFamily: Readonly<Record<DatagramFamilyType, string>> = { IpV4: '0.0.0.0', IpV6: '::' };

// A remote datagram port must name a service. Only a local bind may ask for port zero.
export function isDatagramDestinationPort(port: number): boolean {
    return Number.isSafeInteger(port) && port >= 1 && port <= 65_535;
}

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

/*
 * A socket's two sides, sharing what its world has told: the hearing a bind hands the world, and the socket built over
 * the world's once it is bound. Held between them are the datagrams not yet received, the failure that ended the
 * socket, kept for every call after it, and the one receive waiting to be woken when anything changes.
 */
function datagramSocketSides(
    sendOnly: boolean,
    askedWords: string,
): {
    readonly hearing: DatagramAdapterHearingInterface;
    readonly socketOver: (socket: DatagramAdapterSocketInterface) => DatagramSocketInterface;
} {
    const held: { readonly bytes: Uint8Array; readonly from: DatagramAddressInterface }[] = [];
    let failure: SocketFailureInterface | undefined;
    // The address a message names: the one asked for until the world says the one bound.
    let addressWords = askedWords;
    let receiving = false;
    let wakeReceiver: (() => void) | undefined;
    let closing: Promise<void> | undefined;

    function wake(): void {
        const waking = wakeReceiver;
        wakeReceiver = undefined;
        waking?.();
    }

    function closedFailure(): SocketFailureInterface {
        return socketFailure('Stopped', `the datagram socket on ${addressWords} was closed`);
    }

    const hearing: DatagramAdapterHearingInterface = {
        onDatagram: sendOnly
            ? undefined
            : function(bytes, from) {
                  if(held.length < heldDatagramsMost) {
                      held.push({ bytes, from });
                  }
                  wake();
              },
        onFailure: function(worldFailure) {
            failure ??= socketFailureOfCode(
                worldFailure.code,
                `the datagram socket on ${addressWords} failed`,
                worldFailure.message,
            );
            wake();
        },
    };

    function socketOver(socket: DatagramAdapterSocketInterface): DatagramSocketInterface {
        addressWords = socketAddressWords(socket.address);
        return {
            port: socket.address.port,
            send: function(bytes, to) {
                if(to.host === '') {
                    throw new TypeError('a host to send to must not be empty');
                }
                refuseUnlessPort(to.port, 1);
                if(failure !== undefined) {
                    return Promise.resolve(failure);
                }
                if(closing !== undefined) {
                    return Promise.resolve(closedFailure());
                }
                return socket.send(bytes, to).then(function(sent): SocketResultType {
                    if(sent.outcome === 'Success') {
                        return { outcome: 'Success' };
                    }
                    return socketFailureOfCode(sent.code, `cannot send to ${socketAddressWords(to)}`, sent.message);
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
                // The deadline is read and waited on from one clock, the one in effect, so a manual clock moves both. It
                // is read on elapsed time, so the machine setting its clock neither ends the wait early nor holds it open.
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
                        if(closing !== undefined) {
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
                    closing = socket.close();
                    // A receive waiting answers Stopped at once, before the world's close is heard.
                    wake();
                }
                return closing;
            },
        };
    }

    return { hearing, socketOver };
}

const datagrams = defineCapability<DatagramAdapterInterface>('Datagram', function(environment) {
    return environment.datagram;
});

// The Datagram this work was handed, the innermost when runs are nested, or the entered environment's outside every
// run.
export function currentDatagram(): DatagramAdapterInterface {
    return datagrams.currentAdapter();
}

// Runs work, and everything it awaits or schedules, against datagram, answering what work answers.
export function runWithDatagram<Result>(datagram: DatagramAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ datagram }, work);
}

/**
 * Binds a datagram socket through the Datagram in effect, answering it once it is bound, or why it couldn't be, as
 * InUse for a port taken.
 *
 * @example
 * const bound = await Datagram.bind();
 * if(bound.outcome === 'Failure') return bound;
 * await bound.socket.send(packet, { host: receiver, port: 6001 });
 */
async function datagramBind(options: DatagramBindOptionsInterface = {}): Promise<
    SocketResultType<{
        readonly socket: DatagramSocketInterface;
    }>
> {
    if(options.host === '') {
        throw new TypeError('a host to bind must not be empty');
    }
    refuseUnlessPort(options.port ?? 0, 0);
    const family = options.family ?? 'IpV4';
    const askedWords = socketAddressWords({
        host: options.host ?? everyAddressOfFamily[family],
        port: options.port ?? 0,
    });
    const sides = datagramSocketSides(options.sendOnly === true, askedWords);
    const bound = await currentDatagram().bind({ family, host: options.host, port: options.port ?? 0 }, sides.hearing);
    if(bound.outcome === 'Failure') {
        return socketFailureOfCode(bound.code, `cannot bind ${askedWords}`, bound.message);
    }
    if(options.broadcast === true) {
        const broadcasting = bound.socket.enableBroadcast();
        if(broadcasting.outcome === 'Failure') {
            await bound.socket.close();
            return socketFailureOfCode(
                broadcasting.code,
                `cannot enable broadcast on ${askedWords}`,
                broadcasting.message,
            );
        }
    }
    return { outcome: 'Success', socket: sides.socketOver(bound.socket) };
}

// Datagram as callers reach it: binding a socket that holds what arrives and receives it within a deadline, built over
// the Datagram in effect.
export interface DatagramInterface {
    readonly bind: typeof datagramBind;
}

// Datagram as callers reach it: each bind goes to the Datagram in effect.
export const Datagram: DatagramInterface = {
    bind: datagramBind,
};
