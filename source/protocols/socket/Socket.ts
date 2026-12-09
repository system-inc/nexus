/*
 * Connecting to a socket and serving one, by the path of a Unix socket or by a host and a port, optionally over TLS,
 * each call answering a value (SocketFailure.ts) rather than an 'error' event a caller must remember to listen for.
 *
 * Node's own calls leave a caller to get the edges right, and the house got them wrong in the same few ways: a socket
 * whose timeout arms only once it has connected, so a dead host held a caller for a minute; a socket left open when
 * a timer gave up on it; a probe with no deadline at all; the same request-and-reply round trip, with its own
 * `settled` flag, written four times. Here connect's timeout covers the connect and the TLS handshake and destroys the
 * socket when it passes, converse's covers the whole conversation and closes the connection however it ends, and
 * answers can't be asked without a deadline. Each deadline is timed on the clock in effect (Clock.ts).
 *
 * Sockets are a capability. `Socket` is a door: each call asks currentSocket(), the Socket runWithSocket handed the
 * work, or the entered environment's (see environment/Environment.ts), NativeSocket (NativeSocket.ts) in Node's, the
 * machine's own, outside every run, so a test can run its work against
 * sockets of its own, as one that reaches loopback alone, without one call site changing.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
// The native default, which stays until every entry enters an environment (#4pqzaac).
import { NativeSocket } from '@nexus/source/protocols/socket/NativeSocket';
import type { SocketConnectionInterface } from '@nexus/source/protocols/socket/SocketConnection';
import type {
    SocketAddressType,
    SocketFailureInterface,
    SocketResultType,
} from '@nexus/source/protocols/socket/SocketFailure';
import type { SocketTlsOptionsInterface } from '@nexus/source/protocols/socket/SocketTls';

export interface SocketConnectOptionsInterface {
    // How long connecting may take, the TLS handshake included; the socket is destroyed when it passes. Absent is the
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
     * connection, as too many files open. The console's error stream unless given, as a server's log reads it.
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

const sockets = defineCapability<SocketInterface>(
    'Socket',
    function(environment) {
        return environment.socket;
    },
    // The native default stays until every entry enters an environment (#4pqzaac).
    function() {
        return NativeSocket;
    },
);

// The Socket this work was handed, the innermost when runs are nested, or the entered environment's outside every run.
export function currentSocket(): SocketInterface {
    return sockets.current();
}

// Runs work, and everything it awaits or schedules, against socket, answering what work answers.
export function runWithSocket<Result>(socket: SocketInterface, work: () => Result): Result {
    return runWithEnvironment({ socket }, work);
}

// The door: each call goes to the Socket in effect.
export const Socket: SocketInterface = {
    connect: function(address, options) {
        return currentSocket().connect(address, options);
    },
    converse: function(address, conversation, options) {
        return currentSocket().converse(address, conversation, options);
    },
    answers: function(address, options) {
        return currentSocket().answers(address, options);
    },
    waitUntilAnswers: function(address, options) {
        return currentSocket().waitUntilAnswers(address, options);
    },
    serveAtPath: function(path, eachConnection, options) {
        return currentSocket().serveAtPath(path, eachConnection, options);
    },
    serveOnPort: function(address, eachConnection, options) {
        return currentSocket().serveOnPort(address, eachConnection, options);
    },
    serveOnLoopback: function(eachConnection, options) {
        return currentSocket().serveOnLoopback(eachConnection, options);
    },
};
