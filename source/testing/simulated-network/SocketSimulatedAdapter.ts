/*
 * Socket over the simulated network (SimulatedNetwork.ts): open joins a stream (SimulatedNetworkStream.ts) to whatever
 * listens at the address, after the round trip a connection's handshake takes, and listen binds an address and port
 * for others to open streams to. Each failure is said in the system's own names, as the machine's sockets say them:
 * `ENOTFOUND` for a host the network doesn't know, `ECONNREFUSED` for a port nothing listens on, `EADDRINUSE` for one
 * already listened on. An open across a link that is down never answers, as a connection to a host gone quiet doesn't,
 * until Socket's own timeout or stop gives up on it. Unix sockets and TLS are refused: the simulated network has
 * neither yet.
 *
 * Each stream accepted is handed to the listener in the asynchronous context it listened from, so a server's work runs
 * in the server's world, whoever opened the stream.
 */

// Dependencies - Nexus
import { bindAsynchronousContext } from '@nexus/source/coordination/AsynchronousContext';
import type {
    SocketAdapterFailureInterface,
    SocketAdapterInterface,
    SocketAdapterResultType,
    SocketAdapterStreamInterface,
} from '@nexus/source/protocols/Socket';
import type { SimulatedNetwork } from '@nexus/source/testing/SimulatedNetwork';
import type { SimulatedNetworkLife } from '@nexus/source/testing/simulated-network/SimulatedNetworkLife';
import { SimulatedNetworkStreamEnd } from '@nexus/source/testing/simulated-network/SimulatedNetworkStream';

// The failure of what the simulated network can't do, said in words, since no system names it.
function unsupported(words: string): SocketAdapterFailureInterface {
    return { outcome: 'Failure', code: undefined, message: `the simulated network has no ${words} yet` };
}

const stoppedFailure: SocketAdapterFailureInterface = {
    outcome: 'Failure',
    code: undefined,
    message: 'opening was stopped',
};

export function socketSimulatedAdapter(network: SimulatedNetwork, life: SimulatedNetworkLife): SocketAdapterInterface {
    return {
        open: async function(address, options) {
            if('path' in address) {
                return unsupported('Unix sockets');
            }
            if(options.tls !== undefined) {
                return unsupported('TLS');
            }
            if(options.signal.aborted) {
                return stoppedFailure;
            }
            const remote = network.addressOf(address.host);
            if(remote === undefined) {
                return {
                    outcome: 'Failure',
                    code: 'ENOTFOUND',
                    message: `${address.host} is no host the network knows`,
                };
            }
            const local = { host: network.localAddressFor(remote), port: network.ephemeralPort() };
            const subject = `connect ${local.host}:${String(local.port)} to ${remote}:${String(address.port)}`;
            return new Promise<SocketAdapterResultType<{ readonly stream: SocketAdapterStreamInterface }>>(function(
                resolve,
            ) {
                // Aborted once the open has answered, which takes its listener for the caller's stop off.
                const answered = new AbortController();
                const settle = function(
                    result: SocketAdapterResultType<{ readonly stream: SocketAdapterStreamInterface }>,
                ): void {
                    if(answered.signal.aborted) {
                        if(result.outcome === 'Success') {
                            result.stream.destroy();
                        }
                        return;
                    }
                    answered.abort();
                    resolve(result);
                };
                options.signal.addEventListener(
                    'abort',
                    function() {
                        settle(stoppedFailure);
                    },
                    { once: true, signal: answered.signal },
                );
                // The handshake there and back; a link down on either way leaves the open waiting for its limit.
                const there = network.segmentDelay(local.host, remote, subject);
                if(there === undefined) {
                    return;
                }
                network.after(there, function() {
                    const listener = network.listenerAt(remote, address.port);
                    const back = network.segmentDelay(remote, local.host, `answer to ${subject}`);
                    if(back === undefined) {
                        return;
                    }
                    if(listener?.kind !== 'Socket') {
                        network.after(back, function() {
                            settle({
                                outcome: 'Failure',
                                code: 'ECONNREFUSED',
                                message: `nothing takes streams at ${remote}:${String(address.port)}`,
                            });
                        });
                        return;
                    }
                    const ends = SimulatedNetworkStreamEnd.pair(network, local, { host: remote, port: address.port });
                    listener.life.holdStream(ends.accepted);
                    listener.hearing.eachStream(ends.accepted);
                    network.after(back, function() {
                        life.holdStream(ends.opened);
                        settle({ outcome: 'Success', stream: ends.opened });
                    });
                });
            });
        },
        listen: async function(address, options, hearing) {
            if('path' in address) {
                return unsupported('Unix sockets');
            }
            const bound = network.bind(address.host, address.port, {
                kind: 'Socket',
                hearing: { eachStream: bindAsynchronousContext(hearing.eachStream), onFailure: hearing.onFailure },
                life,
            });
            if(bound.outcome === 'Failure') {
                return bound;
            }
            life.holdListener(bound.key);
            return {
                outcome: 'Success',
                listener: {
                    address: { host: bound.host, port: bound.port },
                    close: async function() {
                        life.releaseListener(bound.key);
                    },
                },
            };
        },
    };
}
