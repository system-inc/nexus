/*
 * The opening handshake of a WebSocket, RFC 6455 section 4: the client's HTTP request asking to upgrade, with a key of
 * sixteen random bytes, and the server's 101 answer, whose Sec-WebSocket-Accept is the key hashed with the protocol's
 * own GUID, so a client knows the server it reached speaks WebSocket and isn't an HTTP cache answering for one.
 *
 * Both sides are written and checked here, and the head of an HTTP message is read from a socket connection line by
 * line, for a client reading the answer and a server at a Unix socket path reading the request, where no HTTP server
 * parses it first.
 */

// Dependencies - Nexus
import { bytesToBase64, utf8ByteLength } from '@nexus/source/encoding/ByteEncoding';
import { hash } from '@nexus/source/encoding/hashing/Hash';
import type { SocketConnectionInterface } from '@nexus/source/protocols/socket/SocketConnection';
import { socketFailure, type SocketFailureInterface } from '@nexus/source/protocols/socket/SocketFailure';
import { NativeRandom } from '@nexus/source/security/random/NativeRandom';
import { randomBytes, type RandomByteSourceType } from '@nexus/source/security/random/Random';
import { currentClock } from '@nexus/source/time/Clock';

// The GUID section 1.3 joins to the key before hashing it, the same for every WebSocket.
const acceptGuid = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

// The longest line of an HTTP head read, and the most lines, so a peer that never ends its head can't fill memory.
const headLineBytesMost = 8_192;
const headLinesMost = 100;

// A key is sixteen bytes in base64: 22 characters and the padding of two.
const keyPattern = /^[A-Za-z0-9+/]{22}==$/u;

// The status of an HTTP answer's first line, as "101" of "HTTP/1.1 101 Switching Protocols".
const statusLinePattern = /^HTTP\/1\.[01] (?<status>\d{3})/u;

// An HTTP token, RFC 9110 section 5.6.2, which a subprotocol's name must be.
const httpTokenPattern = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/u;

// The head of an HTTP message: its first line, as "GET /rpc HTTP/1.1" or "HTTP/1.1 101 Switching Protocols", and its
// headers.
export interface WebSocketHttpHeadInterface {
    readonly startLine: string;
    readonly headers: Headers;
}

// What a server answers an upgrade request: the 101 to write, or why it refused, with the answer that says so.
export type WebSocketUpgradeAnswerType =
    | { readonly outcome: 'Success'; readonly answer: string }
    | { readonly outcome: 'Failure'; readonly failure: 'Rejected'; readonly message: string; readonly answer: string };

// The Sec-WebSocket-Key of a client's request: sixteen random bytes in base64, a nonce, drawn from the source given or
// the platform's cryptographic source, never the random in effect.
export function webSocketKey(drawBytes: RandomByteSourceType = NativeRandom.fillBytes): string {
    return bytesToBase64(randomBytes(16, drawBytes));
}

// The Sec-WebSocket-Accept a server answers a key with: the SHA-1 of the key and the GUID, in base64, section 4.2.2.
export function webSocketAccept(key: string): string {
    return hash(`${key}${acceptGuid}`, { algorithm: 'Sha1', encoding: 'Base64' });
}

// Whether a header's value lists the token, as Connection lists "keep-alive, Upgrade", compared without case.
function headerListsToken(value: string | null, token: string): boolean {
    if(value === null) {
        return false;
    }
    return value.split(',').some(function(listed) {
        return listed.trim().toLowerCase() === token;
    });
}

/*
 * The request a client opens with, for the URL's path and query at the host it names, the key given, the subprotocols
 * it offers in the order it prefers them, and any headers of the caller's own. A header named twice, one the handshake
 * writes itself, and a subprotocol that isn't an HTTP token or is offered twice are the caller's defect.
 */
export function webSocketClientRequest(
    url: URL,
    key: string,
    headers: Readonly<Record<string, string>> = {},
    protocols: readonly string[] = [],
): string {
    const handshakeNames = new Set([
        'host',
        'upgrade',
        'connection',
        'sec-websocket-key',
        'sec-websocket-version',
        'sec-websocket-extensions',
        'sec-websocket-protocol',
    ]);
    for(const protocol of protocols) {
        if(!httpTokenPattern.test(protocol)) {
            throw new TypeError('a WebSocket subprotocol must be an HTTP token, without spaces, commas or quotes');
        }
    }
    if(new Set(protocols).size !== protocols.length) {
        throw new TypeError('a WebSocket subprotocol is offered at most once');
    }
    const lines = [
        `GET ${url.pathname}${url.search} HTTP/1.1`,
        `Host: ${url.host}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
        ...(protocols.length === 0 ? [] : [`Sec-WebSocket-Protocol: ${protocols.join(', ')}`]),
    ];
    for(const [name, value] of Object.entries(headers)) {
        if(handshakeNames.has(name.toLowerCase())) {
            throw new TypeError(`the handshake writes ${name} itself`);
        }
        if(/[\r\n]/u.test(name) || /[\r\n]/u.test(value)) {
            throw new TypeError(`a header must not hold a line break, as ${name} does`);
        }
        lines.push(`${name}: ${value}`);
    }
    return `${lines.join('\r\n')}\r\n\r\n`;
}

// A refusal with the status and the words a client is told.
function rejected(status: string, message: string, extraHeaders: readonly string[] = []): WebSocketUpgradeAnswerType {
    const body = `${message}\n`;
    return {
        outcome: 'Failure',
        failure: 'Rejected',
        message,
        answer: [
            `HTTP/1.1 ${status}`,
            'Connection: close',
            'Content-Type: text/plain; charset=utf-8',
            `Content-Length: ${String(utf8ByteLength(body))}`,
            ...extraHeaders,
            '',
            body,
        ].join('\r\n'),
    };
}

/*
 * What a server answers a client's upgrade request, section 4.2: a `GET` asking to upgrade to websocket, at version 13,
 * with a key of sixteen bytes, answers 101 with the key's accept; any other answers 400, or 426 naming version 13 for a
 * version this side doesn't speak. No extension or subprotocol is agreed, so none is named.
 */
export function webSocketUpgradeAnswer(method: string, headers: Headers): WebSocketUpgradeAnswerType {
    if(method !== 'GET') {
        return rejected('400 Bad Request', `a WebSocket opens with GET, not ${method}`);
    }
    if(!headerListsToken(headers.get('upgrade'), 'websocket')) {
        return rejected('400 Bad Request', 'the request does not ask to upgrade to websocket');
    }
    if(!headerListsToken(headers.get('connection'), 'upgrade')) {
        return rejected('400 Bad Request', 'the request does not say Connection: Upgrade');
    }
    if(headers.get('sec-websocket-version')?.trim() !== '13') {
        return rejected('426 Upgrade Required', 'the request is not WebSocket version 13', [
            'Sec-WebSocket-Version: 13',
        ]);
    }
    const key = headers.get('sec-websocket-key')?.trim();
    if(key === undefined || !keyPattern.test(key)) {
        return rejected('400 Bad Request', 'the request has no Sec-WebSocket-Key of sixteen bytes');
    }
    return {
        outcome: 'Success',
        answer: [
            'HTTP/1.1 101 Switching Protocols',
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Accept: ${webSocketAccept(key)}`,
            '',
            '',
        ].join('\r\n'),
    };
}

/*
 * Checks a server's answer to the request made with the key and the subprotocols offered, section 4.1: a 101,
 * upgrading to websocket, with the key's accept, no extension, since none was asked for, and at most one of the
 * subprotocols offered, which it answers. A server may choose none of them, as a browser's client allows. Any other
 * status is Rejected; a 101 that isn't a WebSocket's answer is a ProtocolError.
 */
export function checkWebSocketUpgradeAnswer(
    head: WebSocketHttpHeadInterface,
    key: string,
    addressWords: string,
    protocols: readonly string[] = [],
):
    | { readonly outcome: 'Success'; readonly protocol: string | undefined }
    | {
          readonly outcome: 'Failure';
          readonly failure: 'Rejected' | 'ProtocolError';
          readonly message: string;
          readonly text: string;
      } {
    const status = statusLinePattern.exec(head.startLine)?.groups?.status;
    if(status !== '101') {
        return {
            outcome: 'Failure',
            failure: 'Rejected',
            message: `${addressWords} refused to open a WebSocket: ${head.startLine}`,
            text: head.startLine,
        };
    }
    function protocolError(why: string): {
        readonly outcome: 'Failure';
        readonly failure: 'ProtocolError';
        readonly message: string;
        readonly text: string;
    } {
        return {
            outcome: 'Failure',
            failure: 'ProtocolError',
            message: `${addressWords} answered the WebSocket handshake ${why}`,
            text: head.startLine,
        };
    }
    if(!headerListsToken(head.headers.get('upgrade'), 'websocket')) {
        return protocolError('without upgrading to websocket');
    }
    if(!headerListsToken(head.headers.get('connection'), 'upgrade')) {
        return protocolError('without Connection: Upgrade');
    }
    if(head.headers.get('sec-websocket-accept')?.trim() !== webSocketAccept(key)) {
        return protocolError("with a Sec-WebSocket-Accept that is not its key's");
    }
    if(head.headers.has('sec-websocket-extensions')) {
        return protocolError('with an extension, though none was asked for');
    }
    const protocol = head.headers.get('sec-websocket-protocol')?.trim();
    if(protocol !== undefined && !protocols.includes(protocol)) {
        return protocolError(
            protocols.length === 0
                ? 'with a subprotocol, though none was offered'
                : 'with a subprotocol other than those offered',
        );
    }
    return { outcome: 'Success', protocol };
}

/*
 * The HTTP status a server refused the opening handshake with, read from a Rejected failure's status line, as a caller
 * that answers 401 by asking for a new login needs; undefined for any other failure.
 */
export function webSocketRejectionStatus(failure: {
    readonly failure: string;
    readonly text: string;
}): number | undefined {
    if(failure.failure !== 'Rejected') {
        return undefined;
    }
    const status = statusLinePattern.exec(failure.text)?.groups?.status;
    return status === undefined ? undefined : Number(status);
}

/*
 * Reads the head of an HTTP message from the connection, its first line and its headers up to the blank line, leaving
 * whatever follows held for the next read, as the frames a server may send at once after its 101. A head with a line
 * too long or too many lines answers TooLarge; one that ends with the connection answers Interrupted; one that isn't
 * HTTP answers Invalid. The deadline, a time on the clock's elapsed reading, bounds the whole read, so the machine
 * setting its clock neither cuts the read short nor lets it run on.
 */
export async function readWebSocketHttpHead(
    connection: SocketConnectionInterface,
    addressWords: string,
    deadlineInMilliseconds: number | undefined,
): Promise<{ readonly outcome: 'Success'; readonly head: WebSocketHttpHeadInterface } | SocketFailureInterface> {
    let startLine: string | undefined;
    const headers = new Headers();
    for(let lineCount = 0; lineCount < headLinesMost; lineCount++) {
        const read = await connection.readLine({
            maximumBytes: headLineBytesMost,
            ...(deadlineInMilliseconds === undefined
                ? {}
                : {
                      timeoutInMilliseconds: Math.max(
                          0,
                          deadlineInMilliseconds - currentClock().elapsedInMilliseconds(),
                      ),
                  }),
        });
        if(read.outcome === 'Failure') {
            return read;
        }
        if(read.ended) {
            return socketFailure('Interrupted', `${addressWords} closed the connection during the WebSocket handshake`);
        }
        if(startLine === undefined) {
            startLine = read.line;
            continue;
        }
        if(read.line === '') {
            return { outcome: 'Success', head: { startLine, headers } };
        }
        const colon = read.line.indexOf(':');
        if(colon <= 0) {
            return socketFailure('Invalid', `${addressWords} sent a header line that is not a name and a value`, {
                text: read.line,
            });
        }
        try {
            headers.append(read.line.slice(0, colon).trim(), read.line.slice(colon + 1).trim());
        }
        catch(error) {
            // Headers refuses a name or a value HTTP doesn't allow with a TypeError, a failure of the peer's bytes.
            if(!(error instanceof TypeError)) {
                throw error;
            }
            return socketFailure('Invalid', `${addressWords} sent a header HTTP does not allow`, { text: read.line });
        }
    }
    return socketFailure(
        'TooLarge',
        `${addressWords} sent more than ${String(headLinesMost)} lines in the head of the WebSocket handshake`,
    );
}
