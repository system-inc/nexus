/*
 * What a socket call answers when the world says no: a failure in Adamic's host shape, `{ outcome: 'Failure', failure,
 * message, code, untrustedBecause, text }`, which Assert.failed reads. Node says these with an `'error'` event on the socket, a callback's
 * error or a throw, depending on the call and the moment, so every caller grew its own `settled` flag and its own cast
 * of the error to read its code. Here each is mapped once, from the system's code and never its message, to a closed
 * set of kinds a caller can branch on.
 */

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type { SystemFailureUntrustedBecauseType } from '@nexus/source/system/SystemFailure';
import { failureKindFromSystemNameAmong, untrustedBecauseFromSystemName } from '@nexus/source/system/SystemFailure';

/*
 * Why a socket call failed, as a closed set:
 * - Refused: nothing accepts connections at the address (`ECONNREFUSED`), as at a port nothing listens on, or at a
 *   socket file a server that has gone left behind.
 * - NotFound: nothing is at the path (`ENOENT`), or no host has the name (`ENOTFOUND`, `EAI_NONAME`).
 * - NoAddress: the host name exists, but has no address of the family asked for (`EAI_NODATA`).
 * - NotSocket: something other than a socket is at the path (`ENOTSOCK`), which serving leaves in place.
 * - AccessDenied: the permissions of the socket file, or of a directory on the way to it, don't let this process use it
 *   (`EACCES`).
 * - NotPermitted: the address needs privileges this process doesn't hold (`EPERM`).
 * - Unreachable: no route reaches the other machine, or this host doesn't have the address to bind (`EHOSTUNREACH`,
 *   `EHOSTDOWN`, `EADDRNOTAVAIL`).
 * - NetworkUnreachable: this machine has no network, or no route out to the other's (`ENETDOWN`, `ENETUNREACH`).
 * - TryAgain: the host's name couldn't be looked up just now, for a reason the resolver didn't say (`EAI_AGAIN`).
 * - Untrusted: the server's certificate isn't one the connection trusts: not signed by an authority it trusts, past
 *   its dates, for another name, or not the certificate pinned; untrustedBecause says which.
 * - TimedOut: the time allowed passed first: for connecting, for one read, or for a whole conversation (`ETIMEDOUT`
 *   too, the system's own giving up).
 * - Stopped: the caller's stop was aborted, or the connection was closed on this side, before the call was done.
 * - Reset: the peer reset the connection, or it was aborted (`ECONNRESET`, `ECONNABORTED`).
 * - ReaderGone: a write found the peer no longer reading (`EPIPE`).
 * - ClosedEarly: the peer closed the connection before what was being read was whole, as in the middle of a frame, or
 *   a write came after the connection had closed (Node's `ERR_STREAM_DESTROYED`, `ERR_STREAM_WRITE_AFTER_END`).
 * - TooManyOpen: this process holds as many open files as it may, so no socket could be opened (`EMFILE`).
 * - TooLarge: a frame or a line is longer than the maximumBytes asked for. The connection is closed then, since what
 *   follows can't be told apart from the rest of the frame.
 * - Invalid: a line isn't JSON, or isn't the shape asked for; the failure carries the line in text.
 * - InUse: a server already holds the address (`EADDRINUSE`), or something answers at the socket path to serve.
 * - Other: any other code, named in the message and in code.
 */
export type SocketFailureKindType =
    | 'Refused'
    | 'NotFound'
    | 'NoAddress'
    | 'NotSocket'
    | 'AccessDenied'
    | 'NotPermitted'
    | 'Unreachable'
    | 'NetworkUnreachable'
    | 'TryAgain'
    | 'Untrusted'
    | 'TimedOut'
    | 'Stopped'
    | 'Reset'
    | 'ReaderGone'
    | 'ClosedEarly'
    | 'TooManyOpen'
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
    // Why the certificate isn't trusted, for Untrusted, read from code, or Other for a certificate that isn't the one
    // pinned; undefined for every other kind.
    readonly untrustedBecause: SystemFailureUntrustedBecauseType | undefined;
    // The line that wasn't JSON or the shape asked for, for Invalid, so the caller can say what came; empty otherwise.
    readonly text: string;
}

// A call's answer: a success carrying the call's own fields, or a failure saying why.
export type SocketResultType<Fields extends object = object> =
    ({ readonly outcome: 'Success' } & Fields) | SocketFailureInterface;

// Where a socket is, by the path of a Unix socket, or by a host and a port.
export type SocketAddressType = { readonly path: string } | { readonly host: string; readonly port: number };

// The kinds of the shared dictionary a socket's code may say, as `ECONNREFUSED` says Refused; any other reads as Other.
const socketKindsFromSystem = [
    'Refused',
    'NotFound',
    'NoAddress',
    'NotSocket',
    'AccessDenied',
    'NotPermitted',
    'Unreachable',
    'NetworkUnreachable',
    'TryAgain',
    'Untrusted',
    'TimedOut',
    'Reset',
    'ReaderGone',
    'TooManyOpen',
    'InUse',
] as const satisfies readonly SocketFailureKindType[];

/*
 * The codes a socket reads its own way, before the shared dictionary: an address this host doesn't have to bind, and
 * Node's own names for a write after the connection had closed. A map rather than an object, so a code such as
 * `constructor` reads nothing from a prototype.
 */
const socketKindOfCode: ReadonlyMap<string, SocketFailureKindType> = new Map<string, SocketFailureKindType>([
    ['EADDRNOTAVAIL', 'Unreachable'],
    ['ERR_STREAM_DESTROYED', 'ClosedEarly'],
    ['ERR_STREAM_WRITE_AFTER_END', 'ClosedEarly'],
]);

// The kind a code says for a socket: its own reading first, then the shared dictionary's.
function socketFailureKindOfCode(code: string): SocketFailureKindType {
    return socketKindOfCode.get(code) ?? failureKindFromSystemNameAmong(code, socketKindsFromSystem);
}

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

// Why a failure of the kind given isn't trusted, by its code, or Other with none, as for a certificate not the one
// pinned; undefined for a kind but Untrusted.
function untrustedBecauseOf(
    failure: SocketFailureKindType,
    code: string | undefined,
): SystemFailureUntrustedBecauseType | undefined {
    if(failure !== 'Untrusted') {
        return undefined;
    }
    return code === undefined ? 'Other' : untrustedBecauseFromSystemName(code);
}

// A failure of the kind given, saying message.
export function socketFailure(
    failure: SocketFailureKindType,
    message: string,
    details: { readonly code?: string | undefined; readonly text?: string } = {},
): SocketFailureInterface {
    return {
        outcome: 'Failure',
        failure,
        message,
        code: details.code,
        untrustedBecause: untrustedBecauseOf(failure, details.code),
        text: details.text ?? '',
    };
}

/*
 * The failure a system's own name for why means, its message the doing given followed by the name's words:
 * socketFailureOfCode('ECONNREFUSED', 'cannot connect to 127.0.0.1:9', said) says "cannot connect to 127.0.0.1:9:
 * connection refused (ECONNREFUSED)". A failure the system gave no name is Other, named by said, its own words for it.
 */
export function socketFailureOfCode(code: string | undefined, doing: string, said: string): SocketFailureInterface {
    if(code === undefined) {
        return socketFailure('Other', `${doing}: ${said}`);
    }
    return socketFailure(socketFailureKindOfCode(code), `${doing}: ${socketCodeWords(code)}`, { code });
}

/*
 * The failure an error Node told about a socket means, by its code, as socketFailureOfCode reads it. Node tells a
 * socket's errors through an event, so there is no caller to throw a stray one to, and an error with no code is Other,
 * named by its message.
 */
export function socketFailureOfError(error: unknown, doing: string): SocketFailureInterface {
    if(!isErrorNumberException(error)) {
        return socketFailureOfCode(undefined, doing, Error.isError(error) ? error.message : String(error));
    }
    return socketFailureOfCode(error.code, doing, error.message);
}
