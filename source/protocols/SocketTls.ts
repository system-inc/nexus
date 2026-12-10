/*
 * How a client over TLS trusts its server, built once from the options below for every client nexus has that
 * speaks TLS: Socket's connect, and Http2Client's, which makes its own socket so it can offer HTTP/2 in the handshake.
 * Each would otherwise carry its own copy of the refusals, of what node:tls is told, and of the pin's check, and a
 * copy is where one client comes to trust what the other refuses.
 */

// Dependencies - Node
import type * as NodeTls from 'node:tls';

/*
 * How a connection over TLS trusts the server, which it checks before connect answers. With none of the three ways
 * below, the system's authorities are trusted and the certificate must be for the name connected to, as a browser
 * checks it. At most one of the three may be given, since each replaces the default's check of the chain.
 */
export interface SocketTlsOptionsInterface {
    // The name the certificate must be made out to, sent in the handshake too; absent is the host connected to.
    readonly serverName?: string;
    // Authorities, as PEM text, trusted in place of the system's, for a server whose certificate a private one signed.
    readonly certificateAuthorities?: readonly string[];
    /*
     * The SHA-256 fingerprint of the one certificate to accept, in hexadecimal, its pairs separated by colons or not:
     * for a device that signs its own certificate. The fingerprint is the whole trust, so the chain, the name and the
     * dates go unchecked, and any other certificate answers Untrusted.
     */
    readonly pinnedCertificateSha256?: string;
    /*
     * Accepts any certificate, saying why: for a device whose certificate changes and can't be pinned. The connection
     * is encrypted and trusts no one, so the reason is refused empty, as a skipped test's is, for the next reader.
     */
    readonly trustAnyCertificateBecause?: string;
}

// The trust the options mean, for a client to hand node:tls and then to check once the handshake is done.
export interface SocketTlsTrustInterface {
    // What node:tls is told to trust: the name to check, the authorities, and whether it checks the chain itself.
    readonly connectionOptions: NodeTls.ConnectionOptions;
    /*
     * Why the certificate the server showed isn't trusted, as the words after a colon in a failure's message, or
     * undefined when it is. Asked once the handshake is done, since a pin is checked here rather than by node:tls,
     * which was told to let the chain through to it; every other way of trusting node:tls has checked already.
     */
    readonly untrustedWords: (socket: NodeTls.TLSSocket) => string | undefined;
}

// A fingerprint as Node writes one, its pairs in capitals separated by colons, or undefined for text that isn't one.
function fingerprintAsNodeWritesIt(fingerprint: string): string | undefined {
    const hexadecimal = fingerprint.replaceAll(':', '').toUpperCase();
    if(!/^[0-9A-F]{64}$/u.test(hexadecimal)) {
        return undefined;
    }
    return hexadecimal.match(/../gu)?.join(':');
}

/**
 * The trust the options given mean, each refused when it can't mean anything, the caller's defect: two ways of
 * trusting at once, an empty reason to trust any certificate, or a pin that isn't 32 bytes in hexadecimal.
 *
 * @example
 * const trust = socketTlsTrust({ pinnedCertificateSha256: fingerprint });
 * const socket = NodeTls.connect({ host, port, ...trust.connectionOptions });
 * // once 'secureConnect' is heard:
 * const untrusted = trust.untrustedWords(socket);
 */
export function socketTlsTrust(tls: SocketTlsOptionsInterface): SocketTlsTrustInterface {
    const ways = [tls.certificateAuthorities, tls.pinnedCertificateSha256, tls.trustAnyCertificateBecause].filter(
        function(way) {
            return way !== undefined;
        },
    );
    if(ways.length > 1) {
        throw new TypeError(
            'give at most one of certificateAuthorities, pinnedCertificateSha256 and trustAnyCertificateBecause',
        );
    }
    if(tls.trustAnyCertificateBecause !== undefined && tls.trustAnyCertificateBecause.trim() === '') {
        throw new TypeError('trustAnyCertificateBecause says why, so it must not be empty');
    }
    const pinned =
        tls.pinnedCertificateSha256 === undefined ? undefined : fingerprintAsNodeWritesIt(tls.pinnedCertificateSha256);
    if(tls.pinnedCertificateSha256 !== undefined && pinned === undefined) {
        throw new RangeError(
            `pinnedCertificateSha256 must be 32 bytes in hexadecimal, not '${tls.pinnedCertificateSha256}'`,
        );
    }
    return {
        connectionOptions: {
            ...(tls.serverName === undefined ? {} : { servername: tls.serverName }),
            ...(tls.certificateAuthorities === undefined ? {} : { ca: [...tls.certificateAuthorities] }),
            // A pin is checked by untrustedWords once the handshake is done, so node:tls is told to let the chain
            // through to it.
            rejectUnauthorized: pinned === undefined && tls.trustAnyCertificateBecause === undefined,
        },
        untrustedWords: function(socket) {
            if(pinned === undefined) {
                return undefined;
            }
            const fingerprint = socket.getPeerCertificate().fingerprint256;
            return fingerprint === pinned ? undefined : `its certificate is not the one pinned (${fingerprint})`;
        },
    };
}
