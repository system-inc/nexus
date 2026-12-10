/*
 * The machine's own datagram sockets, through node:dgram: the Datagram every bind in Datagram.ts asks outside every run
 * of runWithDatagram, and the only code that opens one. It binds Node's socket and passes on what Node says, each in
 * Node's own names; Datagram holds what arrives, receives it and says each failure in its kinds.
 *
 * Node hands datagrams over as 'message' events and says a failure with an 'error' event that crashes the process when
 * nothing listens for it, and a send's failure goes the same way unless the caller passes a callback. Here the socket
 * listens for its errors from before it binds until it closes, and every send passes one.
 */

// Dependencies - Node
import * as NodeDgram from 'node:dgram';

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type {
    DatagramAdapterFailureInterface,
    DatagramAdapterHearingInterface,
    DatagramAdapterInterface,
    DatagramAdapterResultType,
    DatagramAdapterSocketInterface,
} from '@nexus/source/protocols/Datagram';

// What an error Node told about a socket says: its code, and its message, which Datagram says when there is no code.
function failureOfError(error: unknown): DatagramAdapterFailureInterface {
    return {
        outcome: 'Failure',
        code: isErrorNumberException(error) ? error.code : undefined,
        message: Error.isError(error) ? error.message : String(error),
    };
}

// The socket over a Node socket already bound, which from here owns it and every listener it needs.
function datagramSocketOver(
    socket: NodeDgram.Socket,
    hearing: DatagramAdapterHearingInterface,
): DatagramAdapterSocketInterface {
    const bound = socket.address();
    const closed = Promise.withResolvers<void>();
    socket.on('error', function(error: unknown) {
        hearing.onFailure(failureOfError(error));
    });
    // A socket no one hears from listens for no message, so Node drops each datagram without copying it.
    if(hearing.onDatagram !== undefined) {
        socket.on('message', function(message: Uint8Array, remote: NodeDgram.RemoteInfo) {
            hearing.onDatagram?.(new Uint8Array(message.buffer, message.byteOffset, message.byteLength), {
                host: remote.address,
                port: remote.port,
            });
        });
    }
    socket.once('close', function() {
        closed.resolve();
    });
    return {
        address: { host: bound.address, port: bound.port },
        send: function(bytes, to) {
            return new Promise(function(resolve) {
                socket.send(bytes, to.port, to.host, function(error) {
                    resolve(error === null || error === undefined ? { outcome: 'Success' } : failureOfError(error));
                });
            });
        },
        enableBroadcast: function() {
            try {
                socket.setBroadcast(true);
                return { outcome: 'Success' };
            }
            catch(error) {
                if(!isErrorNumberException(error)) throw error;
                return failureOfError(error);
            }
        },
        close: function() {
            socket.close();
            return closed.promise;
        },
    };
}

export const DatagramNativeAdapter: DatagramAdapterInterface = {
    bind: async function(address, hearing) {
        const socket = NodeDgram.createSocket({ type: address.family === 'IpV6' ? 'udp6' : 'udp4' });
        const bound = await new Promise<DatagramAdapterResultType>(function(resolve) {
            const failed = function(error: unknown): void {
                resolve(failureOfError(error));
            };
            socket.once('error', failed);
            socket.bind(
                { port: address.port, ...(address.host === undefined ? {} : { address: address.host }) },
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
        return { outcome: 'Success', socket: datagramSocketOver(socket, hearing) };
    },
};
