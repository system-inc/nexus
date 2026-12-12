/*
 * The hashes Bitcoin is built from, by the names its documents use: SHA-256 once and twice, `RIPEMD-160`, HASH160
 * (`RIPEMD-160` of SHA-256), and `BIP-340`'s tagged SHA-256. Base58Check's checksum and Schnorr signatures are made of
 * them, and so are a transaction's id and an address.
 *
 * Each is Hash.digestBytes under its algorithm, so it hashes through the hash in effect, at once: a key derivation or a
 * transaction's sighash is a chain of small hashes, and an await on each would only add microtasks. Web Crypto makes
 * no `RIPEMD-160`, so these are for Node's world.
 */

// Dependencies - Nexus
import { concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Hash } from '@nexus/source/encoding/hashing/Hash';

// SHA-256, `FIPS 180-4`.
export function sha256(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return Hash.digestBytes(input, { algorithm: 'Sha256' });
}

// SHA-256 of SHA-256, what Bitcoin calls HASH256: transaction ids, block hashes and Base58Check checksums.
export function sha256Double(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return sha256(sha256(input));
}

// `RIPEMD-160`, Dobbertin, Bosselaers and Preneel, 1996.
export function ripemd160(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return Hash.digestBytes(input, { algorithm: 'Ripemd160' });
}

// `RIPEMD-160` of SHA-256, what Bitcoin calls HASH160: the 20 bytes a P2PKH or P2WPKH address commits to.
export function hash160(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return ripemd160(sha256(input));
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
        tagHash = sha256(utf8ToBytes(tag));
        tagHashes.set(tag, tagHash);
    }
    return sha256(concatenateBytes([tagHash, tagHash, ...data]));
}
