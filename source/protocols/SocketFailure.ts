/*
 * What a socket call answers when the world says no: a failure in Adamic's host shape, `{ outcome: 'Failure', failure,
 * message, code, text }`, which Assert.failed reads. Node says these with an `'error'` event on the socket, a callback's
 * error or a throw, depending on the call and the moment, so every caller grew its own `settled` flag and its own cast
 * of the error to read its code. Here each is mapped once, from the system's code and never its message, to a closed
 * set of kinds a caller can branch on.
 */

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';

/*
 * Why a socket call failed, as a closed set:
 * - Refused: nothing accepts connections at the address (`ECONNREFUSED`), as at a port nothing listens on, or at a
 *   socket file a server that has gone left behind.
 * - NotFound: nothing is at the path (`ENOENT`), or no host has the name (`ENOTFOUND`).
 * - NotSocket: something other than a socket is at the path (`ENOTSOCK`), which serving leaves in place.
 * - NotPermitted: the system refused this process the address (`EACCES`, `EPERM`).
 * - Unreachable: no route reaches the host, or its name couldn't be looked up just now (`EHOSTUNREACH`, `ENETUNREACH`,
 *   `EHOSTDOWN`, `EAI_AGAIN`).
 * - Untrusted: the server's certificate isn't one the connection trusts: not signed by an authority it trusts, past
 *   its dates, for another name, or not the certificate pinned.
 * - TimedOut: the time allowed passed first: for connecting, for one read, or for a whole conversation (`ETIMEDOUT`
 *   too, the system's own giving up).
 * - Stopped: the caller's stop was aborted, or the connection was closed on this side, before the call was done.
 * - Interrupted: the connection ended or failed partway: the peer closed it in the middle of a frame, or reset it
 *   (`ECONNRESET`, `EPIPE`), or a write couldn't be made.
 * - TooLarge: a frame or a line is longer than the maximumBytes asked for. The connection is closed then, since what
 *   follows can't be told apart from the rest of the frame.
 * - Invalid: a line isn't JSON, or isn't the shape asked for; the failure carries the line in text.
 * - InUse: a server already holds the address (`EADDRINUSE`), or something answers at the socket path to serve.
 * - Other: any other code, named in the message and in code.
 */
export type SocketFailureKindType =
    | 'Refused'
    | 'NotFound'
    | 'NotSocket'
    | 'NotPermitted'
    | 'Unreachable'
    | 'Untrusted'
    | 'TimedOut'
    | 'Stopped'
    | 'Interrupted'
    | 'TooLarge'
    | 'Invalid'
    | 'InUse'
    | 'Other';

export interface SocketFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: SocketFailureKindType;
    // Names the address: "cannot connect to /run/hub.socket: connection refused (ECONNREFUSED)".
    readonly message: string;
    // The system's name for what went wrong, as Node gave it (`ECONNREFUSED`, `DEPTH_ZERO_SELF_SIGNED_CERT`); undefined
    // when there was none, as for a stop, a deadline or a frame cut off by a clean close.
    readonly code: string | undefined;
    // The line that wasn't JSON or the shape asked for, for Invalid, so the caller can say what came; empty otherwise.
    readonly text: string;
}

// A call's answer: a success carrying the call's own fields, or a failure saying why.
export type SocketResultType<Fields extends object = object> =
    ({ readonly outcome: 'Success' } & Fields) | SocketFailureInterface;

// Where a socket is, by the path of a Unix socket, or by a host and a port.
export type SocketAddressType = { readonly path: string } | { readonly host: string; readonly port: number };

// The codes each kind other than Other is said in; a code not here is Other.
const kindOfCode: Readonly<Partial<Record<string, SocketFailureKindType>>> = {
    ECONNREFUSED: 'Refused',
    ENOENT: 'NotFound',
    ENOTFOUND: 'NotFound',
    EAI_NONAME: 'NotFound',
    EAI_NODATA: 'NotFound',
    ENOTSOCK: 'NotSocket',
    EACCES: 'NotPermitted',
    EPERM: 'NotPermitted',
    EHOSTUNREACH: 'Unreachable',
    ENETUNREACH: 'Unreachable',
    EHOSTDOWN: 'Unreachable',
    ENETDOWN: 'Unreachable',
    EADDRNOTAVAIL: 'Unreachable',
    EAI_AGAIN: 'Unreachable',
    ETIMEDOUT: 'TimedOut',
    ECONNRESET: 'Interrupted',
    ECONNABORTED: 'Interrupted',
    EPIPE: 'Interrupted',
    ERR_STREAM_DESTROYED: 'Interrupted',
    ERR_STREAM_WRITE_AFTER_END: 'Interrupted',
    EADDRINUSE: 'InUse',
    // The codes OpenSSL gives a certificate it doesn't trust, and Node's own for one made out to another name.
    DEPTH_ZERO_SELF_SIGNED_CERT: 'Untrusted',
    SELF_SIGNED_CERT_IN_CHAIN: 'Untrusted',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'Untrusted',
    UNABLE_TO_GET_ISSUER_CERT: 'Untrusted',
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'Untrusted',
    CERT_HAS_EXPIRED: 'Untrusted',
    CERT_NOT_YET_VALID: 'Untrusted',
    CERT_REVOKED: 'Untrusted',
    CERT_UNTRUSTED: 'Untrusted',
    CERT_SIGNATURE_FAILURE: 'Untrusted',
    CERT_CHAIN_TOO_LONG: 'Untrusted',
    ERR_TLS_CERT_ALTNAME_INVALID: 'Untrusted',
};

// The words a few common codes are said in; any other code is named as it is.
const codeWords: Readonly<Partial<Record<string, string>>> = {
    ECONNREFUSED: 'connection refused',
    ENOENT: 'no such file',
    ENOTFOUND: 'no such host',
    ENOTSOCK: 'not a socket',
    EACCES: 'permission denied',
    EPERM: 'permission denied',
    EHOSTUNREACH: 'no route to the host',
    ENETUNREACH: 'the network is unreachable',
    EAI_AGAIN: 'the host name could not be looked up',
    ETIMEDOUT: 'the connection timed out',
    ECONNRESET: 'connection reset',
    EPIPE: 'the peer stopped reading',
    EADDRINUSE: 'address in use',
    DEPTH_ZERO_SELF_SIGNED_CERT: 'its certificate is self-signed',
    SELF_SIGNED_CERT_IN_CHAIN: 'its certificate is signed by an authority not trusted',
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'its certificate is signed by an authority not trusted',
    CERT_HAS_EXPIRED: 'its certificate has expired',
    ERR_TLS_CERT_ALTNAME_INVALID: 'its certificate is for another name',
};

// How an address is named in a message: its path, or its host and port, an IPv6 host in brackets as a URL writes it.
export function socketAddressWords(address: SocketAddressType): string {
    if('path' in address) {
        return address.path;
    }
    return address.host.includes(':')
        ? `[${address.host}]:${String(address.port)}`
        : `${address.host}:${String(address.port)}`;
}

// What a code is said in after a colon: its words and the code, or the code alone.
export function socketCodeWords(code: string | undefined): string {
    if(code === undefined) {
        return 'failed';
    }
    const words = codeWords[code];
    return words === undefined ? `failed (${code})` : `${words} (${code})`;
}

// A failure of the kind given, saying message.
export function socketFailure(
    failure: SocketFailureKindType,
    message: string,
    details: { readonly code?: string | undefined; readonly text?: string } = {},
): SocketFailureInterface {
    return { outcome: 'Failure', failure, message, code: details.code, text: details.text ?? '' };
}

/*
 * The failure an error Node told about a socket means, by its code, its message the doing given followed by the code's
 * words: socketFailureOfError(error, 'cannot connect to 127.0.0.1:9') says "cannot connect to 127.0.0.1:9: connection
 * refused (ECONNREFUSED)". Node tells a socket's errors through an event, so there is no caller to throw a stray one to,
 * and an error with no code is Other, named by its message.
 */
export function socketFailureOfError(error: unknown, doing: string): SocketFailureInterface {
    if(!isErrorNumberException(error) || error.code === undefined) {
        const said = Error.isError(error) ? error.message : String(error);
        return socketFailure('Other', `${doing}: ${said}`);
    }
    return socketFailure(kindOfCode[error.code] ?? 'Other', `${doing}: ${socketCodeWords(error.code)}`, {
        code: error.code,
    });
}
