/*
 * How a client over TLS trusts its server, built once from the options below for every client nexus has that
 * speaks TLS: Socket's connect, and Http2Client's, which makes its own socket so it can offer HTTP/2 in the handshake.
 * Each would otherwise carry its own copy of the refusals and of the pin's check, and a copy is where one client comes
 * to trust what the other refuses. What a world's handshake is told is the part every world shares
 * (SocketTlsHandshakeInterface); how its TLS library is told it is the world's own, as NativeSocket.ts tells node:tls.
 */

/*
 * How a connection over TLS trusts the server, which it checks before connect answers. With none of the three ways
 * below, the system's authorities are trusted and the certificate must be for the name connected to, as a browser
 * checks it. At most one of the three may be given, since each replaces the default's check of the chain.
 */
export interface SocketTlsOptionsInterface {
    /*
     * The name or address the certificate must be made out to, a name sent in the handshake too, since TLS's server
     * name holds no address; absent is the host connected to.
     */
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

// What a world's TLS handshake is told, so it checks the server's certificate as the options asked.
export interface SocketTlsHandshakeInterface {
    /*
     * The name or address the certificate must be made out to, a name sent in the handshake too; undefined is the host
     * connected to.
     */
    readonly serverName: string | undefined;
    // Authorities, as PEM text, trusted in place of the system's; undefined is the system's own.
    readonly certificateAuthorities: readonly string[] | undefined;
    /*
     * Whether the handshake checks the certificate itself, its chain, its name and its dates, failing as the world's
     * library names why (`DEPTH_ZERO_SELF_SIGNED_CERT`). False lets any certificate through: to a pin, which
     * socketTlsUntrustedWords checks once the handshake is done, or because the caller trusts any.
     */
    readonly checksCertificate: boolean;
}

// The trust the options mean: what the handshake is told, and the one certificate pinned, checked after it.
export interface SocketTlsTrustInterface extends SocketTlsHandshakeInterface {
    // The fingerprint pinned, as socketTlsFingerprint writes it; undefined when none is.
    readonly pinnedCertificateSha256: string | undefined;
}

// A SHA-256 fingerprint as TLS writes one, its pairs in capitals separated by colons, or undefined for text that isn't
// one.
function socketTlsFingerprint(fingerprint: string): string | undefined {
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
 * // the handshake told trust, and once it is done:
 * const untrusted = socketTlsUntrustedWords(trust, stream.peerCertificateSha256);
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
        tls.pinnedCertificateSha256 === undefined ? undefined : socketTlsFingerprint(tls.pinnedCertificateSha256);
    if(tls.pinnedCertificateSha256 !== undefined && pinned === undefined) {
        throw new RangeError(
            `pinnedCertificateSha256 must be 32 bytes in hexadecimal, not '${tls.pinnedCertificateSha256}'`,
        );
    }
    return {
        serverName: tls.serverName,
        certificateAuthorities: tls.certificateAuthorities,
        // A pin is checked by socketTlsUntrustedWords once the handshake is done, so the handshake lets the chain
        // through to it.
        checksCertificate: pinned === undefined && tls.trustAnyCertificateBecause === undefined,
        pinnedCertificateSha256: pinned,
    };
}

/*
 * Why the certificate the server showed isn't trusted, as the words after a colon in a failure's message, or undefined
 * when it is. Asked once the handshake is done, with the fingerprint of the certificate the server showed, in
 * hexadecimal, its pairs separated by colons or not, or undefined when it showed none. Only a pin is checked here;
 * every other way of trusting the handshake has checked already.
 */
export function socketTlsUntrustedWords(
    trust: SocketTlsTrustInterface,
    peerCertificateSha256: string | undefined,
): string | undefined {
    if(trust.pinnedCertificateSha256 === undefined) {
        return undefined;
    }
    if(peerCertificateSha256 === undefined) {
        return 'it showed no certificate to check against the one pinned';
    }
    const shown = socketTlsFingerprint(peerCertificateSha256) ?? peerCertificateSha256;
    return shown === trust.pinnedCertificateSha256 ? undefined : `its certificate is not the one pinned (${shown})`;
}
