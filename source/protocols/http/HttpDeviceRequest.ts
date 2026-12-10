/*
 * Asking a device on the local network over HTTP: a thermostat's hub, a smart plug, a power conditioner, a shade
 * controller, the house's own server on loopback. Such a device sits at a fixed address, often signs its own
 * certificate, and runs a small server of its own making, and the platform's two ways of asking each fail it somewhere:
 * fetch can't be told to trust one certificate, and node:http's setTimeout counts only idle time on a socket already
 * connected, so a device that is off held its caller for the system's minute, while every caller wrote its own
 * 'error' listener, its own cast of the error to read its code, and its own body loop.
 *
 * requestDeviceText writes one request and reads its answer itself, over a connection of Socket's own made for it alone
 * and closed after (`Connection: close`, no pool), through the Socket in effect (Socket.ts), so a test that runs it
 * against a Socket of its own reaches no device. Its deadline is required and covers the connect, the TLS handshake,
 * the head and the body together, and its stop ends any of them. TLS trusts as Socket's does: the system's
 * authorities, the caller's, a certificate pinned by its fingerprint, or any certificate with a reason. It answers
 * Http.requestText's shape (HttpRequest.ts), its kinds and its words, so a caller branches on either the same way.
 *
 * The reader takes what devices write: a line ended by a bare line feed, a header the platform's Headers can't hold
 * (left out), a header folded onto a second line, interim 1xx heads (skipped), and a body by its length, by chunks, or
 * read to the close. A server that closes or resets the connection before its answer begins answers Unreachable with
 * code `ECONNRESET`, as Node says it, so a caller whose device takes a command and hangs up can tell that apart from a
 * refusal.
 */

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Socket } from '@nexus/source/protocols/Socket';
import type { SocketConnectionInterface } from '@nexus/source/protocols/SocketConnection';
import { socketCodeWords, type SocketFailureInterface } from '@nexus/source/protocols/SocketFailure';
import type { SocketTlsOptionsInterface } from '@nexus/source/protocols/SocketTls';
import { parseUrl } from '@nexus/source/protocols/Url';
import type { HttpMethodKindType } from '@nexus/source/protocols/http/HttpMethod';
import {
    type HttpRequestFailureInterface,
    type HttpRequestTextResultType,
    requestFailure,
} from '@nexus/source/protocols/http/HttpRequest';

export type HttpDeviceRequestMethodType = Exclude<HttpMethodKindType, 'ALL'>;

export interface HttpDeviceRequestOptionsInterface {
    // `GET` unless given.
    readonly method?: HttpDeviceRequestMethodType;
    /*
     * Headers to send, each name once. Host is the URL's unless given; Content-Length, Connection and
     * Transfer-Encoding are this call's own, so naming one is the caller's defect, as is a value holding a line break.
     */
    readonly headers?: Readonly<Record<string, string>>;
    // Sent as it is, or as UTF-8, with its length.
    readonly body?: string | Uint8Array;
    /*
     * How long connecting, the TLS handshake, the head and the whole body may take together, after which the request
     * answers TimedOut and its connection is closed. Required, since a device that is off otherwise holds the caller
     * for the system's own limit, which can be more than a minute.
     */
    readonly timeoutInMilliseconds: number;
    // Ends the request, wherever it is, when aborted, answering Stopped.
    readonly stop?: AbortSignal;
    // How an https URL's server is trusted, as Socket.connect trusts one; absent is the system's authorities. Given for
    // an http URL, it is the caller's defect.
    readonly tls?: SocketTlsOptionsInterface;
    // The most bytes the body may have, a positive whole number; a longer body answers TooLarge. Absent is no bound.
    readonly maximumBytes?: number;
    /*
     * Takes a chunked body whose server closes the connection where the next chunk belongs, rather than sending the
     * last chunk, as whole: for a device whose server ends every body that way. Absent, that answers BodyInterrupted.
     */
    readonly chunkedBodyMayEndByClosing?: boolean;
}

// The longest line of an answer's head, and the longest head, in bytes, past which the answer is taken for no HTTP.
const headLineBytesMost = 16_384;
const headBytesMost = 65_536;

// The longest line saying a chunk's size, its extensions included.
const chunkSizeLineBytesMost = 1_024;

// What a header's name may hold, a token, and what its value may, a byte string with no line break or NUL.
const headerNamePattern = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/u;
const headerValuePattern = /^[\t -~\u0080-ÿ]*$/u;

// The headers this call writes itself.
const ownHeaderNames: ReadonlySet<string> = new Set(['content-length', 'connection', 'transfer-encoding']);

// The status line: the version, then the status, ahead of a reason that is often missing.
const statusLinePattern = /^HTTP\/\d+(?:\.\d+)?\s+(\d{3})(?:\s|$)/u;

// What a connection's end before an answer is said as: Node's own code and words for it.
const closedBeforeAnswerCode = 'ECONNRESET';

// An answer's head: its status, and its headers, in the order they came.
interface HttpDeviceHeadInterface {
    readonly status: number;
    readonly headers: Headers;
}

// Refuses options that can't mean anything, the caller's defect.
function refuseUnlessUsable(url: URL, options: HttpDeviceRequestOptionsInterface): void {
    if(!Number.isFinite(options.timeoutInMilliseconds) || options.timeoutInMilliseconds < 0) {
        throw new RangeError(
            `timeoutInMilliseconds must be a finite number no less than zero, not ${String(options.timeoutInMilliseconds)}`,
        );
    }
    if(
        options.maximumBytes !== undefined &&
        (!Number.isSafeInteger(options.maximumBytes) || options.maximumBytes < 1)
    ) {
        throw new RangeError(`maximumBytes must be a positive whole number, not ${String(options.maximumBytes)}`);
    }
    if(options.tls !== undefined && url.protocol !== 'https:') {
        throw new TypeError(`tls is for an https URL, and ${url.origin} is not one`);
    }
    for(const [name, value] of Object.entries(options.headers ?? {})) {
        if(!headerNamePattern.test(name)) {
            throw new TypeError(`'${name}' is not a header name`);
        }
        if(ownHeaderNames.has(name.toLowerCase())) {
            throw new TypeError(`requestDeviceText writes ${name} itself`);
        }
        if(/[\r\n\0]/u.test(value)) {
            throw new TypeError(`the value of ${name} holds a line break or NUL`);
        }
    }
}

// The request's head as text: its line, Host, the caller's headers, the body's length, and Connection: close.
function requestHead(
    url: URL,
    method: HttpDeviceRequestMethodType,
    headers: Readonly<Record<string, string>>,
    bodyLength: number | undefined,
): string {
    const lines = [`${method} ${url.pathname}${url.search} HTTP/1.1`];
    const namesHost = Object.keys(headers).some(function(name) {
        return name.toLowerCase() === 'host';
    });
    if(!namesHost) {
        lines.push(`Host: ${url.host}`);
    }
    for(const [name, value] of Object.entries(headers)) {
        lines.push(`${name}: ${value}`);
    }
    // A method that carries a body says its length even when empty, as Node's own client does, so a server never
    // waits for one.
    const carriesBody = method === 'POST' || method === 'PUT' || method === 'PATCH';
    if(bodyLength !== undefined || carriesBody) {
        lines.push(`Content-Length: ${String(bodyLength ?? 0)}`);
    }
    lines.push('Connection: close', '', '');
    return lines.join('\r\n');
}

// The connection ended, by a close or a reset, after the request and before any answer.
function closedBeforeAnswer(url: URL): HttpRequestFailureInterface {
    return requestFailure('Unreachable', url, {
        code: closedBeforeAnswerCode,
        words: `the connection closed before an answer (${closedBeforeAnswerCode})`,
    });
}

// What a failure of the connection before the answer began means: the time or the stop, or a server not reached.
function failureBeforeAnswer(url: URL, failure: SocketFailureInterface): HttpRequestFailureInterface {
    // The system's own giving up has a code, and is a server not reached, as fetch says it.
    if(failure.failure === 'TimedOut' && failure.code === undefined) {
        return requestFailure('TimedOut', url, {});
    }
    if(failure.failure === 'Stopped') {
        return requestFailure('Stopped', url, {});
    }
    if(failure.code !== undefined) {
        return requestFailure('Unreachable', url, { code: failure.code, words: socketCodeWords(failure.code) });
    }
    if(failure.failure === 'Untrusted') {
        return requestFailure('Unreachable', url, { words: 'its certificate is not the one pinned' });
    }
    if(failure.failure === 'ClosedEarly') {
        return closedBeforeAnswer(url);
    }
    return requestFailure('Unreachable', url, {});
}

// What a failure of the connection once the answer began means, carrying the status it began with.
function failureInAnswer(url: URL, failure: SocketFailureInterface, status: number): HttpRequestFailureInterface {
    if(failure.failure === 'TimedOut' && failure.code === undefined) {
        return requestFailure('TimedOut', url, { status });
    }
    if(failure.failure === 'Stopped') {
        return requestFailure('Stopped', url, { status });
    }
    return requestFailure('BodyInterrupted', url, {
        status,
        ...(failure.code === undefined ? {} : { code: failure.code }),
    });
}

// An answer that isn't HTTP, as words say.
function notHttp(url: URL, words: string, status: number | undefined): HttpRequestFailureInterface {
    return requestFailure('Invalid', url, { words, ...(status === undefined ? {} : { status }) });
}

/*
 * Reads an answer's head: its status line, skipping the blank lines a server may send ahead of it, then its headers to
 * the blank line. An interim head, a 1xx other than 101, is skipped for the one after it.
 */
async function readHead(
    url: URL,
    connection: SocketConnectionInterface,
): Promise<HttpDeviceHeadInterface | HttpRequestFailureInterface> {
    let headByteCount = 0;
    while(true) {
        let status: number | undefined;
        // Each header as it came, a folded line joined onto the one before.
        const fields: [string, string][] = [];
        while(true) {
            const read = await connection.readLine({ maximumBytes: headLineBytesMost });
            if(read.outcome === 'Failure') {
                if(read.failure === 'TooLarge') {
                    return notHttp(url, `has a line longer than ${String(headLineBytesMost)} bytes`, status);
                }
                return status === undefined ? failureBeforeAnswer(url, read) : failureInAnswer(url, read, status);
            }
            if(read.ended) {
                return status === undefined
                    ? closedBeforeAnswer(url)
                    : requestFailure('BodyInterrupted', url, { status });
            }
            headByteCount += read.line.length + 2;
            if(headByteCount > headBytesMost) {
                return notHttp(url, `has a head longer than ${String(headBytesMost)} bytes`, status);
            }
            if(status === undefined) {
                if(read.line === '') {
                    continue;
                }
                const matched = statusLinePattern.exec(read.line);
                if(matched?.[1] === undefined) {
                    return notHttp(url, 'is not HTTP', undefined);
                }
                status = Number(matched[1]);
                continue;
            }
            if(read.line === '') {
                break;
            }
            const last = fields.at(-1);
            if((read.line.startsWith(' ') || read.line.startsWith('\t')) && last !== undefined) {
                last[1] = `${last[1]} ${read.line.trim()}`;
                continue;
            }
            const colon = read.line.indexOf(':');
            if(colon > 0) {
                fields.push([read.line.slice(0, colon).trim(), read.line.slice(colon + 1).trim()]);
            }
        }
        if(status >= 100 && status < 200 && status !== 101) {
            continue;
        }
        const headers = new Headers();
        for(const [name, value] of fields) {
            // A header Headers can't hold, as a name with a space or a value decoded past a byte, is left out.
            if(headerNamePattern.test(name) && headerValuePattern.test(value)) {
                headers.append(name, value);
            }
        }
        return { status, headers };
    }
}

// Whether an answer carries no body, whatever its headers say.
function answerHasNoBody(method: HttpDeviceRequestMethodType, status: number): boolean {
    return method === 'HEAD' || status === 204 || status === 304 || (status >= 100 && status < 200);
}

/*
 * Reads an answer's body, by chunks, by its length, or to the close, holding at most maximumBytes. The caller's own
 * leniency, chunkedBodyMayEndByClosing, decides a chunked body that ends with the connection.
 */
async function readBody(
    url: URL,
    connection: SocketConnectionInterface,
    head: HttpDeviceHeadInterface,
    method: HttpDeviceRequestMethodType,
    options: HttpDeviceRequestOptionsInterface,
): Promise<Uint8Array | HttpRequestFailureInterface> {
    if(answerHasNoBody(method, head.status)) {
        return new Uint8Array(0);
    }
    const pieces: Uint8Array[] = [];
    let byteCount = 0;
    const tooLarge = requestFailure('TooLarge', url, {
        status: head.status,
        ...(options.maximumBytes === undefined ? {} : { maximumBytes: options.maximumBytes }),
    });
    function fits(more: number): boolean {
        return options.maximumBytes === undefined || byteCount + more <= options.maximumBytes;
    }
    const cutOff = requestFailure('BodyInterrupted', url, { status: head.status });

    if(/chunked\s*$/iu.test(head.headers.get('transfer-encoding') ?? '')) {
        while(true) {
            const sizeLine = await connection.readLine({ maximumBytes: chunkSizeLineBytesMost });
            if(sizeLine.outcome === 'Failure') {
                return sizeLine.failure === 'TooLarge'
                    ? notHttp(url, 'has a chunk size line too long to be one', head.status)
                    : failureInAnswer(url, sizeLine, head.status);
            }
            if(sizeLine.ended) {
                return options.chunkedBodyMayEndByClosing === true ? concatenateBytes(pieces) : cutOff;
            }
            const sizeText = (sizeLine.line.split(';')[0] ?? '').trim();
            // A blank line between chunks, which a lenient server leaves, says nothing.
            if(sizeText === '') {
                continue;
            }
            const size = /^[0-9a-f]{1,13}$/iu.test(sizeText) ? Number.parseInt(sizeText, 16) : Number.NaN;
            if(!Number.isSafeInteger(size)) {
                return notHttp(url, `has a chunk size that is not one: '${sizeText}'`, head.status);
            }
            if(size === 0) {
                // The trailer's lines, read to its blank line or the close, and let go.
                while(true) {
                    const trailer = await connection.readLine({ maximumBytes: headLineBytesMost });
                    if(trailer.outcome === 'Failure' || trailer.ended || trailer.line === '') {
                        return concatenateBytes(pieces);
                    }
                }
            }
            if(!fits(size)) {
                return tooLarge;
            }
            const chunk = await connection.readBytes(size);
            if(chunk.outcome === 'Failure') {
                return failureInAnswer(url, chunk, head.status);
            }
            if(chunk.ended) {
                return cutOff;
            }
            pieces.push(chunk.bytes);
            byteCount += chunk.bytes.length;
            // The line break after a chunk's bytes; the close in its place ends the body as the next size's would.
            const after = await connection.readLine({ maximumBytes: chunkSizeLineBytesMost });
            if(after.outcome === 'Failure') {
                return failureInAnswer(url, after, head.status);
            }
            if(after.ended) {
                return options.chunkedBodyMayEndByClosing === true ? concatenateBytes(pieces) : cutOff;
            }
        }
    }

    const declared = head.headers.get('content-length')?.trim() ?? '';
    if(/^\d{1,15}$/u.test(declared)) {
        const length = Number(declared);
        if(!fits(length)) {
            return tooLarge;
        }
        const body = await connection.readBytes(length);
        if(body.outcome === 'Failure') {
            return failureInAnswer(url, body, head.status);
        }
        if(body.ended) {
            return length === 0 ? new Uint8Array(0) : cutOff;
        }
        return body.bytes;
    }

    // No length said, so the body is what comes before the close.
    while(true) {
        const piece = await connection.read();
        if(piece.outcome === 'Failure') {
            return failureInAnswer(url, piece, head.status);
        }
        if(piece.ended) {
            return concatenateBytes(pieces);
        }
        if(!fits(piece.bytes.length)) {
            return tooLarge;
        }
        pieces.push(piece.bytes);
        byteCount += piece.bytes.length;
    }
}

/**
 * Asks a device at the URL and reads its whole answer as UTF-8 text, within the deadline given, trusting its
 * certificate as tls says. Answers as Http.requestText does: a status is an answer, not a failure.
 *
 * @example
 * const answer = await requestDeviceText(`https://${hub.ipAddress}/Endpoints/${appId}/Connect`, {
 *     method: 'POST',
 *     timeoutInMilliseconds: 4_000,
 *     tls: { pinnedCertificateSha256: hub.certificateSha256 },
 * });
 * if(answer.outcome === 'Failure') return answer;
 */
export async function requestDeviceText(
    url: string | URL,
    options: HttpDeviceRequestOptionsInterface,
): Promise<HttpRequestTextResultType> {
    const parsed = parseUrl(typeof url === 'string' ? url : url.href);
    if(parsed.outcome === 'Failure' || (parsed.url.protocol !== 'http:' && parsed.url.protocol !== 'https:')) {
        return requestFailure('InvalidUrl', url, {});
    }
    const target = parsed.url;
    refuseUnlessUsable(target, options);
    const method = options.method ?? 'GET';
    const body = typeof options.body === 'string' ? utf8ToBytes(options.body) : options.body;
    const head = utf8ToBytes(requestHead(target, method, options.headers ?? {}, body?.length));
    const isHttps = target.protocol === 'https:';
    // An IPv6 host is written in brackets in a URL, and connected to without them.
    const host = target.hostname.replace(/^\[(.*)\]$/u, '$1');
    const port = target.port === '' ? (isHttps ? 443 : 80) : Number(target.port);
    // The status, once the head is read, for a deadline or a stop that ends the body to carry.
    let answeredStatus: number | undefined;

    const conversed = await Socket.converse(
        { host, port },
        async function(connection): Promise<{ readonly answered: HttpRequestTextResultType }> {
            const written = await connection.write(body === undefined ? head : concatenateBytes([head, body]));
            if(written.outcome === 'Failure') {
                return { answered: failureBeforeAnswer(target, written) };
            }
            const answerHead = await readHead(target, connection);
            if('outcome' in answerHead) {
                return { answered: answerHead };
            }
            answeredStatus = answerHead.status;
            const answerBody = await readBody(target, connection, answerHead, method, options);
            if(!(answerBody instanceof Uint8Array)) {
                return { answered: answerBody };
            }
            return {
                answered: {
                    outcome: 'Success',
                    // Decoded as Http.requestText decodes: UTF-8, a leading byte order mark dropped, a bad sequence
                    // replaced.
                    text: bytesToUtf8(answerBody),
                    status: answerHead.status,
                    ok: answerHead.status >= 200 && answerHead.status <= 299,
                    headers: answerHead.headers,
                },
            };
        },
        {
            timeoutInMilliseconds: options.timeoutInMilliseconds,
            ...(options.stop === undefined ? {} : { stop: options.stop }),
            ...(isHttps ? { tls: options.tls ?? true } : {}),
        },
    );
    if('answered' in conversed) {
        return conversed.answered;
    }
    // Connecting failed, or the deadline or the stop ended the conversation while it waited.
    return answeredStatus === undefined
        ? failureBeforeAnswer(target, conversed)
        : failureInAnswer(target, conversed, answeredStatus);
}
