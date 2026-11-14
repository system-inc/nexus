/*
 * Hash - the digests Bitcoin is built from, each a thin wrapper over `node:crypto`: SHA-256 once and
 * twice, `RIPEMD-160`, HASH160 (`RIPEMD-160` of SHA-256), HMAC-SHA512, PBKDF2 with HMAC-SHA512, and
 * `BIP-340`'s tagged SHA-256.
 *
 * Node-only, and synchronous on purpose. `crypto.subtle` has SHA-256, HMAC and PBKDF2 but not `RIPEMD-160`,
 * and every Bitcoin address hashes through it, so the runtime-neutral path can't cover this set. Node's
 * OpenSSL does, and an implementation written here would be one more thing to get wrong for no gain.
 * Synchronous because a hierarchical key derivation or a transaction's sighash is a chain of small
 * hashes, and an await on each would only add microtasks.
 *
 * Every function returns a fresh `Uint8Array` backed by its own `ArrayBuffer`, never a Node `Buffer`,
 * so a caller comparing or slicing the result gets plain bytes.
 */

// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

function bytesFromDigest(digest: Uint8Array): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(digest.length);
    bytes.set(digest);
    return bytes;
}

// SHA-256, `FIPS 180-4`.
export function sha256(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return bytesFromDigest(NodeCrypto.createHash('sha256').update(input).digest());
}

// SHA-256 of SHA-256, what Bitcoin calls HASH256: transaction ids, block hashes and Base58Check checksums.
export function sha256Double(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return sha256(sha256(input));
}

// `RIPEMD-160`, Dobbertin, Bosselaers and Preneel, 1996.
export function ripemd160(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return bytesFromDigest(NodeCrypto.createHash('ripemd160').update(input).digest());
}

// `RIPEMD-160` of SHA-256, what Bitcoin calls HASH160: the 20 bytes a P2PKH or P2WPKH address commits to.
export function hash160(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return ripemd160(sha256(input));
}

// HMAC-SHA512, RFC 2104 over SHA-512: `BIP-32`'s master key and child derivation.
export function hmacSha512(key: Uint8Array, data: Uint8Array): Uint8Array<ArrayBuffer> {
    return bytesFromDigest(NodeCrypto.createHmac('sha512', key).update(data).digest());
}

// PBKDF2 with HMAC-SHA512, RFC 8018 section 5.2: `BIP-39`'s seed from a mnemonic.
export function pbkdf2HmacSha512(
    password: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    length: number,
): Uint8Array<ArrayBuffer> {
    return bytesFromDigest(NodeCrypto.pbkdf2Sync(password, salt, iterations, length, 'sha512'));
}

// The SHA-256 of a tag's UTF-8 bytes, cached: `BIP-340` hashes the same few tags many times over.
const tagHashes = new Map<string, Uint8Array<ArrayBuffer>>();

/*
 * `BIP-340`'s tagged hash, SHA-256(SHA-256(tag) || SHA-256(tag) || data). The doubled tag prefix is one
 * 64-byte block, so a tag's domain can't collide with another's, or with an untagged SHA-256.
 */
export function sha256Tagged(tag: string, ...data: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
    let tagHash = tagHashes.get(tag);
    if(tagHash === undefined) {
        tagHash = sha256(new TextEncoder().encode(tag));
        tagHashes.set(tag, tagHash);
    }
    const hash = NodeCrypto.createHash('sha256').update(tagHash).update(tagHash);
    for(const part of data) {
        hash.update(part);
    }
    return bytesFromDigest(hash.digest());
}
