// Keyed message authentication using the same hash algorithms and encodings as Hash.ts.

// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import {
    checkHashTextOptions,
    encodeHash,
    type HashAlgorithmOptionsInterface,
    HashAlgorithms,
    type HashInputType,
    type HashOptionsInterface,
} from '@nexus/source/encoding/hashing/HashOptions';

// Text as its UTF-8 bytes, bytes as they are.
function inputBytes(input: HashInputType): Uint8Array {
    return typeof input === 'string' ? utf8ToBytes(input) : input;
}

// The HMAC of text or bytes under a key as bytes of their own, as a key derivation that chains HMACs takes them.
export function hmacBytes(
    key: HashInputType,
    input: HashInputType,
    options?: HashAlgorithmOptionsInterface,
): Uint8Array<ArrayBuffer> {
    const mac = NodeCrypto.createHmac(HashAlgorithms[options?.algorithm ?? 'Sha256'].openSslName, inputBytes(key));
    mac.update(inputBytes(input));
    return new Uint8Array(mac.digest());
}

/**
 * The HMAC of text or bytes under a key, RFC 2104, over SHA-256 in lowercase hex unless the options say otherwise.
 * A key given as text is its UTF-8 bytes.
 *
 * @example
 * hmac(signingSecret, body) // A webhook's signature, to compare with the one it carried
 */
export function hmac(key: HashInputType, input: HashInputType, options?: HashOptionsInterface): string {
    checkHashTextOptions('hmac', options?.algorithm ?? 'Sha256', options);
    return encodeHash(hmacBytes(key, input, options), options);
}

// Verifies a full message authentication code. Equal-length digests are compared in constant time.
export function verifyHmac(
    key: HashInputType,
    input: HashInputType,
    signature: Uint8Array,
    options?: HashAlgorithmOptionsInterface,
): boolean {
    const expected = hmacBytes(key, input, options);
    return signature.byteLength === expected.byteLength && NodeCrypto.timingSafeEqual(signature, expected);
}

// HMAC-SHA512, RFC 2104 over SHA-512: `BIP-32`'s master key and child derivation.
export function hmacSha512(key: Uint8Array, data: Uint8Array): Uint8Array<ArrayBuffer> {
    return hmacBytes(key, data, { algorithm: 'Sha512' });
}
