/*
 * Connecting to a socket and serving one, by the path of a Unix socket or by a host and a port, optionally over TLS,
 * each call answering a value (SocketFailure.ts) rather than an 'error' event a caller must remember to listen for.
 *
 * Node's own calls leave a caller to get the edges right, and the house got them wrong in the same few ways: a socket
 * whose timeout arms only once it has connected, so a dead host held a caller for a minute; a socket left open when
 * a timer gave up on it; a probe with no deadline at all; the same request-and-reply round trip, with its own
 * `settled` flag, written four times. Here connect's timeout covers the connect and the TLS handshake and closes the
 * socket when it passes, converse's covers the whole conversation and closes the connection however it ends, and
 * answers can't be asked without a deadline. Each deadline is timed on the clock in effect (Clock.ts).
 *
 * Sockets are a capability. `Socket` is what code calls: each call asks currentSocket(), the Socket runWithSocket
 * handed the work, or the entered environment's (see environment/Environment.ts), SocketNativeAdapter
 * (SocketNativeAdapter.ts) in Node's, the machine's own, outside every run, so a test can run its work against sockets
 * of its own, as one that reaches loopback alone, without one call site changing. A Socket adapter does only what a
 * world must: open a stream to an address, its TLS handshake and the certificate's chain checked, and listen for the
 * streams others open, each a byte stream (ByteStream.ts) with the ends it joins. What is the same in every world is
 * built here once: the refusals, every timeout, stop and deadline, the pinned certificate's check, converse, answers
 * and waitUntilAnswers, the stale socket file serveAtPath clears and the permissions it sets, the connections a server
 * closes, the reading and framing of a connection (SocketConnection.ts), and the kinds and words a failure is said in.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { delay } from '@nexus/source/coordination/Delay';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { BugError } from '@nexus/source/errors/Bug';
import { reportIfBug } from '@nexus/source/errors/BugReport';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { File } from '@nexus/source/file-system/File';
import type { FileSystemFailureInterface } from '@nexus/source/file-system/FileSystemResult';
import {
    openSocketConnection,
    refuseUnlessSocketTimeout,
    type SocketConnectionInterface,
    type SocketConnectionOpenedInterface,
    type SocketNetworkAddressInterface,
} from '@nexus/source/protocols/SocketConnection';
import {
    type SocketAddressType,
    socketAddressWords,
    socketFailure,
    type SocketFailureInterface,
    socketFailureOfCode,
    type SocketResultType,
} from '@nexus/source/protocols/SocketFailure';
import {
    type SocketTlsHandshakeInterface,
    type SocketTlsOptionsInterface,
    socketTlsTrust,
    socketTlsUntrustedWords,
} from '@nexus/source/protocols/SocketTls';
import type { ByteStreamInterface } from '@nexus/source/streams/ByteStream';
import { StandardError } from '@nexus/source/system/standard-streams/StandardError';
import { Clock, currentClock } from '@nexus/source/time/Clock';

export interface SocketConnectOptionsInterface {
    // How long connecting may take, the TLS handshake included; the socket is closed when it passes. Absent is the
    // system's own limit, which can be more than a minute.
    readonly timeoutInMilliseconds?: number;
    // Stops connecting, or closes the connection once open, when aborted; a read waiting then answers Stopped.
    readonly stop?: AbortSignal;
    // Speaks TLS over the socket: true trusts the system's authorities; the options trust otherwise.
    readonly tls?: true | SocketTlsOptionsInterface;
    /*
     * Sends each write as soon as it is made (`TCP_NODELAY`), rather than holding a small one back until the peer has
     * acknowledged the last, as a protocol of small messages each waiting on an answer needs. Absent is false, the
     * system's way; it means nothing over a Unix socket.
     */
    readonly noDelay?: boolean;
}

export interface SocketConverseOptionsInterface {
    // How long the whole conversation may take, connecting included; when it passes, the conversation's waiting read
    // answers TimedOut and converse answers TimedOut. Absent is no limit of this call's own.
    readonly timeoutInMilliseconds?: number;
    readonly stop?: AbortSignal;
    readonly tls?: true | SocketTlsOptionsInterface;
}

export interface SocketAnswersOptionsInterface {
    // How long to wait for the connection, required, since a probe without a deadline is held as long as a dead host.
    readonly timeoutInMilliseconds: number;
}

export interface SocketWaitUntilAnswersOptionsInterface {
    // How long to keep asking before answering TimedOut.
    readonly timeoutInMilliseconds: number;
    // How long to wait between asks; 50 unless given.
    readonly intervalInMilliseconds?: number;
    readonly stop?: AbortSignal;
}

export interface SocketServeOptionsInterface {
    /*
     * Where a server writes what it has no caller to tell: a connection handler's throw, and a failure to accept a
     * connection, as too many files open. Standard error in effect unless given, as a server's log reads it.
     */
    readonly writeFailure?: (text: string) => void;
    // Sends each write on every connection accepted as soon as it is made (`TCP_NODELAY`), as connect's noDelay does;
    // it means nothing at a path.
    readonly noDelay?: boolean;
}

export interface SocketServeAtPathOptionsInterface extends SocketServeOptionsInterface {
    // The socket file's permissions, set as soon as it exists, as 0o600 lets only this user connect.
    readonly permissions?: number;
}

// A server listening, closed by whoever started it.
export interface SocketServerInterface {
    /*
     * Stops taking connections, closes each connection still open, so a read waiting on one answers Stopped, and
     * answers once the server has closed. A server at a path removes its socket file. Closing again answers the same.
     */
    readonly close: () => Promise<void>;
}

// A server listening on a port, which says the port it took, as one asked for port 0 needs.
export interface SocketPortServerInterface extends SocketServerInterface {
    readonly port: number;
}

// Called with each connection a server accepts, which it owns and closes when done. What it throws closes the
// connection and is written where the server's writeFailure says, a bug with its stack, since a server has no caller
// to throw to.
export type SocketEachConnectionType = (connection: SocketConnectionInterface) => void | Promise<void>;

export type SocketConnectResultType = SocketResultType<{ readonly connection: SocketConnectionInterface }>;

/*
 * What a world says when a call fails: its own name for why, as `POSIX` and its TLS library spell it (`ECONNREFUSED`,
 * `DEPTH_ZERO_SELF_SIGNED_CERT`), which Socket reads into a kind, or undefined when it gave none, and its own words for
 * it, said only then.
 */
export interface SocketAdapterFailureInterface {
    readonly outcome: 'Failure';
    readonly code: string | undefined;
    readonly message: string;
}

// A world's answer to a call: a success carrying the call's own fields, or the world's failure.
export type SocketAdapterResultType<Fields extends object = object> =
    ({ readonly outcome: 'Success' } & Fields) | SocketAdapterFailureInterface;

/*
 * A stream a world opened or accepted, which Socket owns from then on: its bytes both ways, as the house's byte
 * stream, and what only a socket has. Its closed settles once its reading has ended, at the peer's end even while this
 * side still writes, as a peer that ends its request by ending its writing still hears the answer.
 */
export interface SocketAdapterStreamInterface extends ByteStreamInterface {
    // Where this end is, as the world bound it, read while the stream was open; undefined over a Unix socket.
    readonly localAddress: SocketNetworkAddressInterface | undefined;
    // Where the peer is, read while the stream was open; undefined over a Unix socket.
    readonly remoteAddress: SocketNetworkAddressInterface | undefined;
    // The SHA-256 fingerprint of the certificate the server showed in the handshake, in hexadecimal, its pairs
    // separated by colons or not; undefined without TLS.
    readonly peerCertificateSha256: string | undefined;
    // Closes the stream both ways at once, letting go whatever is unread or unwritten. Closing again does nothing.
    readonly destroy: () => void;
}

export interface SocketAdapterOpenOptionsInterface {
    // Speaks TLS over the stream, the handshake done and the certificate checked as told before open answers; undefined
    // is plain.
    readonly tls: SocketTlsHandshakeInterface | undefined;
    // Sends each write as soon as it is made (`TCP_NODELAY`); nothing over a Unix socket.
    readonly noDelay: boolean;
    // Aborted when Socket has given up on the open, at a timeout or a stop it has already answered: the world stops
    // connecting and closes whatever it opened.
    readonly signal: AbortSignal;
}

export interface SocketAdapterListenOptionsInterface {
    // Sends each write on every stream accepted as soon as it is made (`TCP_NODELAY`); nothing at a path.
    readonly noDelay: boolean;
}

// How a world tells Socket what happens to a listener it has opened, each as it comes, from the listen until it closes.
export interface SocketAdapterHearingInterface {
    // Each stream a peer opens, half open, so its reading can end while this side still writes.
    readonly eachStream: (stream: SocketAdapterStreamInterface) => void;
    // A failure to accept a stream, as too many files open, which leaves the listener listening.
    readonly onFailure: (failure: SocketAdapterFailureInterface) => void;
}

// A listener a world has opened, which Socket owns from the listen until it closes it.
export interface SocketAdapterListenerInterface {
    // The address and port bound, the port taken when 0 was asked for; undefined at a path.
    readonly address: SocketNetworkAddressInterface | undefined;
    /*
     * Stops taking streams, and answers once every stream it accepted has closed, which Socket closes as it calls this.
     * At a path, the world removes the socket file. Socket calls it once.
     */
    readonly close: () => Promise<void>;
}

/*
 * What a world provides for sockets: a stream opened to an address, and a listener handing over each stream a peer
 * opens, or the world's own name for why not, as `ECONNREFUSED`. It answers what the world said and nothing more; the
 * refusals, the deadlines and stops, the pin, the connection's reading and framing, the servers' connections and the
 * words a failure is said in are Socket's own, the same in every world. A world that can't honor a TLS handshake as
 * told, as one that takes no private authority, answers a failure rather than trusting less. A bad argument is still a
 * bug, and a world throws it.
 */
export interface SocketAdapterInterface {
    readonly open: (
        address: SocketAddressType,
        options: SocketAdapterOpenOptionsInterface,
    ) => Promise<SocketAdapterResultType<{ readonly stream: SocketAdapterStreamInterface }>>;
    readonly listen: (
        address: SocketAddressType,
        options: SocketAdapterListenOptionsInterface,
        hearing: SocketAdapterHearingInterface,
    ) => Promise<SocketAdapterResultType<{ readonly listener: SocketAdapterListenerInterface }>>;
}

const sockets = defineCapability<SocketAdapterInterface>('Socket', function(environment) {
    return environment.socket;
});

// The Socket this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentSocket(): SocketAdapterInterface {
    return sockets.currentAdapter();
}

// Runs work, and everything it awaits or schedules, against socket, answering what work answers.
export function runWithSocket<Result>(socket: SocketAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ socket }, work);
}

// How long serveAtPath waits on a socket file already there before calling it a crashed server's. A live server's
// listening socket accepts at once, from the system's backlog, so a second is generous.
const staleSocketProbeInMilliseconds = 1_000;

const defaultWaitIntervalInMilliseconds = 50;

// The loopback host serveOnLoopback listens on.
const loopbackHost = '127.0.0.1';

// Where a server writes what it has no caller to tell, unless its options say otherwise.
function writeFailureToStandardError(text: string): void {
    StandardError.writeLine(text);
}

// Refuses a port that isn't a whole number from lowest to 65535, the caller's defect.
function refuseUnlessPort(port: number, lowest: 0 | 1): void {
    if(!Number.isSafeInteger(port) || port < lowest || port > 65_535) {
        throw new RangeError(`port must be a whole number from ${String(lowest)} to 65535, not ${String(port)}`);
    }
}

// Refuses an address with an empty path or host, or a port no socket can connect to, the caller's defect.
function refuseUnlessConnectable(address: SocketAddressType): void {
    if('path' in address) {
        if(address.path === '') {
            throw new TypeError('a socket path must not be empty');
        }
        return;
    }
    if(address.host === '') {
        throw new TypeError('a socket host must not be empty');
    }
    refuseUnlessPort(address.port, 1);
}

/*
 * Connects as connect does, under a deadline as well when converse gives one, which answers TimedOut, and answers the
 * connection with the promise of the limit that ends it. The first of the world's answer, the timeout, the stop and
 * the deadline is the answer; a world still connecting when a limit comes first is told to stop, and a stream it
 * hands over after is closed.
 */
async function connectWithin(
    address: SocketAddressType,
    options: SocketConnectOptionsInterface,
    deadline: AbortSignal | undefined,
): Promise<SocketResultType<SocketConnectionOpenedInterface>> {
    refuseUnlessConnectable(address);
    refuseUnlessSocketTimeout(options.timeoutInMilliseconds);
    const trust = options.tls === undefined ? undefined : socketTlsTrust(options.tls === true ? {} : options.tls);
    const addressWords = socketAddressWords(address);
    const stoppedFailure = socketFailure('Stopped', `connecting to ${addressWords} was stopped`);
    const deadlineFailure = socketFailure('TimedOut', `cannot connect to ${addressWords} in time`);
    if(options.stop?.aborted === true) {
        return stoppedFailure;
    }
    if(deadline?.aborted === true) {
        return deadlineFailure;
    }
    const limit = Promise.withResolvers<SocketFailureInterface>();
    function stopped(): void {
        limit.resolve(stoppedFailure);
    }
    function timedOut(): void {
        limit.resolve(deadlineFailure);
    }
    options.stop?.addEventListener('abort', stopped, { once: true });
    deadline?.addEventListener('abort', timedOut, { once: true });
    // Timed on the clock in effect in the caller's work, which this runs in.
    const timer =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : currentClock().schedule(function() {
                  limit.resolve(
                      socketFailure(
                          'TimedOut',
                          `cannot connect to ${addressWords} in ${String(options.timeoutInMilliseconds)} ms`,
                      ),
                  );
              }, options.timeoutInMilliseconds);
    const givingUp = new AbortController();
    const opening = currentSocket().open(address, {
        tls: trust,
        noDelay: options.noDelay === true,
        signal: givingUp.signal,
    });
    try {
        const first = await Promise.race([
            opening.then(function(opened) {
                return { opened };
            }),
            limit.promise.then(function(limited) {
                return { limited };
            }),
        ]);
        if('limited' in first) {
            givingUp.abort();
            void opening.then(function(opened) {
                if(opened.outcome === 'Success') {
                    opened.stream.destroy();
                }
            });
            return first.limited;
        }
        if(first.opened.outcome === 'Failure') {
            return socketFailureOfCode(first.opened.code, `cannot connect to ${addressWords}`, first.opened.message);
        }
        const untrustedWords =
            trust === undefined ? undefined : socketTlsUntrustedWords(trust, first.opened.stream.peerCertificateSha256);
        if(untrustedWords !== undefined) {
            first.opened.stream.destroy();
            return socketFailure('Untrusted', `cannot connect to ${addressWords}: ${untrustedWords}`);
        }
        return {
            outcome: 'Success',
            ...openSocketConnection(first.opened.stream, addressWords, { stop: options.stop, deadline }),
        };
    }
    finally {
        timer?.cancel();
        options.stop?.removeEventListener('abort', stopped);
        deadline?.removeEventListener('abort', timedOut);
    }
}

async function socketConnect(
    address: SocketAddressType,
    options: SocketConnectOptionsInterface = {},
): Promise<SocketConnectResultType> {
    const connected = await connectWithin(address, options, undefined);
    return connected.outcome === 'Failure' ? connected : { outcome: 'Success', connection: connected.connection };
}

async function socketConverse<Answer>(
    address: SocketAddressType,
    conversation: (connection: SocketConnectionInterface) => Promise<Answer>,
    options: SocketConverseOptionsInterface = {},
): Promise<Answer | SocketFailureInterface> {
    refuseUnlessSocketTimeout(options.timeoutInMilliseconds);
    // The deadline is a signal of this call's own, its timer cancelled however the conversation ends, so a
    // conversation that finishes in time leaves nothing behind.
    const deadline = new AbortController();
    const timer =
        options.timeoutInMilliseconds === undefined
            ? undefined
            : Clock.schedule(function() {
                  deadline.abort();
              }, options.timeoutInMilliseconds);
    try {
        const connected = await connectWithin(
            address,
            {
                ...(options.stop === undefined ? {} : { stop: options.stop }),
                ...(options.tls === undefined ? {} : { tls: options.tls }),
            },
            deadline.signal,
        );
        if(connected.outcome === 'Failure') {
            return connected;
        }
        try {
            // The race ends the wait at the deadline or the stop even for a conversation waiting on something
            // other than the connection, whose reads answer the same failure.
            return await Promise.race([conversation(connected.connection), connected.limitReached]);
        }
        finally {
            connected.connection.close();
        }
    }
    finally {
        timer?.cancel();
    }
}

async function socketAnswers(address: SocketAddressType, options: SocketAnswersOptionsInterface): Promise<boolean> {
    const connected = await connectWithin(address, { timeoutInMilliseconds: options.timeoutInMilliseconds }, undefined);
    if(connected.outcome === 'Failure') {
        return false;
    }
    connected.connection.close();
    return true;
}

async function socketWaitUntilAnswers(
    address: SocketAddressType,
    options: SocketWaitUntilAnswersOptionsInterface,
): Promise<SocketResultType> {
    refuseUnlessSocketTimeout(options.timeoutInMilliseconds);
    const intervalInMilliseconds = options.intervalInMilliseconds ?? defaultWaitIntervalInMilliseconds;
    const addressWords = socketAddressWords(address);
    // The deadline is read and waited on from one clock, the one in effect, so a manual clock moves both. It is read
    // on elapsed time, so the machine setting its clock neither ends the wait early nor holds it open.
    const clock = currentClock();
    const deadlineInMilliseconds = clock.elapsedInMilliseconds() + options.timeoutInMilliseconds;
    while(true) {
        if(options.stop?.aborted === true) {
            return socketFailure('Stopped', `waiting for ${addressWords} to answer was stopped`);
        }
        // Read before asking, so an ask that itself runs to the deadline still has its answer heard.
        const isLastAsk = clock.elapsedInMilliseconds() >= deadlineInMilliseconds;
        const answered = await socketAnswers(address, {
            timeoutInMilliseconds: Math.max(1, deadlineInMilliseconds - clock.elapsedInMilliseconds()),
        });
        if(answered) {
            return { outcome: 'Success' };
        }
        if(isLastAsk) {
            return socketFailure(
                'TimedOut',
                `nothing answered at ${addressWords} in ${String(options.timeoutInMilliseconds)} ms`,
            );
        }
        await delay(
            Math.min(intervalInMilliseconds, Math.max(0, deadlineInMilliseconds - clock.elapsedInMilliseconds())),
            clock,
        );
    }
}

/*
 * Listens where address says, through the Socket in effect, handing each connection accepted to eachConnection, and
 * answers the listener and the server's close once it listens, or why it couldn't. The connections still open are
 * kept, so close can close them.
 */
async function listen(
    address: SocketAddressType,
    eachConnection: SocketEachConnectionType,
    options: SocketServeOptionsInterface,
): Promise<
    SocketResultType<{ readonly listener: SocketAdapterListenerInterface; readonly close: () => Promise<void> }>
> {
    const askedWords = socketAddressWords(address);
    // How the server is named in what it says: as asked, until it listens on the port it took.
    let addressWords = askedWords;
    const writeFailure = options.writeFailure ?? writeFailureToStandardError;
    const connections = new Set<SocketConnectionInterface>();
    let closing: Promise<void> | undefined;

    async function serveOne(connection: SocketConnectionInterface): Promise<void> {
        try {
            await eachConnection(connection);
        }
        catch(error) {
            // A handler's throw has no caller to go to: a bug is written with its stack, anything else in a line.
            if(!reportIfBug(error, `serving a connection at ${addressWords}`, writeFailure)) {
                writeFailure(`serving a connection at ${addressWords} failed: ${errorMessage(error)}`);
            }
            connection.close();
        }
    }

    const listened = await currentSocket().listen(
        address,
        { noDelay: options.noDelay ?? false },
        {
            eachStream: function(stream) {
                // A stream accepted as the server closes is no one's to serve.
                if(closing !== undefined) {
                    stream.destroy();
                    return;
                }
                const peerWords =
                    stream.remoteAddress === undefined
                        ? `a client of ${addressWords}`
                        : socketAddressWords(stream.remoteAddress);
                const opened = openSocketConnection(stream, peerWords, {});
                connections.add(opened.connection);
                void opened.finished.then(function() {
                    connections.delete(opened.connection);
                });
                void serveOne(opened.connection);
            },
            // A listening server has no caller to tell.
            onFailure: function(failure) {
                writeFailure(
                    socketFailureOfCode(failure.code, `the server at ${addressWords} failed`, failure.message).message,
                );
            },
        },
    );
    if(listened.outcome === 'Failure') {
        return socketFailureOfCode(listened.code, `cannot serve ${askedWords}`, listened.message);
    }
    if(listened.listener.address !== undefined) {
        addressWords = socketAddressWords(listened.listener.address);
    }
    const close = function(): Promise<void> {
        closing ??= (async function() {
            const listenerClosed = listened.listener.close();
            for(const connection of connections) {
                connection.close();
            }
            await listenerClosed;
        })();
        return closing;
    };
    return { outcome: 'Success', listener: listened.listener, close };
}

// The failure a file system failure met while serving at a path means, in the file system's own words.
function serveFailureOfFile(fileFailure: FileSystemFailureInterface): SocketFailureInterface {
    const failure =
        fileFailure.failure === 'AccessDenied' ||
        fileFailure.failure === 'NotPermitted' ||
        fileFailure.failure === 'NotFound'
            ? fileFailure.failure
            : 'Other';
    return socketFailure(failure, fileFailure.message, { code: fileFailure.code });
}

async function socketServeAtPath(
    path: string,
    eachConnection: SocketEachConnectionType,
    options: SocketServeAtPathOptionsInterface = {},
): Promise<SocketResultType<{ readonly server: SocketServerInterface }>> {
    if(path === '') {
        throw new TypeError('a socket path to serve must not be empty');
    }
    if(
        options.permissions !== undefined &&
        (!Number.isSafeInteger(options.permissions) || options.permissions < 0 || options.permissions > 0o777)
    ) {
        throw new RangeError(`permissions must be a mode from 0 to 0o777, not ${String(options.permissions)}`);
    }
    const there = File.status(path, { followSymbolicLinks: false });
    if(there.outcome === 'Success') {
        if(there.type !== 'Socket') {
            return socketFailure('NotSocket', `cannot serve ${path}: something other than a socket is there`);
        }
        if(await socketAnswers({ path }, { timeoutInMilliseconds: staleSocketProbeInMilliseconds })) {
            return socketFailure('InUse', `cannot serve ${path}: a server already answers there`);
        }
        const removed = File.remove(path);
        if(removed.outcome === 'Failure') {
            return serveFailureOfFile(removed);
        }
    }
    else if(there.failure !== 'NotFound') {
        return serveFailureOfFile(there);
    }
    // Another server that clears the same stale file and listens first makes this listen fail InUse.
    const listened = await listen({ path }, eachConnection, options);
    if(listened.outcome === 'Failure') {
        return listened;
    }
    /*
     * The file is made with the process's umask, which under the usual 022 leaves no one else able to write to it,
     * and so to connect, before the permissions asked for are set here. The world removes the file when the server
     * closes.
     */
    if(options.permissions !== undefined) {
        const permitted = File.setPermissions(path, options.permissions);
        if(permitted.outcome === 'Failure') {
            await listened.close();
            return serveFailureOfFile(permitted);
        }
    }
    return { outcome: 'Success', server: { close: listened.close } };
}

async function socketServeOnPort(
    address: { readonly host: string; readonly port: number },
    eachConnection: SocketEachConnectionType,
    options: SocketServeOptionsInterface = {},
): Promise<SocketResultType<{ readonly server: SocketPortServerInterface }>> {
    if(address.host === '') {
        throw new TypeError('a host to serve on must not be empty');
    }
    refuseUnlessPort(address.port, 0);
    const listened = await listen({ host: address.host, port: address.port }, eachConnection, options);
    if(listened.outcome === 'Failure') {
        return listened;
    }
    if(listened.listener.address === undefined) {
        await listened.close();
        throw new BugError(`the server on ${socketAddressWords(address)} listens on no port`);
    }
    return { outcome: 'Success', server: { port: listened.listener.address.port, close: listened.close } };
}

// Socket as callers reach it: each call built over the Socket in effect.
export interface SocketInterface {
    /**
     * Connects to the socket at a path, or at a host and a port, answering the connection once it is open and, over
     * TLS, once the server's certificate is trusted.
     *
     * @example
     * const connected = await Socket.connect({ path: hubSocketPath }, { timeoutInMilliseconds: 1_000 });
     * if(connected.outcome === 'Failure') return { kind: 'Cold', why: connected.message };
     */
    readonly connect: (
        address: SocketAddressType,
        options?: SocketConnectOptionsInterface,
    ) => Promise<SocketConnectResultType>;
    /**
     * Connects, holds one conversation, and closes the connection however it ends: the conversation's answer, or why
     * connecting failed, or TimedOut when the whole took longer than allowed. What the conversation throws goes on up,
     * once the connection is closed.
     *
     * @example
     * const answer = await Socket.converse({ path: servicesSocketPath }, async function(connection) {
     *     await connection.writeLengthPrefixed(request, { byteOrder: 'LittleEndian' });
     *     return connection.readLengthPrefixed({ byteOrder: 'LittleEndian', maximumBytes: 16_777_216 });
     * }, { timeoutInMilliseconds: 2_000 });
     */
    readonly converse: <Answer>(
        address: SocketAddressType,
        conversation: (connection: SocketConnectionInterface) => Promise<Answer>,
        options?: SocketConverseOptionsInterface,
    ) => Promise<Answer | SocketFailureInterface>;
    /**
     * Whether anything accepts a connection at the address within the time given, the connection closed at once:
     * whether a server is alive behind a socket file, or a port is taken.
     *
     * @example
     * if(await Socket.answers({ path: socketPath }, { timeoutInMilliseconds: 500 })) return;
     */
    readonly answers: (address: SocketAddressType, options: SocketAnswersOptionsInterface) => Promise<boolean>;
    // Asks whether anything answers at the address until something does, as a server just started comes up, answering
    // Success, or TimedOut once the time given has passed.
    readonly waitUntilAnswers: (
        address: SocketAddressType,
        options: SocketWaitUntilAnswersOptionsInterface,
    ) => Promise<SocketResultType>;
    /*
     * Serves a Unix socket at the path, handing each connection to eachConnection. A socket file there that nothing
     * answers at, as a server that crashed leaves, is removed first; one something answers at fails InUse, and
     * anything other than a socket fails NotSocket and is left as it is. The directory above must exist.
     */
    readonly serveAtPath: (
        path: string,
        eachConnection: SocketEachConnectionType,
        options?: SocketServeAtPathOptionsInterface,
    ) => Promise<SocketResultType<{ readonly server: SocketServerInterface }>>;
    /*
     * Serves the port on the host given, its address, as '127.0.0.1' for this machine alone or '0.0.0.0' for every
     * network it is on, which is never assumed; port 0 takes a free port, which the server says.
     */
    readonly serveOnPort: (
        address: { readonly host: string; readonly port: number },
        eachConnection: SocketEachConnectionType,
        options?: SocketServeOptionsInterface,
    ) => Promise<SocketResultType<{ readonly server: SocketPortServerInterface }>>;
    /**
     * Serves a free port on this machine's loopback, 127.0.0.1, that nothing off the machine can reach: what a test
     * starts to talk to.
     *
     * @example
     * const served = requireSuccessOutcome(await Socket.serveOnLoopback(echo));
     * testContext.afterTest(served.server.close);
     */
    readonly serveOnLoopback: (
        eachConnection: SocketEachConnectionType,
        options?: SocketServeOptionsInterface,
    ) => Promise<SocketResultType<{ readonly server: SocketPortServerInterface }>>;
}

// Socket as callers reach it: each call built over the Socket in effect.
export const Socket: SocketInterface = {
    connect: socketConnect,
    converse: socketConverse,
    answers: socketAnswers,
    waitUntilAnswers: socketWaitUntilAnswers,
    serveAtPath: socketServeAtPath,
    serveOnPort: socketServeOnPort,
    serveOnLoopback: function(eachConnection, options = {}) {
        return socketServeOnPort({ host: loopbackHost, port: 0 }, eachConnection, options);
    },
};
