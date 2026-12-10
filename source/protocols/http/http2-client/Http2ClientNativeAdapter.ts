/*
 * The machine's own HTTP/2 client, through node:http2, node:net and node:tls: the Http2Client the calls in
 * Http2Client.ts ask outside every run of runWithHttp2Client, and the only code that opens an HTTP/2 session. It opens
 * Node's session, starts its streams and passes on what Node says, each in Node's own names; Http2Client times every
 * wait, bounds the answer and says each failure in its words. Each session runs over a socket made here, so destroy can
 * end it (see socketTo).
 *
 * Node says a session's and a stream's failure with an 'error' event that crashes the process when nothing listens.
 * Here each session and each stream is heard from the moment it is made until it closes.
 */

// Dependencies - Node
import * as NodeHttp2 from 'node:http2';
import * as NodeNet from 'node:net';
import * as NodeTls from 'node:tls';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import {
    socketTlsTrust,
    type SocketTlsTrustInterface,
    socketTlsUntrustedWords,
} from '@nexus/source/protocols/SocketTls';
import type {
    Http2ClientAdapterFailureInterface,
    Http2ClientAdapterGoneInterface,
    Http2ClientAdapterHeadResultType,
    Http2ClientAdapterInterface,
    Http2ClientAdapterOpenOptionsInterface,
    Http2ClientAdapterResultType,
    Http2ClientAdapterSessionInterface,
    Http2ClientAdapterStreamInterface,
} from '@nexus/source/protocols/http/Http2Client';
import { nativeTlsConnectionOptions } from '@nexus/source/protocols/socket/NativeSocket';
import { nodeByteStreamReader } from '@nexus/source/streams/native/NativeByteStream';

// The names RFC 9113 gives its error codes, by number, as a `GOAWAY` or a stream's reset carries one.
const errorCodeNames: readonly string[] = [
    'NO_ERROR',
    'PROTOCOL_ERROR',
    'INTERNAL_ERROR',
    'FLOW_CONTROL_ERROR',
    'SETTINGS_TIMEOUT',
    'STREAM_CLOSED',
    'FRAME_SIZE_ERROR',
    'REFUSED_STREAM',
    'CANCEL',
    'COMPRESSION_ERROR',
    'CONNECT_ERROR',
    'ENHANCE_YOUR_CALM',
    'INADEQUATE_SECURITY',
    'HTTP_1_1_REQUIRED',
];

// The codes Node throws a request asked of a session that is closing or gone with.
const sessionGoneCodes: ReadonlySet<string> = new Set([
    'ERR_HTTP2_INVALID_SESSION',
    'ERR_HTTP2_GOAWAY_SESSION',
    'ERR_HTTP2_OUT_OF_STREAMS',
]);

// An HTTP/2 error code by its name, or by its number for one past those named.
function errorCodeName(code: number): string {
    return errorCodeNames[code] ?? String(code);
}

// The code a thrown or emitted error carries, as Node gave it.
function codeOf(error: unknown): string | undefined {
    return isErrorNumberException(error) ? error.code : undefined;
}

// What an error Node told says: its code, and its message, which Http2Client says when there is no code.
function failureOfError(error: unknown): Http2ClientAdapterFailureInterface {
    return { outcome: 'Failure', code: codeOf(error), message: errorMessage(error) };
}

// An answer's headers as Headers, its pseudo-headers left out and a header sent more than once appended each time.
function headersOf(answered: NodeHttp2.IncomingHttpHeaders): Headers {
    const headers = new Headers();
    for(const [name, value] of Object.entries(answered)) {
        if(name.startsWith(':') || value === undefined) {
            continue;
        }
        for(const each of typeof value === 'string' ? [value] : value) {
            headers.append(name, each);
        }
    }
    return headers;
}

/*
 * The socket a session runs over, made here as Node's own connect makes it, offering only HTTP/2 over TLS. It is made
 * here so destroy can end it: a session that has gone away gracefully, as after a `GOAWAY`, only ends its side of the
 * socket and waits for the server to end the other, which a server that never does leaves open.
 */
function socketTo(url: URL, tlsTrust: SocketTlsTrustInterface | undefined): NodeNet.Socket {
    // An IPv6 host is written in brackets in a URL, and connected to without them.
    const host = url.hostname.replace(/^\[(.*)\]$/u, '$1');
    const port = Number(url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : url.port);
    if(tlsTrust === undefined) {
        return NodeNet.connect({ host, port });
    }
    // A name is sent in the handshake, never an address, which TLS's server name can't hold; the trust's own
    // serverName, when given, takes its place.
    return NodeTls.connect({
        host,
        port,
        ALPNProtocols: ['h2'],
        ...(NodeNet.isIP(host) === 0 ? { servername: host } : {}),
        ...nativeTlsConnectionOptions(tlsTrust),
    });
}

// A stream Node started, which from here owns every listener it needs.
function streamOver(stream: NodeHttp2.ClientHttp2Stream): Http2ClientAdapterStreamInterface {
    // Made first, so the stream is heard for its errors from the start and for as long as it lives.
    const body = nodeByteStreamReader(stream);
    let streamError: unknown;
    stream.on('error', function(error: unknown) {
        streamError ??= error;
    });
    const head = new Promise<Http2ClientAdapterHeadResultType>(function(resolve) {
        stream.once('response', function(answered) {
            resolve({ outcome: 'Success', status: Number(answered[':status']), headers: headersOf(answered) });
        });
        // A stream that closes before its head has come says why: its error, or the reset that ended it.
        stream.once('close', function() {
            resolve(
                streamError === undefined
                    ? {
                          outcome: 'Failure',
                          code: undefined,
                          message: `the stream was reset (${errorCodeName(stream.rstCode ?? 0)})`,
                      }
                    : failureOfError(streamError),
            );
        });
    });
    return {
        head,
        body,
        cancel: function() {
            if(!stream.closed) {
                stream.close(NodeHttp2.constants.NGHTTP2_CANCEL);
            }
        },
    };
}

// The session over one Node has opened, which from here owns it and the socket beneath it.
function sessionOver(
    session: NodeHttp2.ClientHttp2Session,
    socket: NodeNet.Socket,
    onGone: (gone: Http2ClientAdapterGoneInterface) => void,
): Http2ClientAdapterSessionInterface {
    const closed = Promise.withResolvers<void>();
    session.on('goaway', function(errorCode: number) {
        onGone({ gone: 'GoAway', code: errorCodeName(errorCode) });
    });
    session.on('error', function(error: unknown) {
        onGone({ gone: 'Failed', code: codeOf(error) });
    });
    session.once('close', function() {
        onGone({ gone: 'Closed', code: undefined });
        closed.resolve();
    });
    return {
        request: function(headers, body) {
            let stream: NodeHttp2.ClientHttp2Stream;
            try {
                stream = session.request({ ...headers }, { endStream: body === undefined });
            }
            catch(error) {
                // A session closing or gone refuses the stream; anything else Node throws here is a request it can't
                // send, as a header it refuses, the caller's defect.
                rethrowIfBug(error);
                if(!sessionGoneCodes.has(codeOf(error) ?? '')) {
                    throw error;
                }
                return failureOfError(error);
            }
            const started = streamOver(stream);
            if(body !== undefined) {
                stream.end(body);
            }
            return { outcome: 'Success', stream: started };
        },
        destroy: function() {
            session.destroy();
            socket.destroy();
            return closed.promise;
        },
    };
}

/*
 * Opens a session to the URL's origin, over TLS trusting as options.trust says when it is given, answering it once it
 * is open, or why it isn't, until options.signal is aborted.
 */
function openSession(
    url: URL,
    options: Http2ClientAdapterOpenOptionsInterface,
): Promise<Http2ClientAdapterResultType<{ readonly session: Http2ClientAdapterSessionInterface }>> {
    const tlsTrust = options.trust === undefined ? undefined : socketTlsTrust(options.trust);
    const socket = socketTo(url, tlsTrust);
    const session = NodeHttp2.connect(url.origin, {
        createConnection: function() {
            return socket;
        },
    });
    return new Promise(function(resolve) {
        function settle(
            result: Http2ClientAdapterResultType<{ readonly session: Http2ClientAdapterSessionInterface }>,
        ): void {
            options.signal.removeEventListener('abort', givenUp);
            session.off('connect', connected);
            session.off('error', failed);
            if(result.outcome === 'Failure') {
                session.on('error', function() {
                    // A session given up on can still say an error on its way down, heard so that it does not crash
                    // this process, since the failure is answered already.
                });
                session.destroy();
                socket.destroy();
            }
            resolve(result);
        }
        function connected(): void {
            /*
             * A pin is checked once the handshake is done, before any request can be asked over the session; the
             * session's own opening, its preface and settings, has gone to the server by then and carries nothing of
             * the caller's.
             */
            if(tlsTrust !== undefined && socket instanceof NodeTls.TLSSocket) {
                const untrustedWords = socketTlsUntrustedWords(tlsTrust, socket.getPeerCertificate().fingerprint256);
                if(untrustedWords !== undefined) {
                    settle({ outcome: 'Failure', code: undefined, message: untrustedWords });
                    return;
                }
            }
            settle({ outcome: 'Success', session: sessionOver(session, socket, options.onGone) });
        }
        function failed(error: unknown): void {
            settle(failureOfError(error));
        }
        function givenUp(): void {
            settle({ outcome: 'Failure', code: undefined, message: 'connecting was given up' });
        }

        session.once('connect', connected);
        session.once('error', failed);
        options.signal.addEventListener('abort', givenUp, { once: true });
        if(options.signal.aborted) {
            givenUp();
        }
    });
}

export const Http2ClientNativeAdapter: Http2ClientAdapterInterface = {
    openSession,
};
