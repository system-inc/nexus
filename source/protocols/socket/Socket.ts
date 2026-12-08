/*
 * Connecting to a socket and serving one, by the path of a Unix socket or by a host and a port, optionally over TLS,
 * each call answering a value (SocketFailure.ts) rather than an 'error' event a caller must remember to listen for.
 * `Socket` is a const typed by SocketInterface, so code that talks over sockets can later be handed one rather than
 * import it.
 *
 * Node's own calls leave a caller to get the edges right, and the house got them wrong in the same few ways: a socket
 * whose timeout arms only once it has connected, so a dead host held a caller for a minute; a socket left open when
 * a timer gave up on it; a probe with no deadline at all; the same request-and-reply round trip, with its own
 * `settled` flag, written four times. Here connect's timeout covers the connect and the TLS handshake and destroys the
 * socket when it passes, converse's covers the whole conversation and closes the connection however it ends, and
 * answers can't be asked without a deadline.
 */

// Dependencies - Node
import * as NodeNet from 'node:net';
import * as NodeTls from 'node:tls';

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { BugError, reportIfBug } from '@nexus/source/errors/Bug';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { File } from '@nexus/source/file-system/File';
import type { FileSystemFailureInterface } from '@nexus/source/file-system/FileSystemResult';
import {
    openSocketConnection,
    refuseUnlessSocketTimeout,
    type SocketConnectionInterface,
    type SocketConnectionOpenedInterface,
} from '@nexus/source/protocols/socket/SocketConnection';
import {
    type SocketAddressType,
    socketAddressWords,
    socketFailure,
    type SocketFailureInterface,
    socketFailureOfError,
    type SocketResultType,
} from '@nexus/source/protocols/socket/SocketFailure';

/*
 * How a connection over TLS trusts the server, which it checks before connect answers. With none of the three ways
 * below, the system's authorities are trusted and the certificate must be for the name connected to, as a browser
 * checks it. At most one of the three may be given, since each replaces the default's check of the chain.
 */
export interface SocketTlsOptionsInterface {
    // The name the certificate must be made out to, sent in the handshake too; absent is the host connected to.
    readonly serverName?: string;
    // Authorities, as PEM text, trusted in place of the system's, for a server whose certificate a private one signed.
    readonly certificateAuthorities?: readonly string[];
    /*
     * The SHA-256 fingerprint of the one certificate to accept, in hexadecimal, its pairs separated by colons or not:
     * for a device that signs its own certificate. The fingerprint is the whole trust, so the chain, the name and the
     * dates go unchecked, and any other certificate answers Untrusted.
     */
    readonly pinnedCertificateSha256?: string;
    /*
     * Accepts any certificate, saying why: for a device whose certificate changes and can't be pinned. The connection
     * is encrypted and trusts no one, so the reason is refused empty, as a skipped test's is, for the next reader.
     */
    readonly trustAnyCertificateBecause?: string;
}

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

// How long serveAtPath waits on a socket file already there before calling it a crashed server's. A live server's
// listening socket accepts at once, from the system's backlog, so a second is generous.
const staleSocketProbeInMilliseconds = 1_000;

const defaultWaitIntervalInMilliseconds = 50;

// Where a server writes what it has no caller to tell, unless its options say otherwise.
function writeFailureToConsole(text: string): void {
    console.error(text);
}

// The loopback host serveOnLoopback listens on.
const loopbackHost = '127.0.0.1';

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

// A fingerprint as Node writes one, its pairs in capitals separated by colons, or undefined for text that isn't one.
function fingerprintAsNodeWritesIt(fingerprint: string): string | undefined {
    const hexadecimal = fingerprint.replaceAll(':', '').toUpperCase();
    if(!/^[0-9A-F]{64}$/u.test(hexadecimal)) {
        return undefined;
    }
    return hexadecimal.match(/../gu)?.join(':');
}

// What node:tls is told to trust, for the options given, each refused when it can't mean anything.
function tlsTrustOptions(tls: SocketTlsOptionsInterface): NodeTls.ConnectionOptions {
    const ways = [tls.certificateAuthorities, tls.pinnedCertificateSha256, tls.trustAnyCertificateBecause].filter(
        function(way) {
            return way !== undefined;
        },
    );
    if(ways.length > 1) {
        throw new TypeError(
            'give at most one of certificateAuthorities, pinnedCertificateSha256 and trustAnyCertificateBecause',
        );
    }
    if(tls.trustAnyCertificateBecause !== undefined && tls.trustAnyCertificateBecause.trim() === '') {
        throw new TypeError('trustAnyCertificateBecause says why, so it must not be empty');
    }
    if(
        tls.pinnedCertificateSha256 !== undefined &&
        fingerprintAsNodeWritesIt(tls.pinnedCertificateSha256) === undefined
    ) {
        throw new RangeError(
            `pinnedCertificateSha256 must be 32 bytes in hexadecimal, not '${tls.pinnedCertificateSha256}'`,
        );
    }
    return {
        ...(tls.serverName === undefined ? {} : { servername: tls.serverName }),
        ...(tls.certificateAuthorities === undefined ? {} : { ca: [...tls.certificateAuthorities] }),
        // A pin is checked here once the handshake is done, so node:tls is told to let the chain through to it.
        rejectUnauthorized: tls.pinnedCertificateSha256 === undefined && tls.trustAnyCertificateBecause === undefined,
    };
}

// Connects as connect does, under a deadline as well when converse gives one, which answers TimedOut, and answers the
// connection with the promise of the limit that ends it.
function connectWithin(
    address: SocketAddressType,
    options: SocketConnectOptionsInterface,
    deadline: AbortSignal | undefined,
): Promise<SocketResultType<SocketConnectionOpenedInterface>> {
    refuseUnlessConnectable(address);
    refuseUnlessSocketTimeout(options.timeoutInMilliseconds);
    const tls = options.tls === true ? {} : options.tls;
    const tlsOptions = tls === undefined ? undefined : tlsTrustOptions(tls);
    const addressWords = socketAddressWords(address);
    const stoppedFailure = socketFailure('Stopped', `connecting to ${addressWords} was stopped`);
    if(options.stop?.aborted === true) {
        return Promise.resolve(stoppedFailure);
    }
    const netOptions = 'path' in address ? { path: address.path } : { host: address.host, port: address.port };
    return new Promise(function(resolve) {
        const socket =
            tlsOptions === undefined
                ? NodeNet.createConnection(netOptions)
                : NodeTls.connect({ ...netOptions, ...tlsOptions });
        /*
         * Set on the socket rather than given as connect's option, which tls.connect doesn't pass on: Node holds it
         * until the socket connects, then sets it on the connection, beneath TLS's when there is one.
         */
        if(options.noDelay === true && !('path' in address)) {
            socket.setNoDelay(true);
        }
        const readyEvent = tlsOptions === undefined ? 'connect' : 'secureConnect';
        let timer: ReturnType<typeof setTimeout> | undefined;

        function settle(result: SocketResultType<SocketConnectionOpenedInterface>): void {
            clearTimeout(timer);
            options.stop?.removeEventListener('abort', stopped);
            deadline?.removeEventListener('abort', timedOut);
            socket.off('error', failed);
            socket.off(readyEvent, connected);
            if(result.outcome === 'Failure') {
                socket.on('error', function() {
                    // A socket given up on can still say an error on its way down, heard so that it does not crash
                    // this process, since the failure is answered already.
                });
                socket.destroy();
            }
            resolve(result);
        }
        function failed(error: unknown): void {
            settle(socketFailureOfError(error, `cannot connect to ${addressWords}`));
        }
        function stopped(): void {
            settle(stoppedFailure);
        }
        function timedOut(): void {
            settle(socketFailure('TimedOut', `cannot connect to ${addressWords} in time`));
        }
        function connected(): void {
            const pin = tls?.pinnedCertificateSha256;
            if(pin !== undefined && socket instanceof NodeTls.TLSSocket) {
                const fingerprint = socket.getPeerCertificate().fingerprint256;
                if(fingerprint !== fingerprintAsNodeWritesIt(pin)) {
                    settle(
                        socketFailure(
                            'Untrusted',
                            `cannot connect to ${addressWords}: its certificate is not the one pinned (${fingerprint})`,
                        ),
                    );
                    return;
                }
            }
            settle({
                outcome: 'Success',
                ...openSocketConnection(socket, addressWords, { stop: options.stop, deadline }),
            });
        }

        socket.once('error', failed);
        socket.once(readyEvent, connected);
        options.stop?.addEventListener('abort', stopped, { once: true });
        if(deadline?.aborted === true) {
            timedOut();
            return;
        }
        deadline?.addEventListener('abort', timedOut, { once: true });
        if(options.timeoutInMilliseconds !== undefined) {
            timer = setTimeout(function() {
                settle(
                    socketFailure(
                        'TimedOut',
                        `cannot connect to ${addressWords} in ${String(options.timeoutInMilliseconds)} ms`,
                    ),
                );
            }, options.timeoutInMilliseconds);
        }
    });
}

// The failure a file system failure met while serving at a path means, in the file system's own words.
function serveFailureOfFile(fileFailure: FileSystemFailureInterface): SocketFailureInterface {
    const failure =
        fileFailure.failure === 'NotPermitted'
            ? 'NotPermitted'
            : fileFailure.failure === 'Missing'
              ? 'NotFound'
              : 'Other';
    return socketFailure(failure, fileFailure.message, { code: fileFailure.code });
}

/*
 * Listens where listenOptions say, handing each connection accepted to eachConnection, and answers the server once it
 * listens, or why it couldn't. The connections still open are kept, so close can close them.
 */
function listen(
    listenOptions: NodeNet.ListenOptions,
    askedAddressWords: string,
    eachConnection: SocketEachConnectionType,
    options: SocketServeOptionsInterface,
): Promise<SocketResultType<{ readonly server: NodeNet.Server; readonly close: () => Promise<void> }>> {
    // How the server is named in what it says: as asked, until it listens on the port it took.
    let addressWords = askedAddressWords;
    const writeFailure = options.writeFailure ?? writeFailureToConsole;
    const connections = new Set<SocketConnectionInterface>();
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

    // Half open, so a peer that ends its request by ending its writing still hears the answer; each connection's
    // owner closes it.
    const server = NodeNet.createServer({ allowHalfOpen: true, noDelay: options.noDelay ?? false }, function(socket) {
        const peerWords =
            socket.remoteAddress === undefined
                ? `a client of ${addressWords}`
                : socketAddressWords({ host: socket.remoteAddress, port: socket.remotePort ?? 0 });
        const connection = openSocketConnection(socket, peerWords, {}).connection;
        connections.add(connection);
        socket.once('close', function() {
            connections.delete(connection);
        });
        void serveOne(connection);
    });

    let closing: Promise<void> | undefined;
    const close = function(): Promise<void> {
        closing ??= new Promise(function(resolve) {
            server.close(function() {
                resolve();
            });
            for(const connection of connections) {
                connection.close();
            }
        });
        return closing;
    };

    return new Promise(function(resolve) {
        const failed = function(error: unknown): void {
            resolve(socketFailureOfError(error, `cannot serve ${addressWords}`));
        };
        server.once('error', failed);
        server.listen(listenOptions, function() {
            server.off('error', failed);
            const bound = server.address();
            if(bound !== null && typeof bound !== 'string') {
                addressWords = socketAddressWords({ host: bound.address, port: bound.port });
            }
            // A listening server says a failure to accept with an event, and has no caller to tell.
            server.on('error', function(error) {
                writeFailure(`the server at ${addressWords} failed: ${errorMessage(error)}`);
            });
            resolve({ outcome: 'Success', server, close });
        });
    });
}

async function serveOnPort(
    address: { readonly host: string; readonly port: number },
    eachConnection: SocketEachConnectionType,
    options: SocketServeOptionsInterface = {},
): Promise<SocketResultType<{ readonly server: SocketPortServerInterface }>> {
    if(address.host === '') {
        throw new TypeError('a host to serve on must not be empty');
    }
    refuseUnlessPort(address.port, 0);
    const listened = await listen(
        { host: address.host, port: address.port },
        socketAddressWords(address),
        eachConnection,
        options,
    );
    if(listened.outcome === 'Failure') {
        return listened;
    }
    const bound = listened.server.address();
    if(bound === null || typeof bound === 'string') {
        throw new BugError(`the server on ${socketAddressWords(address)} listens on no port`);
    }
    return { outcome: 'Success', server: { port: bound.port, close: listened.close } };
}

export const Socket: SocketInterface = {
    connect: async function(address, options = {}) {
        const connected = await connectWithin(address, options, undefined);
        return connected.outcome === 'Failure' ? connected : { outcome: 'Success', connection: connected.connection };
    },
    converse: async function<Answer>(
        address: SocketAddressType,
        conversation: (connection: SocketConnectionInterface) => Promise<Answer>,
        options: SocketConverseOptionsInterface = {},
    ): Promise<Answer | SocketFailureInterface> {
        refuseUnlessSocketTimeout(options.timeoutInMilliseconds);
        // The deadline is a signal of this call's own, its timer cleared however the conversation ends, so a
        // conversation that finishes in time leaves nothing behind.
        const deadline = new AbortController();
        const timer =
            options.timeoutInMilliseconds === undefined
                ? undefined
                : setTimeout(function() {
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
            clearTimeout(timer);
        }
    },
    answers: async function(address, options) {
        const connected = await connectWithin(
            address,
            { timeoutInMilliseconds: options.timeoutInMilliseconds },
            undefined,
        );
        if(connected.outcome === 'Failure') {
            return false;
        }
        connected.connection.close();
        return true;
    },
    waitUntilAnswers: async function(address, options) {
        refuseUnlessSocketTimeout(options.timeoutInMilliseconds);
        const intervalInMilliseconds = options.intervalInMilliseconds ?? defaultWaitIntervalInMilliseconds;
        const addressWords = socketAddressWords(address);
        const deadline = Date.now() + options.timeoutInMilliseconds;
        while(true) {
            if(options.stop?.aborted === true) {
                return socketFailure('Stopped', `waiting for ${addressWords} to answer was stopped`);
            }
            // Read before asking, so an ask that itself runs to the deadline still has its answer heard.
            const isLastAsk = Date.now() >= deadline;
            if(await Socket.answers(address, { timeoutInMilliseconds: Math.max(1, deadline - Date.now()) })) {
                return { outcome: 'Success' };
            }
            if(isLastAsk) {
                return socketFailure(
                    'TimedOut',
                    `nothing answered at ${addressWords} in ${String(options.timeoutInMilliseconds)} ms`,
                );
            }
            await delay(Math.min(intervalInMilliseconds, Math.max(0, deadline - Date.now())));
        }
    },
    serveAtPath: async function(path, eachConnection, options = {}) {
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
            if(await Socket.answers({ path }, { timeoutInMilliseconds: staleSocketProbeInMilliseconds })) {
                return socketFailure('InUse', `cannot serve ${path}: a server already answers there`);
            }
            const removed = File.remove(path);
            if(removed.outcome === 'Failure') {
                return serveFailureOfFile(removed);
            }
        }
        else if(there.failure !== 'Missing') {
            return serveFailureOfFile(there);
        }
        // Another server that clears the same stale file and listens first makes this listen fail InUse.
        const listened = await listen({ path }, path, eachConnection, options);
        if(listened.outcome === 'Failure') {
            return listened;
        }
        /*
         * The file is made with the process's umask, which under the usual 022 leaves no one else able to write to it,
         * and so to connect, before the permissions asked for are set here. The system removes the file when the server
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
    },
    serveOnPort,
    serveOnLoopback: function(eachConnection, options = {}) {
        return serveOnPort({ host: loopbackHost, port: 0 }, eachConnection, options);
    },
};
