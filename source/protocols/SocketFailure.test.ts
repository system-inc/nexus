/*
 * Holds a socket's reading of the codes Node gives it: the shared dictionary's kind for a code a socket answers, the
 * socket's own reading of a connection cut partway, why a certificate isn't trusted, and Other for anything else.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { socketFailureOfError } from '@nexus/source/protocols/SocketFailure';
import { Test } from '@nexus/source/testing/Test';

// An error as Node tells one about a socket, with the system's code.
function socketError(code: string): Error {
    return Object.assign(new Error(`connect ${code} 192.0.2.1:80`), { code });
}

Test.group('socketFailureOfError', function() {
    // Each row is named by the code it reads.
    Test.table(
        'reads the kind from the code',
        [
            { name: 'ECONNREFUSED', failure: 'Refused' },
            { name: 'ENOTFOUND', failure: 'NotFound' },
            { name: 'EAI_NODATA', failure: 'NoAddress' },
            { name: 'EACCES', failure: 'AccessDenied' },
            { name: 'EPERM', failure: 'NotPermitted' },
            { name: 'EHOSTUNREACH', failure: 'Unreachable' },
            { name: 'EADDRNOTAVAIL', failure: 'Unreachable' },
            { name: 'ENETUNREACH', failure: 'NetworkUnreachable' },
            { name: 'EAI_AGAIN', failure: 'TryAgain' },
            { name: 'ETIMEDOUT', failure: 'TimedOut' },
            { name: 'ECONNRESET', failure: 'Reset' },
            { name: 'ECONNABORTED', failure: 'Reset' },
            { name: 'EPIPE', failure: 'ReaderGone' },
            { name: 'ERR_STREAM_DESTROYED', failure: 'ClosedEarly' },
            { name: 'ERR_STREAM_WRITE_AFTER_END', failure: 'ClosedEarly' },
            { name: 'EMFILE', failure: 'TooManyOpen' },
            { name: 'EINTR', failure: 'Other' },
            { name: 'EADDRINUSE', failure: 'InUse' },
            { name: 'ENOSPC', failure: 'Other' },
            { name: 'constructor', failure: 'Other' },
        ] as const,
        function(_, row) {
            const failure = socketFailureOfError(socketError(row.name), 'cannot connect to 192.0.2.1:80');
            Assert.equal(failure.failure, row.failure);
            Assert.equal(failure.code, row.name);
            Assert.equal(failure.untrustedBecause, undefined);
        },
    );

    Test.table(
        'reads why a certificate is not trusted beside the kind Untrusted',
        [
            { name: 'CERT_HAS_EXPIRED', untrustedBecause: 'Expired' },
            { name: 'SELF_SIGNED_CERT_IN_CHAIN', untrustedBecause: 'SelfSigned' },
            { name: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', untrustedBecause: 'UnknownIssuer' },
            { name: 'CERT_SIGNATURE_FAILURE', untrustedBecause: 'SignatureInvalid' },
            { name: 'CERT_CHAIN_TOO_LONG', untrustedBecause: 'Other' },
        ] as const,
        function(_, row) {
            const failure = socketFailureOfError(socketError(row.name), 'cannot connect to 192.0.2.1:443');
            Assert.equal(failure.failure, 'Untrusted');
            Assert.equal(failure.untrustedBecause, row.untrustedBecause);
        },
    );
});
