/*
 * The house's one vocabulary for why a call into the system failed. The system says why in its own names: `POSIX`'s
 * (`ENOENT`, `EACCES`, `ECONNREFUSED`), the name resolvers' (`ENOTFOUND`, `EAI_AGAIN`, `ESERVFAIL`) and OpenSSL's for
 * a certificate (`CERT_HAS_EXPIRED`). Here each name is read once into a PascalCase kind, so File, Program, Socket and
 * Dns say the same word for the same reason. Each capability answers its own closed set, a part of this one, and reads
 * a name through failureKindFromSystemNameAmong, so a kind it never names reads as its Other. A failure keeps the
 * system's own name beside its kind, so reading a name into a kind loses nothing.
 *
 * One kind per distinct reaction. Names that are only different systems spelling the same fact share a kind (`ETIMEDOUT`
 * and the resolver's `ETIMEOUT` are both TimedOut). Names a person or a program would ever react to differently each get
 * a kind of their own: `EACCES` is fixed by changing a file's permissions and `EPERM` by privileges, so they are
 * AccessDenied and NotPermitted; a full disk and a spent quota are cleared by different people, so `ENOSPC` is DiskFull
 * and `EDQUOT` QuotaExceeded. A name added here is judged the same way: it joins a kind only if every caller would do
 * the same thing for it.
 *
 * This dictionary reads the names Node gives on a `POSIX` system. A world that isn't `POSIX` (Windows, a browser, a
 * simulation) reads its own words into these same kinds.
 */

/*
 * Why a call into the system failed, as a closed set, each kind with the names that say it:
 * - NotFound: nothing is at the path (`ENOENT`), no process has the id (`ESRCH`), or no host has the name
 *   (`ENOTFOUND`, `EAI_NONAME`).
 * - NoAddress: the host name exists, but has no address of the family asked for (`EAI_NODATA`, `ENODATA`).
 * - AccessDenied: the file's permissions don't let this process do it (`EACCES`), fixed by changing them.
 * - NotPermitted: the operation needs privileges this process doesn't hold, or the system's privacy protection refused
 *   it (`EPERM`).
 * - AlreadyExists: something is already at the path (`EEXIST`).
 * - NotDirectory: the path, or a part of it, isn't a directory where one must be (`ENOTDIR`).
 * - IsDirectory: a file's operation met a directory (`EISDIR`).
 * - NotEmpty: the directory holds entries (`ENOTEMPTY`).
 * - NotSocket: something other than a socket is at the path (`ENOTSOCK`).
 * - Refused: nothing accepts connections at the address (`ECONNREFUSED`).
 * - InUse: something already holds the address (`EADDRINUSE`).
 * - TimedOut: the system, or the DNS servers, gave up waiting (`ETIMEDOUT`, `ETIMEOUT`).
 * - Unreachable: the other machine can't be reached, or the DNS server for its name failed or refused the query
 *   (`EHOSTUNREACH`, `EHOSTDOWN`, `ESERVFAIL`, `EREFUSED`).
 * - NetworkUnreachable: this machine has no network, or no route out to the other's (`ENETDOWN`, `ENETUNREACH`).
 * - TryAgain: a temporary failure, its cause unknown, that the same call may not meet a moment later (`EAGAIN`,
 *   `EWOULDBLOCK`, and the resolver's `EAI_AGAIN`, which never says the name doesn't exist).
 * - Interrupted: a signal arrived before the call was done (`EINTR`).
 * - DiskFull: the volume has no space left (`ENOSPC`).
 * - QuotaExceeded: the user's share of the volume is spent, though the volume itself may have room (`EDQUOT`).
 * - ReadOnly: the volume is mounted read-only (`EROFS`).
 * - TooManyOpen: this process holds as many open files as it may (`EMFILE`).
 * - TooManyOpenInSystem: the whole system holds as many open files as it may (`ENFILE`).
 * - CrossesDevices: a move or a link would cross from one volume to another (`EXDEV`).
 * - NameTooLong: the path, or a name in it, is longer than the system allows (`ENAMETOOLONG`).
 * - LinkLoop: following the path's symbolic links goes around in a loop, or too deep (`ELOOP`).
 * - ArgumentsTooLong: a program's arguments and environment together are larger than the system allows (`E2BIG`).
 * - NotExecutable: the file is not a program the system can run (`ENOEXEC`).
 * - ReaderGone: what was being written to has no reader any more (`EPIPE`).
 * - Reset: the peer reset the connection, or this side aborted it (`ECONNRESET`, `ECONNABORTED`).
 * - Busy: something else is using what the call needs (`EBUSY`).
 * - DeviceFailed: the disk or the device under the call failed to read or write (`EIO`).
 * - Untrusted: the other side's certificate isn't one the connection trusts, for the reason untrustedBecauseFromSystemName
 *   reads from the same name (OpenSSL's `CERT_HAS_EXPIRED`, `DEPTH_ZERO_SELF_SIGNED_CERT`, and the rest).
 * - Other: every name not above.
 */
export type SystemFailureKindType =
    | 'NotFound'
    | 'NoAddress'
    | 'AccessDenied'
    | 'NotPermitted'
    | 'AlreadyExists'
    | 'NotDirectory'
    | 'IsDirectory'
    | 'NotEmpty'
    | 'NotSocket'
    | 'Refused'
    | 'InUse'
    | 'TimedOut'
    | 'Unreachable'
    | 'NetworkUnreachable'
    | 'TryAgain'
    | 'Interrupted'
    | 'DiskFull'
    | 'QuotaExceeded'
    | 'ReadOnly'
    | 'TooManyOpen'
    | 'TooManyOpenInSystem'
    | 'CrossesDevices'
    | 'NameTooLong'
    | 'LinkLoop'
    | 'ArgumentsTooLong'
    | 'NotExecutable'
    | 'ReaderGone'
    | 'Reset'
    | 'Busy'
    | 'DeviceFailed'
    | 'Untrusted'
    | 'Other';

/*
 * Why a certificate isn't trusted, beside the kind Untrusted:
 * - Expired: it is past its dates (`CERT_HAS_EXPIRED`).
 * - NotYetValid: its dates haven't begun (`CERT_NOT_YET_VALID`).
 * - SelfSigned: it, or the chain it comes in, is signed by itself (`DEPTH_ZERO_SELF_SIGNED_CERT`,
 *   `SELF_SIGNED_CERT_IN_CHAIN`).
 * - UnknownIssuer: no authority the connection trusts signed it (`UNABLE_TO_GET_ISSUER_CERT`,
 *   `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `CERT_UNTRUSTED`).
 * - NameMismatch: it is made out to another name (`ERR_TLS_CERT_ALTNAME_INVALID`).
 * - Revoked: its authority revoked it (`CERT_REVOKED`).
 * - SignatureInvalid: its signature doesn't verify, from tampering or corruption (`CERT_SIGNATURE_FAILURE`).
 * - Other: every other reason, as a chain too long, or a certificate that isn't the one pinned.
 */
export type SystemFailureUntrustedBecauseType =
    | 'Expired'
    | 'NotYetValid'
    | 'SelfSigned'
    | 'UnknownIssuer'
    | 'NameMismatch'
    | 'Revoked'
    | 'SignatureInvalid'
    | 'Other';

// The reason each name OpenSSL gives a certificate it doesn't trust says, and Node's own name for one made out to
// another name. Every one of these names is Untrusted.
const untrustedBecauseOfSystemName: ReadonlyMap<string, SystemFailureUntrustedBecauseType> = new Map([
    ['CERT_HAS_EXPIRED', 'Expired'],
    ['CERT_NOT_YET_VALID', 'NotYetValid'],
    ['DEPTH_ZERO_SELF_SIGNED_CERT', 'SelfSigned'],
    ['SELF_SIGNED_CERT_IN_CHAIN', 'SelfSigned'],
    ['UNABLE_TO_GET_ISSUER_CERT', 'UnknownIssuer'],
    ['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UnknownIssuer'],
    ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UnknownIssuer'],
    ['CERT_UNTRUSTED', 'UnknownIssuer'],
    ['ERR_TLS_CERT_ALTNAME_INVALID', 'NameMismatch'],
    ['CERT_REVOKED', 'Revoked'],
    ['CERT_SIGNATURE_FAILURE', 'SignatureInvalid'],
    ['CERT_CHAIN_TOO_LONG', 'Other'],
]);

// The kind each name says; a name not here is Other. A map rather than an object, so a name such as `constructor` reads
// nothing from a prototype.
const kindOfSystemName: ReadonlyMap<string, SystemFailureKindType> = new Map<string, SystemFailureKindType>([
    ['ENOENT', 'NotFound'],
    ['ESRCH', 'NotFound'],
    ['ENOTFOUND', 'NotFound'],
    ['EAI_NONAME', 'NotFound'],
    ['EAI_NODATA', 'NoAddress'],
    ['ENODATA', 'NoAddress'],
    ['EACCES', 'AccessDenied'],
    ['EPERM', 'NotPermitted'],
    ['EEXIST', 'AlreadyExists'],
    ['ENOTDIR', 'NotDirectory'],
    ['EISDIR', 'IsDirectory'],
    ['ENOTEMPTY', 'NotEmpty'],
    ['ENOTSOCK', 'NotSocket'],
    ['ECONNREFUSED', 'Refused'],
    ['EADDRINUSE', 'InUse'],
    ['ETIMEDOUT', 'TimedOut'],
    ['ETIMEOUT', 'TimedOut'],
    ['EHOSTUNREACH', 'Unreachable'],
    ['EHOSTDOWN', 'Unreachable'],
    ['ESERVFAIL', 'Unreachable'],
    ['EREFUSED', 'Unreachable'],
    ['ENETUNREACH', 'NetworkUnreachable'],
    ['ENETDOWN', 'NetworkUnreachable'],
    ['EAGAIN', 'TryAgain'],
    ['EWOULDBLOCK', 'TryAgain'],
    ['EAI_AGAIN', 'TryAgain'],
    ['EINTR', 'Interrupted'],
    ['ENOSPC', 'DiskFull'],
    ['EDQUOT', 'QuotaExceeded'],
    ['EROFS', 'ReadOnly'],
    ['EMFILE', 'TooManyOpen'],
    ['ENFILE', 'TooManyOpenInSystem'],
    ['EXDEV', 'CrossesDevices'],
    ['ENAMETOOLONG', 'NameTooLong'],
    ['ELOOP', 'LinkLoop'],
    ['E2BIG', 'ArgumentsTooLong'],
    ['ENOEXEC', 'NotExecutable'],
    ['EPIPE', 'ReaderGone'],
    ['ECONNRESET', 'Reset'],
    ['ECONNABORTED', 'Reset'],
    ['EBUSY', 'Busy'],
    ['EIO', 'DeviceFailed'],
    ...Array.from(untrustedBecauseOfSystemName.keys(), function(name): [string, SystemFailureKindType] {
        return [name, 'Untrusted'];
    }),
]);

// The kind a system's own name for a failure says: `ENOENT` is NotFound, `EACCES` AccessDenied, any name not known Other.
export function failureKindFromSystemName(name: string): SystemFailureKindType {
    return kindOfSystemName.get(name) ?? 'Other';
}

// Why a certificate isn't trusted, by the name a connection's failure gave: `CERT_HAS_EXPIRED` is Expired, any other Other.
export function untrustedBecauseFromSystemName(name: string): SystemFailureUntrustedBecauseType {
    return untrustedBecauseOfSystemName.get(name) ?? 'Other';
}

// Whether kind is one of kinds.
function isKindAmong<KindType extends SystemFailureKindType>(
    kind: SystemFailureKindType,
    kinds: readonly KindType[],
): kind is KindType {
    return kinds.some(function(among) {
        return among === kind;
    });
}

/*
 * The kind a system's own name says, among the kinds a capability answers, or Other for a kind it doesn't: Program,
 * answering NotFound, AccessDenied and NotPermitted, reads `ENOENT` as NotFound and `ENOSPC` as Other.
 */
export function failureKindFromSystemNameAmong<KindType extends SystemFailureKindType>(
    name: string,
    kinds: readonly KindType[],
): KindType | 'Other' {
    const kind = failureKindFromSystemName(name);
    return isKindAmong(kind, kinds) ? kind : 'Other';
}
