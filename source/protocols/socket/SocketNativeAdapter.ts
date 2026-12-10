/*
 * The machine's own sockets, through node:net and node:tls: the Socket every call in Socket.ts asks outside every run
 * of runWithSocket, and the only code that opens a socket or a server.
 *
 * connect's timeout covers the connect and the TLS handshake and destroys the socket when it passes, converse's covers
 * the whole conversation and closes the connection however it ends, and answers can't be asked without a deadline. Each
 * deadline is timed on the clock in effect (Clock.ts). Absent a timeout, connecting waits as long as the system does,
 * which can be more than a minute: that limit is the system's own, timed by it.
 */

// Dependencies - Node
import * as NodeNet from 'node:net';
import * as NodeTls from 'node:tls';

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { BugError } from '@nexus/source/errors/Bug';
import { reportIfBug } from '@nexus/source/errors/BugReport';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { File } from '@nexus/source/file-system/File';
import type { FileSystemFailureInterface } from '@nexus/source/file-system/FileSystemResult';
import type {
    SocketAdapterInterface,
    SocketConnectOptionsInterface,
    SocketConverseOptionsInterface,
    SocketEachConnectionType,
    SocketPortServerInterface,
    SocketServeOptionsInterface,
} from '@nexus/source/protocols/Socket';
import {
    openSocketConnection,
    refuseUnlessSocketTimeout,
    type SocketConnectionInterface,
    type SocketConnectionOpenedInterface,
} from '@nexus/source/protocols/SocketConnection';
import {
    type SocketAddressType,
    socketAddressWords,
    socketFailure,
    type SocketFailureInterface,
    socketFailureOfError,
    type SocketResultType,
} from '@nexus/source/protocols/SocketFailure';
import { socketTlsTrust } from '@nexus/source/protocols/SocketTls';
import { Clock, type ClockTimerInterface, currentClock } from '@nexus/source/time/Clock';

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
    const tlsTrust = tls === undefined ? undefined : socketTlsTrust(tls);
    const addressWords = socketAddressWords(address);
    const stoppedFailure = socketFailure('Stopped', `connecting to ${addressWords} was stopped`);
    if(options.stop?.aborted === true) {
        return Promise.resolve(stoppedFailure);
    }
    const netOptions = 'path' in address ? { path: address.path } : { host: address.host, port: address.port };
    // Read here, in the caller's work, so the deadline is timed on the clock in effect there.
    const clock = currentClock();
    return new Promise(function(resolve) {
        const socket =
            tlsTrust === undefined
                ? NodeNet.createConnection(netOptions)
                : NodeTls.connect({ ...netOptions, ...tlsTrust.connectionOptions });
        /*
         * Set on the socket rather than given as connect's option, which tls.connect doesn't pass on: Node holds it
         * until the socket connects, then sets it on the connection, beneath TLS's when there is one.
         */
        if(options.noDelay === true && !('path' in address)) {
            socket.setNoDelay(true);
        }
        const readyEvent = tlsTrust === undefined ? 'connect' : 'secureConnect';
        let timer: ClockTimerInterface | undefined;

        function settle(result: SocketResultType<SocketConnectionOpenedInterface>): void {
            timer?.cancel();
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
            if(tlsTrust !== undefined && socket instanceof NodeTls.TLSSocket) {
                const untrustedWords = tlsTrust.untrustedWords(socket);
                if(untrustedWords !== undefined) {
                    settle(socketFailure('Untrusted', `cannot connect to ${addressWords}: ${untrustedWords}`));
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
            timer = clock.schedule(function() {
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
        fileFailure.failure === 'AccessDenied' ||
        fileFailure.failure === 'NotPermitted' ||
        fileFailure.failure === 'NotFound'
            ? fileFailure.failure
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

export const SocketNativeAdapter: SocketAdapterInterface = {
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
            const answered = await SocketNativeAdapter.answers(address, {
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
            if(await SocketNativeAdapter.answers({ path }, { timeoutInMilliseconds: staleSocketProbeInMilliseconds })) {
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
