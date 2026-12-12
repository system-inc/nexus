/*
 * Node's engine for keyed hashing, node:crypto's createHmac, which Node's environment, the test's and a simulated one
 * sign with. It answers at once, and its asynchronous answer is the same answer as a promise. A signature is verified
 * with timingSafeEqual, which compares in constant time; only the lengths are compared plainly, and the length of an
 * HMAC is no secret.
 */

// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// Dependencies - Nexus
import type { HashAlgorithmType } from '@nexus/source/encoding/hashing/Hash';
import { HashAlgorithms } from '@nexus/source/encoding/hashing/Hash';
import type { HmacAdapterInterface } from '@nexus/source/security/cryptography/authentication/Hmac';

// The HMAC of input under key, over algorithm, copied out of Node's Buffer into bytes of their own.
function signBytes(algorithm: HashAlgorithmType, key: Uint8Array, input: Uint8Array): Uint8Array<ArrayBuffer> {
    const mac = NodeCrypto.createHmac(HashAlgorithms[algorithm].openSslName, key);
    mac.update(input);
    return new Uint8Array(mac.digest());
}

// Whether signature is the whole HMAC of input under key, compared in constant time.
function verify(algorithm: HashAlgorithmType, key: Uint8Array, input: Uint8Array, signature: Uint8Array): boolean {
    const expected = signBytes(algorithm, key, input);
    return signature.byteLength === expected.byteLength && NodeCrypto.timingSafeEqual(signature, expected);
}

export const HmacNativeAdapter: HmacAdapterInterface = {
    signBytes,
    signBytesAsynchronously: async function(algorithm, key, input) {
        return signBytes(algorithm, key, input);
    },
    verify,
    verifyAsynchronously: async function(algorithm, key, input, signature) {
        return verify(algorithm, key, input, signature);
    },
};
