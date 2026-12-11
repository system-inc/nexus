// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// Dependencies - Nexus
import { bytesAreEqual, hexToBytes } from '@nexus/source/encoding/ByteEncoding';

// What node writes before an ed25519 key's 32 bytes in PKCS8 and in Subject Public Key Info (SPKI).
const pkcs8Prefix = hexToBytes('302e020100300506032b657004220420');
const spkiPrefix = hexToBytes('302a300506032b6570032100');

// A new ed25519 key's two halves, 32 bytes each, read out of node's own encodings of it.
export function generateEd25519KeyPair(): { seed: Uint8Array; publicKey: Uint8Array } {
    const pair = NodeCrypto.generateKeyPairSync('ed25519');
    const pkcs8 = pair.privateKey.export({ format: 'der', type: 'pkcs8' });
    const spki = pair.publicKey.export({ format: 'der', type: 'spki' });
    if(
        pkcs8.byteLength !== pkcs8Prefix.byteLength + 32 ||
        !bytesAreEqual(pkcs8.subarray(0, pkcs8Prefix.byteLength), pkcs8Prefix) ||
        spki.byteLength !== spkiPrefix.byteLength + 32 ||
        !bytesAreEqual(spki.subarray(0, spkiPrefix.byteLength), spkiPrefix)
    ) {
        throw new Error("node's ed25519 key isn't encoded as this reads it");
    }
    const seed = new Uint8Array(pkcs8.subarray(pkcs8Prefix.byteLength));
    pkcs8.fill(0);
    return { seed, publicKey: new Uint8Array(spki.subarray(spkiPrefix.byteLength)) };
}
