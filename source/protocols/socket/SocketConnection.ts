/*
 * A connection open over a socket, read a frame at a time and written whole, each call answering a value. Node hands a
 * socket's bytes over as 'data' events cut wherever the network cut them, so one event is not one frame: every caller
 * that spoke a protocol wrote its own buffer and drain loop, its own listeners for 'error' and 'end', and decoded text
 * a piece at a time, which splits a character whose bytes arrive in two pieces. Here the bytes are held until a read
 * asks for them, and each read takes exactly one frame: some bytes, a length-prefixed frame, a line, a line of JSON.
 *
 * A read answers the frame, the end, when the peer closed cleanly between frames, or a failure (SocketFailure.ts).
 * A failure of the connection is kept: once a read or a write meets one, the connection is closed and every later call
 * answers it again, so a caller that missed it once can't read on into bytes that no longer line up. Two answers leave
 * the connection open, since the bytes still line up after them: a read's own timeout passing, and a line that isn't
 * the JSON asked for.
 */

// Dependencies - Node
import type * as NodeNet from 'node:net';

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { BugError } from '@nexus/source/errors/Bug';
import { isIpV4Address } from '@nexus/source/protocols/ip/IpAddress';
import {
    socketFailure,
    type SocketFailureInterface,
    socketFailureOfError,
    type SocketResultType,
} from '@nexus/source/protocols/socket/SocketFailure';
import { decodeJson, encodeJson } from '@nexus/source/structured-text/json/Json';
import { currentClock } from '@nexus/source/time/Clock';
import { type CheckableType, guardFromCheckable } from '@nexus/source/validation/Guard';

// The order of the bytes of a length: least significant first, as on x86 and ARM, or most significant first, as the
// network's own protocols write it.
export type SocketByteOrderType = 'LittleEndian' | 'BigEndian';

/*
 * What every read can be told. A read whose own time passes answers TimedOut and leaves the connection open, since it
 * took nothing: the bytes that came are held for the next read, which can wait again or give up and close.
 */
export interface SocketReadOptionsInterface {
    // How long this read may wait for its frame, a finite number no less than zero, timed on the clock in effect. Absent
    // is no limit of the read's own, beside the connection's stop and deadline.
    readonly timeoutInMilliseconds?: number;
}

export interface SocketLengthPrefixOptionsInterface {
    // The order of the four bytes that say the frame's length.
    readonly byteOrder: SocketByteOrderType;
}

export interface SocketLengthPrefixedReadOptionsInterface
    extends SocketLengthPrefixOptionsInterface, SocketReadOptionsInterface {
    // The longest frame to take, in bytes, a whole number no less than zero; a longer one answers TooLarge before any of
    // it is held. Absent is no bound but the four bytes'.
    readonly maximumBytes?: number;
}

/*
 * One end of a connection over the network: its address and port. An IPv4 address the system writes as IPv6, as
 * `::ffff:192.168.1.5` from a socket that takes both families, is given as the IPv4 address it stands for, since that
 * is the address the peer and the network know it by.
 */
export interface SocketNetworkAddressInterface {
    readonly host: string;
    readonly port: number;
}

export interface SocketLineReadOptionsInterface extends SocketReadOptionsInterface {
    // The longest line to take, in bytes before its line feed, a whole number no less than zero; a longer one answers
    // TooLarge. Absent is no bound, which a peer that never sends a line feed fills memory with.
    readonly maximumBytes?: number;
}

// Some bytes read, or the end when the peer closed cleanly before the first of them.
export type SocketBytesReadResultType =
    | { readonly outcome: 'Success'; readonly ended: false; readonly bytes: Uint8Array<ArrayBuffer> }
    | { readonly outcome: 'Success'; readonly ended: true }
    | SocketFailureInterface;

// A line read without its line feed, or the end.
export type SocketLineReadResultType =
    | { readonly outcome: 'Success'; readonly ended: false; readonly line: string }
    | { readonly outcome: 'Success'; readonly ended: true }
    | SocketFailureInterface;

// A line of JSON read as the value it holds, or the end.
export type SocketJsonLineReadResultType<ValueType> =
    | { readonly outcome: 'Success'; readonly ended: false; readonly value: ValueType }
    | { readonly outcome: 'Success'; readonly ended: true }
    | SocketFailureInterface;

/*
 * A connection open over a socket. Reads go one at a time, since two reads waiting at once would race for the same
 * bytes: a read begun while another waits is the caller's defect, so it throws. The connection belongs to whoever
 * opened or was handed it, who closes it when done.
 */
export interface SocketConnectionInterface {
    /*
     * Where this side of the connection is, as the system bound it: the address a peer on the network reaches this
     * machine at, and the port. Undefined over a Unix socket, whose ends have no address.
     */
    readonly localAddress: SocketNetworkAddressInterface | undefined;
    // Where the peer is; undefined over a Unix socket.
    readonly remoteAddress: SocketNetworkAddressInterface | undefined;
    // Whatever has arrived since the last read, as soon as anything has; the end once the peer has closed.
    readonly read: (options?: SocketReadOptionsInterface) => Promise<SocketBytesReadResultType>;
    /*
     * Exactly count bytes, a whole number no less than zero, waiting until all have arrived. The peer closing before the
     * first answers the end; closing after some of them answers Interrupted.
     */
    readonly readBytes: (count: number, options?: SocketReadOptionsInterface) => Promise<SocketBytesReadResultType>;
    /*
     * One frame whose length the four bytes before it say, unsigned, in the byte order given: the frame's bytes, without
     * the four. The end and Interrupted are as readBytes's.
     */
    readonly readLengthPrefixed: (
        options: SocketLengthPrefixedReadOptionsInterface,
    ) => Promise<SocketBytesReadResultType>;
    /*
     * One line, as UTF-8, without its line feed or a carriage return before it. The text after the last line feed, when
     * the peer closes with some held, is a last line, as FileStream.readLines reads a file's.
     */
    readonly readLine: (options?: SocketLineReadOptionsInterface) => Promise<SocketLineReadResultType>;
    /*
     * One line read as JSON of the shape isValue checks. A line that isn't JSON or isn't the shape answers Invalid with
     * the line in text, and the connection stays open, since the next line begins after it all the same.
     */
    readonly readJsonLine: <ValueType>(
        isValue: CheckableType<ValueType>,
        options?: SocketLineReadOptionsInterface,
    ) => Promise<SocketJsonLineReadResultType<ValueType>>;
    // Writes text as UTF-8, or bytes as they are, and answers once the system has taken them.
    readonly write: (content: string | Uint8Array) => Promise<SocketResultType>;
    // Writes one frame: four bytes saying its length in the byte order given, then the bytes.
    readonly writeLengthPrefixed: (
        bytes: Uint8Array,
        options: SocketLengthPrefixOptionsInterface,
    ) => Promise<SocketResultType>;
    // Writes value as one line of JSON. A value JSON can't hold, as undefined or a function, is the caller's defect.
    readonly writeJsonLine: (value: unknown) => Promise<SocketResultType>;
    /*
     * Tells the peer nothing more will be written, once what was written has gone, and keeps reading open for its
     * answer, as a protocol that reads a request to its end needs.
     */
    readonly endWriting: () => Promise<SocketResultType>;
    // Closes the connection both ways at once. A read waiting answers Stopped, as does every call after; closing again
    // does nothing.
    readonly close: () => void;
}

// What may end a connection before its peer does: the caller's stop, which answers Stopped, and a deadline over a
// whole conversation, which answers TimedOut. A read's own timeout is the read's, and ends only it.
export interface SocketConnectionLimitsInterface {
    readonly stop?: AbortSignal | undefined;
    readonly deadline?: AbortSignal | undefined;
}

// A connection, and a promise that settles with the failure the first limit to end it made, for a caller that waits
// on something other than the connection to stop waiting when it ends.
export interface SocketConnectionOpenedInterface {
    readonly connection: SocketConnectionInterface;
    readonly limitReached: Promise<SocketFailureInterface>;
}

/*
 * How many bytes a connection holds unread before it stops taking more from the system, so a peer that writes faster
 * than its reader reads waits in the system's buffers rather than in this process's memory. A read that waits for more
 * takes more whatever is held, so a frame larger than this still arrives whole.
 */
const heldBytesMost = 1_048_576;

// The largest length four bytes can say.
const lengthPrefixMost = 0xff_ff_ff_ff;

const lineFeed = 0x0a;
const carriageReturn = 0x0d;

// Refuses a count or a bound that isn't a whole number no less than zero, the caller's defect.
function refuseUnlessCount(value: number, name: string): void {
    if(!Number.isSafeInteger(value) || value < 0) {
        throw new RangeError(`${name} must be a whole number no less than zero, not ${String(value)}`);
    }
}

// Refuses a timeout that isn't a finite number no less than zero, the caller's defect.
export function refuseUnlessSocketTimeout(timeoutInMilliseconds: number | undefined): void {
    if(timeoutInMilliseconds !== undefined && (!Number.isFinite(timeoutInMilliseconds) || timeoutInMilliseconds < 0)) {
        throw new RangeError(
            `timeoutInMilliseconds must be a finite number no less than zero, not ${String(timeoutInMilliseconds)}`,
        );
    }
}

// One end of a socket as Node says it, an IPv4-mapped IPv6 address as the IPv4 address it stands for, or undefined
// when Node says none, as over a Unix socket.
function networkAddressOf(
    address: string | undefined,
    port: number | undefined,
): SocketNetworkAddressInterface | undefined {
    if(address === undefined || port === undefined) {
        return undefined;
    }
    const mappedIpV4 = /^::ffff:(?<ipV4>[0-9.]+)$/iu.exec(address)?.groups?.ipV4;
    return { host: mappedIpV4 !== undefined && isIpV4Address(mappedIpV4) ? mappedIpV4 : address, port };
}

// The four bytes that say a length, in the byte order given.
function lengthPrefix(length: number, byteOrder: SocketByteOrderType): Uint8Array<ArrayBuffer> {
    const prefix = new Uint8Array(4);
    new DataView(prefix.buffer).setUint32(0, length, byteOrder === 'LittleEndian');
    return prefix;
}

/*
 * Opens a connection over a socket Node has connected or accepted, its 'connect' already heard. addressWords names the
 * other end in every failure's message. From here the connection owns the socket: every listener a socket needs is
 * added here, and the socket is destroyed when the connection fails or is closed.
 */
export function openSocketConnection(
    socket: NodeNet.Socket,
    addressWords: string,
    limits: SocketConnectionLimitsInterface,
): SocketConnectionOpenedInterface {
    // The bytes arrived and not yet read, in the order they came, and how many there are.
    const held: Uint8Array[] = [];
    let heldByteCount = 0;
    // How many of the held bytes, from the first, a line's read has already looked through for a line feed.
    let searchedByteCount = 0;
    let peerEnded = false;
    // The failure that ended the connection, kept for every call after it.
    let failure: SocketFailureInterface | undefined;
    // Wakes the one read waiting for more, when anything changes.
    let wakeReader: (() => void) | undefined;
    let reading = false;
    const limitReached = Promise.withResolvers<SocketFailureInterface>();

    function wake(): void {
        const waking = wakeReader;
        wakeReader = undefined;
        waking?.();
    }

    // Takes more from the system when what is held has room, or a read waits for more.
    function takeMoreWhenRoom(): void {
        if(socket.isPaused() && (heldByteCount < heldBytesMost || wakeReader !== undefined)) {
            socket.resume();
        }
    }

    // Ends the connection with a failure of this side's, which every call answers from then on: the held bytes are let
    // go, since a stop, a deadline or a frame too large leaves them no frame to belong to.
    function failWith(ending: SocketFailureInterface): SocketFailureInterface {
        failure ??= ending;
        held.length = 0;
        heldByteCount = 0;
        searchedByteCount = 0;
        socket.destroy();
        wake();
        return failure;
    }

    const stopped = function(): void {
        limitReached.resolve(failWith(socketFailure('Stopped', `the connection to ${addressWords} was stopped`)));
    };
    const timedOut = function(): void {
        limitReached.resolve(failWith(socketFailure('TimedOut', `${addressWords} didn't finish in time`)));
    };

    socket.on('data', function(piece: Uint8Array) {
        held.push(piece);
        heldByteCount += piece.length;
        if(heldByteCount >= heldBytesMost && wakeReader === undefined) {
            socket.pause();
        }
        wake();
    });
    socket.on('end', function() {
        peerEnded = true;
        wake();
    });
    socket.on('error', function(error: unknown) {
        // A failure of the peer's or the network's keeps what is held, so complete frames that came before it are read.
        failure ??= socketFailureOfError(error, `the connection to ${addressWords} failed`);
        wake();
    });
    socket.on('close', function() {
        peerEnded = true;
        limits.stop?.removeEventListener('abort', stopped);
        limits.deadline?.removeEventListener('abort', timedOut);
        wake();
    });
    if(limits.stop?.aborted === true) {
        stopped();
    }
    else if(limits.deadline?.aborted === true) {
        timedOut();
    }
    else {
        limits.stop?.addEventListener('abort', stopped, { once: true });
        limits.deadline?.addEventListener('abort', timedOut, { once: true });
    }

    // The first count held bytes, copied whole, without taking them.
    function peekHeld(count: number): Uint8Array<ArrayBuffer> {
        const peeked = new Uint8Array(count);
        let filled = 0;
        for(const piece of held) {
            if(filled === count) {
                break;
            }
            const part = piece.subarray(0, count - filled);
            peeked.set(part, filled);
            filled += part.length;
        }
        return peeked;
    }

    // Takes the first count held bytes, which the caller has made sure are held.
    function takeHeld(count: number): Uint8Array<ArrayBuffer> {
        const parts: Uint8Array[] = [];
        let left = count;
        while(left > 0) {
            const first = held[0];
            if(first === undefined) {
                throw new BugError(
                    `took ${String(count)} bytes from the connection to ${addressWords}, more than held`,
                );
            }
            if(first.length <= left) {
                parts.push(first);
                held.shift();
                left -= first.length;
            }
            else {
                parts.push(first.subarray(0, left));
                held[0] = first.subarray(left);
                left = 0;
            }
        }
        heldByteCount -= count;
        searchedByteCount = Math.max(0, searchedByteCount - count);
        takeMoreWhenRoom();
        return concatenateBytes(parts);
    }

    // Where the first line feed among the held bytes is, counted from the first, or undefined; it looks only through
    // bytes no earlier look has, so a long line arriving in many pieces is searched once.
    function heldLineFeedIndex(): number | undefined {
        let offset = 0;
        for(const piece of held) {
            const from = Math.max(0, searchedByteCount - offset);
            if(from < piece.length) {
                const index = piece.indexOf(lineFeed, from);
                if(index !== -1) {
                    return offset + index;
                }
            }
            offset += piece.length;
        }
        searchedByteCount = heldByteCount;
        return undefined;
    }

    /*
     * Waits until take finds a frame among the held bytes, and answers it, or the end, or the failure. take is asked
     * again each time something arrives, told whether the peer has ended; it answers the frame's bytes, a failure of
     * the frame's own (TooLarge), or undefined to wait for more. The peer ending with bytes held that make no frame
     * answers Interrupted. The read's own timeout passing answers TimedOut with the held bytes kept.
     */
    async function waitFor(
        take: (peerHasEnded: boolean) => Uint8Array<ArrayBuffer> | SocketFailureInterface | undefined,
        options: SocketReadOptionsInterface,
    ): Promise<Uint8Array<ArrayBuffer> | 'Ended' | SocketFailureInterface> {
        refuseUnlessSocketTimeout(options.timeoutInMilliseconds);
        if(reading) {
            throw new BugError(
                `a read on the connection to ${addressWords} began while another waited; read one frame at a time`,
            );
        }
        reading = true;
        let readTimedOut = false;
        const readTimer =
            options.timeoutInMilliseconds === undefined
                ? undefined
                : currentClock().schedule(function() {
                      readTimedOut = true;
                      wake();
                  }, options.timeoutInMilliseconds);
        try {
            while(true) {
                const taken = take(peerEnded);
                if(taken instanceof Uint8Array) {
                    return taken;
                }
                if(taken !== undefined) {
                    return failWith(taken);
                }
                if(failure !== undefined) {
                    return failure;
                }
                if(peerEnded) {
                    if(heldByteCount === 0) {
                        return 'Ended';
                    }
                    return failWith(
                        socketFailure(
                            'Interrupted',
                            `the connection to ${addressWords} ended in the middle of a frame, ` +
                                `${String(heldByteCount)} bytes into it`,
                        ),
                    );
                }
                if(readTimedOut) {
                    // Not the connection's failure, so it is answered without being kept, and nothing held is let go.
                    return socketFailure(
                        'TimedOut',
                        `${addressWords} didn't send what the read waited for in ${String(options.timeoutInMilliseconds)} ms`,
                    );
                }
                await new Promise<void>(function(resolve) {
                    wakeReader = resolve;
                    takeMoreWhenRoom();
                });
            }
        }
        finally {
            readTimer?.cancel();
            reading = false;
        }
    }

    // A wait's answer as a read of bytes answers it.
    function bytesResult(
        waited: Uint8Array<ArrayBuffer> | 'Ended' | SocketFailureInterface,
    ): SocketBytesReadResultType {
        if(waited === 'Ended') {
            return { outcome: 'Success', ended: true };
        }
        if(waited instanceof Uint8Array) {
            return { outcome: 'Success', ended: false, bytes: waited };
        }
        return waited;
    }

    async function readLine(options: SocketLineReadOptionsInterface = {}): Promise<SocketLineReadResultType> {
        if(options.maximumBytes !== undefined) {
            refuseUnlessCount(options.maximumBytes, 'maximumBytes');
        }
        const waited = await waitFor(function(peerHasEnded) {
            const index = heldLineFeedIndex();
            // The bytes before the line feed, or all those held while none has come.
            if(options.maximumBytes !== undefined && (index ?? heldByteCount) > options.maximumBytes) {
                return socketFailure(
                    'TooLarge',
                    `${addressWords} sent a line longer than the ${String(options.maximumBytes)} bytes allowed`,
                );
            }
            if(index !== undefined) {
                return takeHeld(index + 1);
            }
            return peerHasEnded && heldByteCount > 0 ? takeHeld(heldByteCount) : undefined;
        }, options);
        if(waited === 'Ended') {
            return { outcome: 'Success', ended: true };
        }
        if(!(waited instanceof Uint8Array)) {
            return waited;
        }
        // The line is decoded whole, so a character whose bytes arrived in two pieces reads as one.
        let end = waited.length;
        if(waited[end - 1] === lineFeed) {
            end--;
            if(waited[end - 1] === carriageReturn) {
                end--;
            }
        }
        return { outcome: 'Success', ended: false, line: bytesToUtf8(waited, 0, end) };
    }

    // Writes bytes or text, answering once the system has taken them, or the failure the write met.
    function writeContent(content: string | Uint8Array): Promise<SocketResultType> {
        if(failure !== undefined) {
            return Promise.resolve(failure);
        }
        return new Promise(function(resolve) {
            socket.write(content, function(error) {
                if(error === null || error === undefined) {
                    resolve({ outcome: 'Success' });
                    return;
                }
                // A connection already failed says why with its own failure, as a stop or a reset, rather than the
                // write's "destroyed".
                resolve(failure ?? failWith(socketFailureOfError(error, `cannot write to ${addressWords}`)));
            });
        });
    }

    const connection: SocketConnectionInterface = {
        // Read once here, while the socket is open, since Node says neither end once it has closed.
        localAddress: networkAddressOf(socket.localAddress, socket.localPort),
        remoteAddress: networkAddressOf(socket.remoteAddress, socket.remotePort),
        read: async function(options = {}) {
            return bytesResult(
                await waitFor(function() {
                    return heldByteCount > 0 ? takeHeld(heldByteCount) : undefined;
                }, options),
            );
        },
        readBytes: async function(count, options = {}) {
            refuseUnlessCount(count, 'count');
            return bytesResult(
                await waitFor(function() {
                    return heldByteCount >= count ? takeHeld(count) : undefined;
                }, options),
            );
        },
        readLengthPrefixed: async function(options) {
            if(options.maximumBytes !== undefined) {
                refuseUnlessCount(options.maximumBytes, 'maximumBytes');
            }
            return bytesResult(
                await waitFor(function() {
                    if(heldByteCount < 4) {
                        return undefined;
                    }
                    const length = new DataView(peekHeld(4).buffer).getUint32(0, options.byteOrder === 'LittleEndian');
                    if(options.maximumBytes !== undefined && length > options.maximumBytes) {
                        return socketFailure(
                            'TooLarge',
                            `${addressWords} sent a frame of ${String(length)} bytes, more than the ` +
                                `${String(options.maximumBytes)} allowed`,
                        );
                    }
                    if(heldByteCount < 4 + length) {
                        return undefined;
                    }
                    takeHeld(4);
                    return takeHeld(length);
                }, options),
            );
        },
        readLine,
        readJsonLine: async function<ValueType>(
            isValue: CheckableType<ValueType>,
            options: SocketLineReadOptionsInterface = {},
        ): Promise<SocketJsonLineReadResultType<ValueType>> {
            const read = await readLine(options);
            if(read.outcome === 'Failure' || read.ended) {
                return read;
            }
            const parsed = decodeJson(read.line, `a line from ${addressWords}`);
            if(parsed.outcome === 'Invalid') {
                return socketFailure('Invalid', `${addressWords} sent a line that is not JSON`, { text: read.line });
            }
            if(!guardFromCheckable(isValue)(parsed.value)) {
                return socketFailure('Invalid', `${addressWords} sent a line that is not the shape asked for`, {
                    text: read.line,
                });
            }
            return { outcome: 'Success', ended: false, value: parsed.value };
        },
        write: writeContent,
        writeLengthPrefixed: function(bytes, options) {
            if(bytes.length > lengthPrefixMost) {
                throw new RangeError(
                    `a frame of ${String(bytes.length)} bytes is longer than four bytes can say, ${String(lengthPrefixMost)}`,
                );
            }
            return writeContent(concatenateBytes([lengthPrefix(bytes.length, options.byteOrder), bytes]));
        },
        writeJsonLine: function(value) {
            const text: unknown = encodeJson(value);
            if(typeof text !== 'string') {
                throw new TypeError(`writeJsonLine was given ${typeof value}, which JSON can't hold`);
            }
            return writeContent(`${text}\n`);
        },
        endWriting: function() {
            if(failure !== undefined) {
                return Promise.resolve(failure);
            }
            return new Promise(function(resolve) {
                socket.end(function() {
                    resolve(failure ?? { outcome: 'Success' });
                });
            });
        },
        close: function() {
            failWith(socketFailure('Stopped', `the connection to ${addressWords} was closed`));
        },
    };
    return { connection, limitReached: limitReached.promise };
}
