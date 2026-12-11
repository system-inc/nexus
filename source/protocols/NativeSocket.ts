/*
 * Node's sockets as the Socket capability's world hands them over: a connected or accepted node:net socket as a
 * stream (Socket.ts), what node:tls is told for a handshake, and what an error Node told about a socket says. Shared
 * by every native adapter that holds a socket of Node's: Socket's own, HttpServer's for a connection it upgrades, and
 * Http2Client's, which makes its own socket so it can offer HTTP/2 in the handshake.
 */

// Dependencies - Node
import * as NodeNet from 'node:net';
import * as NodeTls from 'node:tls';

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type { SocketAdapterFailureInterface, SocketAdapterStreamInterface } from '@nexus/source/protocols/Socket';
import type { SocketNetworkAddressInterface } from '@nexus/source/protocols/SocketConnection';
import type { SocketTlsHandshakeInterface } from '@nexus/source/protocols/SocketTls';
import type { ByteStreamResultType } from '@nexus/source/streams/ByteStream';
import { nativeByteStreamReader, nativeByteStreamWriter } from '@nexus/source/streams/byte-stream/NativeByteStream';

// What an error Node told about a socket says: its code, and its message, which Socket says when there is no code.
export function nativeSocketFailure(error: unknown): SocketAdapterFailureInterface {
    return {
        outcome: 'Failure',
        code: isErrorNumberException(error) ? error.code : undefined,
        message: Error.isError(error) ? error.message : String(error),
    };
}

/*
 * What node:tls is told of the name the certificate must be made out to: the handshake's serverName, or else the host
 * connected to, undefined over a Unix socket. A name is sent in the handshake as well, so a server holding many
 * certificates shows the one for it. An address is only checked against, since TLS's server name holds names alone
 * (RFC 6066) and Node from 25 throws for an address given as one.
 */
function nativeServerNameOptions(serverName: string | undefined): NodeTls.ConnectionOptions {
    if(serverName === undefined) {
        return {};
    }
    if(NodeNet.isIP(serverName) === 0) {
        return { servername: serverName };
    }
    return {
        // Node hands the host it connected to first; the certificate is checked against the address named instead.
        checkServerIdentity: function(connectedHost, certificate) {
            return NodeTls.checkServerIdentity(serverName, certificate);
        },
    };
}

/*
 * What node:tls is told for a handshake to host, undefined over a Unix socket: the name to check, the authorities, and
 * whether it checks the certificate.
 */
export function nativeTlsConnectionOptions(
    handshake: SocketTlsHandshakeInterface,
    host: string | undefined,
): NodeTls.ConnectionOptions {
    return {
        ...nativeServerNameOptions(handshake.serverName ?? host),
        ...(handshake.certificateAuthorities === undefined ? {} : { ca: [...handshake.certificateAuthorities] }),
        rejectUnauthorized: handshake.checksCertificate,
    };
}

// One end of a socket as Node says it, or undefined when Node says none, as over a Unix socket.
function networkAddressOf(
    address: string | undefined,
    port: number | undefined,
): SocketNetworkAddressInterface | undefined {
    return address === undefined || port === undefined ? undefined : { host: address, port };
}

// The fingerprint of the certificate the server showed, or undefined for a socket without TLS or a peer that showed
// none, for which Node answers an empty object.
function peerCertificateSha256Of(socket: NodeNet.Socket): string | undefined {
    if(!(socket instanceof NodeTls.TLSSocket)) {
        return undefined;
    }
    const fingerprint: unknown = socket.getPeerCertificate().fingerprint256;
    return typeof fingerprint === 'string' && fingerprint !== '' ? fingerprint : undefined;
}

/*
 * A socket Node has connected or accepted, its 'connect' or 'secureConnect' already heard, as a stream, which from here
 * owns every listener the socket needs. A socket open both ways closes only once both its sides have, so the stream's
 * closed is heard at the peer's end as well as at the socket's close, as a reader of a socket half open needs.
 */
export function nativeSocketStream(socket: NodeNet.Socket): SocketAdapterStreamInterface {
    const reader = nativeByteStreamReader(socket);
    const writer = nativeByteStreamWriter(socket);
    const readingEnded = new Promise<ByteStreamResultType>(function(resolve) {
        socket.once('end', function() {
            resolve({ outcome: 'Success' });
        });
    });
    return {
        // Read once here, while the socket is open, since Node says neither end once it has closed.
        localAddress: networkAddressOf(socket.localAddress, socket.localPort),
        remoteAddress: networkAddressOf(socket.remoteAddress, socket.remotePort),
        peerCertificateSha256: peerCertificateSha256Of(socket),
        pieces: reader.pieces,
        closed: Promise.race([reader.closed, readingEnded]),
        stopReading: reader.stopReading,
        write: writer.write,
        end: writer.end,
        destroy: function() {
            socket.destroy();
        },
    };
}
