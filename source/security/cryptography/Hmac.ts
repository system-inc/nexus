/*
 * Hmac - a hash under a key, RFC 2104: text or bytes and a key in, SHA-256 in lowercase hex unless asked otherwise,
 * spelled and cut as encoding/hashing/Hash.ts spells a digest. The same as bytes, HMAC-SHA512 by the name `BIP-32`
 * uses, and PBKDF2 over HMAC-SHA512, which `BIP-39` stretches a mnemonic with.
 *
 * It lives under security, apart from the unkeyed hashes in encoding/hashing/Hash.ts, because its key is a secret:
 * a webhook's signing secret, a wallet's chain code, a mnemonic's words. Whoever holds the key can make the HMAC and
 * no one else can, which is the whole of what it is for. PBKDF2 is here rather than in a module of its own because it
 * is HMAC repeated, its one use is a Bitcoin seed beside HMAC-SHA512's, and a module holding one function would only
 * be a second place to look.
 *
 * Node-only and synchronous, for the reasons Hash.ts gives, over the algorithms Hash.ts names, so a digest and an HMAC
 * can't name them apart. Every function answering bytes answers a Uint8Array backed by its own ArrayBuffer.
 */

// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type {
    HashAlgorithmOptionsInterface,
    HashInputType,
    HashOptionsInterface,
} from '@nexus/source/encoding/hashing/Hash';
import { checkDigestTextOptions, encodeDigest, HashAlgorithms } from '@nexus/source/encoding/hashing/Hash';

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
    checkDigestTextOptions('hmac', options?.algorithm ?? 'Sha256', options);
    return encodeDigest(hmacBytes(key, input, options), options);
}

// HMAC-SHA512, RFC 2104 over SHA-512: `BIP-32`'s master key and child derivation.
export function hmacSha512(key: Uint8Array, data: Uint8Array): Uint8Array<ArrayBuffer> {
    return hmacBytes(key, data, { algorithm: 'Sha512' });
}

// PBKDF2 with HMAC-SHA512, RFC 8018 section 5.2: `BIP-39`'s seed from a mnemonic.
export function pbkdf2HmacSha512(
    password: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    length: number,
): Uint8Array<ArrayBuffer> {
    return new Uint8Array(NodeCrypto.pbkdf2Sync(password, salt, iterations, length, HashAlgorithms.Sha512.openSslName));
}
