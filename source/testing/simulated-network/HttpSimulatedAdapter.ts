/*
 * Http and HttpServer over the simulated network (SimulatedNetwork.ts), as whole messages rather than HTTP/1.1 spoken
 * over a stream: a fetch sends its request, method, target, headers and body, as one message to the server listening at
 * the URL's host and port, and the server's answer comes back as one message, which the fetch answers as a Response.
 * So the network can lose either, hold either up, or deliver the request twice, each on the seed's say: a server that
 * handles a request whose answer is lost is asked again by a client that retries, as a real one would be.
 *
 * A fetch fails as the platform's fails, a TypeError 'fetch failed' whose cause carries the system's code, which
 * HttpRequest.ts reads: `ENOTFOUND` for a host the network doesn't know, `ECONNREFUSED` for a port nothing serves,
 * `ECONNRESET` for a server that cut the exchange, or a socket's port, which speaks no HTTP here. Its signal ends it
 * with the signal's reason, as the platform's does; the whole answer has come by the time it answers, so a read of its
 * body never waits. An https URL is carried as http, since the simulated network has no TLS, and a server asked to serve
 * TLS is refused.
 *
 * Each exchange is handed to the server in the asynchronous context it listened from, so a handler runs in the server's
 * world, whoever sent the request.
 */

// Dependencies - Nexus
import { bindAsynchronousContext } from '@nexus/source/coordination/AsynchronousContext';
import { concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { BugError } from '@nexus/source/errors/Bug';
import type { HttpAdapterInterface } from '@nexus/source/protocols/Http';
import type {
    HttpServerAdapterExchangeInterface,
    HttpServerAdapterInterface,
    HttpServerHeadersType,
} from '@nexus/source/protocols/http/HttpServer';
import type { ByteStreamReaderInterface, ByteStreamResultType } from '@nexus/source/streams/ByteStream';
import type { SimulatedNetwork } from '@nexus/source/testing/SimulatedNetwork';
import type { SimulatedNetworkLife } from '@nexus/source/testing/simulated-network/SimulatedNetworkLife';

// The statuses whose answer carries no body, which the platform's Response refuses one for.
const statusesWithoutBody: ReadonlySet<number> = new Set([101, 103, 204, 205, 304]);

const succeeded: ByteStreamResultType = { outcome: 'Success' };

// What a fetch rejects with when its signal ends it: the signal's reason, as the platform's fetch rejects with it, or, for
// a reason that is no Error, an abort that says it, which HttpRequest.ts still reads as the caller's stop.
function abortedWith(reason: unknown): Error {
    return reason instanceof Error ? reason : new DOMException(String(reason), 'AbortError');
}

// The error the platform's fetch throws for a request the network failed, its cause carrying the system's code.
function fetchFailure(code: string): TypeError {
    return new TypeError('fetch failed', { cause: Object.assign(new Error(code), { code }) });
}

// A request's body, already whole, as a reader hands it over: one piece, then its end.
function wholeBodyReader(bytes: Uint8Array): ByteStreamReaderInterface {
    let settleClosed: (result: ByteStreamResultType) => void = function() {
        // Replaced as closed is made.
    };
    const closed = new Promise<ByteStreamResultType>(function(resolve) {
        settleClosed = resolve;
    });
    let stopped = false;
    return {
        pieces: async function*() {
            if(!stopped && bytes.length > 0) {
                yield bytes;
            }
            settleClosed(succeeded);
        },
        closed,
        stopReading: function() {
            stopped = true;
            settleClosed({
                outcome: 'Failure',
                failure: 'Stopped',
                message: 'the server stopped reading the request body before its end',
                code: undefined,
            });
        },
    };
}

// The platform's Headers holding a server's answer's headers, each given more than once appended in order.
function headersOf(headers: HttpServerHeadersType): Headers {
    const held = new Headers();
    for(const [name, value] of Object.entries(headers)) {
        for(const each of typeof value === 'string' ? [value] : value) {
            held.append(name, each);
        }
    }
    return held;
}

// How a request sent over the network comes back: an answer to resolve the fetch with, or an error to reject it with.
interface SimulatedFetchReplyInterface {
    // Sends arrive back across the network to the client, as an answer's message travels.
    readonly back: (arrive: () => void) => void;
    readonly answer: (response: Response) => void;
    readonly fail: (error: Error) => void;
}

// One request as the server is handed it, its answer sent back over the network once written whole.
function exchangeOf(
    request: { readonly method: string; readonly target: string; readonly headers: readonly [string, string][] },
    body: Uint8Array,
    reply: SimulatedFetchReplyInterface,
): HttpServerAdapterExchangeInterface {
    let closeExchange: () => void = function() {
        // Replaced as closed is made.
    };
    const closed = new Promise<void>(function(resolve) {
        closeExchange = resolve;
    });
    let responded = false;
    return {
        request,
        body: wholeBodyReader(body),
        respond: function(status, headers) {
            if(responded) {
                throw new BugError(`the simulated exchange for ${request.target} was answered twice`);
            }
            responded = true;
            const pieces: Uint8Array[] = [];
            let ended = false;
            return {
                write: async function(bytes) {
                    if(ended) {
                        throw new TypeError(`the answer to ${request.target} was written after its end`);
                    }
                    pieces.push(new Uint8Array(bytes));
                    return succeeded;
                },
                end: async function() {
                    if(!ended) {
                        ended = true;
                        const whole = concatenateBytes(pieces);
                        const carriesBody = request.method !== 'HEAD' && !statusesWithoutBody.has(status);
                        reply.back(function() {
                            reply.answer(
                                new Response(carriesBody ? whole : null, { status, headers: headersOf(headers) }),
                            );
                        });
                        closeExchange();
                    }
                    return succeeded;
                },
            };
        },
        destroy: function() {
            reply.back(function() {
                reply.fail(fetchFailure('ECONNRESET'));
            });
            closeExchange();
        },
        closed,
    };
}

export function httpSimulatedAdapter(network: SimulatedNetwork, life: SimulatedNetworkLife): HttpAdapterInterface {
    return {
        fetch: async function(input, initial) {
            const request = new Request(input, initial);
            const signal = initial?.signal ?? (input instanceof Request ? input.signal : undefined);
            signal?.throwIfAborted();
            if(life.ended()) {
                throw fetchFailure('ENETDOWN');
            }
            const url = new URL(request.url);
            const port = url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : Number(url.port);
            const remote = network.addressOf(url.hostname);
            if(remote === undefined) {
                throw fetchFailure('ENOTFOUND');
            }
            const body = new Uint8Array(await request.arrayBuffer());
            const local = network.localAddressFor(remote);
            const target = `${url.pathname}${url.search}`;
            const subject = `${request.method} ${url.host}${target}`;
            const headers: [string, string][] = [['host', url.host], ...request.headers];
            return new Promise<Response>(function(resolve, reject) {
                // Aborted once the fetch has answered, which takes its listener for the signal off.
                const answered = new AbortController();
                const settle = function(work: () => void): void {
                    if(!answered.signal.aborted) {
                        answered.abort();
                        work();
                    }
                };
                signal?.addEventListener(
                    'abort',
                    function() {
                        settle(function() {
                            reject(abortedWith(signal.reason));
                        });
                    },
                    { once: true, signal: answered.signal },
                );
                const reply: SimulatedFetchReplyInterface = {
                    back: function(arrive) {
                        for(const delay of network.messageDelays(remote, local, `answer to ${subject}`)) {
                            network.after(delay, arrive);
                        }
                    },
                    answer: function(response) {
                        settle(function() {
                            resolve(response);
                        });
                    },
                    fail: function(error) {
                        settle(function() {
                            reject(error);
                        });
                    },
                };
                for(const delay of network.messageDelays(local, remote, subject)) {
                    network.after(delay, function() {
                        const listener = network.listenerAt(remote, port);
                        if(listener?.kind !== 'Http') {
                            const code = listener === undefined ? 'ECONNREFUSED' : 'ECONNRESET';
                            reply.back(function() {
                                reply.fail(fetchFailure(code));
                            });
                            return;
                        }
                        listener.hearing.eachExchange(
                            exchangeOf({ method: request.method, target, headers }, body, reply),
                        );
                    });
                }
            });
        },
    };
}

export function httpServerSimulatedAdapter(
    network: SimulatedNetwork,
    life: SimulatedNetworkLife,
): HttpServerAdapterInterface {
    return {
        listen: async function(address, options, hearing) {
            if(options.tls !== undefined) {
                return { outcome: 'Failure', code: undefined, message: 'the simulated network has no TLS yet' };
            }
            const bound = network.bind(address.host, address.port, {
                kind: 'Http',
                hearing: {
                    eachExchange: bindAsynchronousContext(hearing.eachExchange),
                    eachUpgrade: undefined,
                    onFailure: hearing.onFailure,
                },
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
