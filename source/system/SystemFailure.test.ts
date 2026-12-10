/*
 * Holds the shared dictionary to reading each system name into the kind the house names it by, an unknown name into
 * Other, a certificate's name into why it isn't trusted, and a capability's reading to the kinds it answers.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    failureKindFromSystemName,
    failureKindFromSystemNameAmong,
    untrustedBecauseFromSystemName,
} from '@nexus/source/system/SystemFailure';
import { Test } from '@nexus/source/testing/Test';

Test.group('failureKindFromSystemName', function() {
    Test.table(
        'reads each system name into the kind that says it',
        [
            { name: 'ENOENT', kind: 'NotFound' },
            { name: 'ESRCH', kind: 'NotFound' },
            { name: 'ENOTFOUND', kind: 'NotFound' },
            { name: 'EAI_NONAME', kind: 'NotFound' },
            { name: 'EAI_NODATA', kind: 'NoAddress' },
            { name: 'ENODATA', kind: 'NoAddress' },
            { name: 'EACCES', kind: 'AccessDenied' },
            { name: 'EPERM', kind: 'NotPermitted' },
            { name: 'EEXIST', kind: 'AlreadyExists' },
            { name: 'ENOTDIR', kind: 'NotDirectory' },
            { name: 'EISDIR', kind: 'IsDirectory' },
            { name: 'ENOTEMPTY', kind: 'NotEmpty' },
            { name: 'ENOTSOCK', kind: 'NotSocket' },
            { name: 'ECONNREFUSED', kind: 'Refused' },
            { name: 'EADDRINUSE', kind: 'InUse' },
            { name: 'ETIMEDOUT', kind: 'TimedOut' },
            { name: 'ETIMEOUT', kind: 'TimedOut' },
            { name: 'EHOSTUNREACH', kind: 'Unreachable' },
            { name: 'EHOSTDOWN', kind: 'Unreachable' },
            { name: 'ESERVFAIL', kind: 'Unreachable' },
            { name: 'EREFUSED', kind: 'Unreachable' },
            { name: 'ENETUNREACH', kind: 'NetworkUnreachable' },
            { name: 'ENETDOWN', kind: 'NetworkUnreachable' },
            { name: 'EAGAIN', kind: 'TryAgain' },
            { name: 'EWOULDBLOCK', kind: 'TryAgain' },
            { name: 'EAI_AGAIN', kind: 'TryAgain' },
            { name: 'EINTR', kind: 'Interrupted' },
            { name: 'ENOSPC', kind: 'DiskFull' },
            { name: 'EDQUOT', kind: 'QuotaExceeded' },
            { name: 'EROFS', kind: 'ReadOnly' },
            { name: 'EMFILE', kind: 'TooManyOpen' },
            { name: 'ENFILE', kind: 'TooManyOpenInSystem' },
            { name: 'EXDEV', kind: 'CrossesDevices' },
            { name: 'ENAMETOOLONG', kind: 'NameTooLong' },
            { name: 'ELOOP', kind: 'LinkLoop' },
            { name: 'E2BIG', kind: 'ArgumentsTooLong' },
            { name: 'ENOEXEC', kind: 'NotExecutable' },
            { name: 'EPIPE', kind: 'ReaderGone' },
            { name: 'ECONNRESET', kind: 'Reset' },
            { name: 'ECONNABORTED', kind: 'Reset' },
            { name: 'EBUSY', kind: 'Busy' },
            { name: 'EIO', kind: 'DeviceFailed' },
            { name: 'CERT_HAS_EXPIRED', kind: 'Untrusted' },
            { name: 'CERT_CHAIN_TOO_LONG', kind: 'Untrusted' },
            { name: 'ERR_TLS_CERT_ALTNAME_INVALID', kind: 'Untrusted' },
        ] as const,
        function(_, row) {
            Assert.equal(failureKindFromSystemName(row.name), row.kind);
        },
    );

    Test.case('reads a name it does not know as Other, a prototype member included', function() {
        Assert.equal(failureKindFromSystemName('ENOTSUP'), 'Other');
        Assert.equal(failureKindFromSystemName('ERR_FS_EISDIR'), 'Other');
        Assert.equal(failureKindFromSystemName(''), 'Other');
        Assert.equal(failureKindFromSystemName('constructor'), 'Other');
        Assert.equal(failureKindFromSystemName('enoent'), 'Other');
    });
});

Test.group('untrustedBecauseFromSystemName', function() {
    Test.table(
        'reads why a certificate is not trusted from its name',
        [
            { name: 'CERT_HAS_EXPIRED', because: 'Expired' },
            { name: 'CERT_NOT_YET_VALID', because: 'NotYetValid' },
            { name: 'DEPTH_ZERO_SELF_SIGNED_CERT', because: 'SelfSigned' },
            { name: 'SELF_SIGNED_CERT_IN_CHAIN', because: 'SelfSigned' },
            { name: 'UNABLE_TO_GET_ISSUER_CERT', because: 'UnknownIssuer' },
            { name: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', because: 'UnknownIssuer' },
            { name: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', because: 'UnknownIssuer' },
            { name: 'CERT_UNTRUSTED', because: 'UnknownIssuer' },
            { name: 'ERR_TLS_CERT_ALTNAME_INVALID', because: 'NameMismatch' },
            { name: 'CERT_REVOKED', because: 'Revoked' },
            { name: 'CERT_SIGNATURE_FAILURE', because: 'SignatureInvalid' },
            { name: 'CERT_CHAIN_TOO_LONG', because: 'Other' },
            { name: 'ECONNREFUSED', because: 'Other' },
        ] as const,
        function(_, row) {
            Assert.equal(untrustedBecauseFromSystemName(row.name), row.because);
        },
    );
});

Test.group('failureKindFromSystemNameAmong', function() {
    Test.case('answers the kind when the capability names it', function() {
        Assert.equal(failureKindFromSystemNameAmong('ENOENT', ['NotFound', 'NotPermitted']), 'NotFound');
        Assert.equal(failureKindFromSystemNameAmong('EPERM', ['NotFound', 'NotPermitted']), 'NotPermitted');
    });

    Test.case('answers Other for a kind the capability does not name', function() {
        Assert.equal(failureKindFromSystemNameAmong('EACCES', ['NotFound', 'NotPermitted']), 'Other');
        Assert.equal(failureKindFromSystemNameAmong('ENOSPC', ['NotFound', 'NotPermitted']), 'Other');
        Assert.equal(failureKindFromSystemNameAmong('EUNKNOWN', ['NotFound']), 'Other');
    });
});
