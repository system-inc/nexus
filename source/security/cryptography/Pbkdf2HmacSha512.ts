// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// Dependencies - Nexus
import { HashAlgorithms } from '@nexus/source/encoding/hashing/HashOptions';

// PBKDF2 with HMAC-SHA512, RFC 8018 section 5.2: `BIP-39`'s seed from a mnemonic.
export function pbkdf2HmacSha512(
    password: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    length: number,
): Uint8Array<ArrayBuffer> {
    return new Uint8Array(NodeCrypto.pbkdf2Sync(password, salt, iterations, length, HashAlgorithms.Sha512.openSslName));
}
