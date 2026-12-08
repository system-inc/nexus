/*
 * Hash - every hash with no key: text or bytes in, SHA-256 in lowercase hex unless asked otherwise, spelled as hex,
 * base64 or base64url and cut to a length when asked. The same digest as bytes, of a file read a piece at a time, of a
 * list of fields framed so their boundaries can't blur, and of a JSON value with its keys sorted. Then the digests
 * Bitcoin is built from, by the names its documents use: SHA-256 once and twice, `RIPEMD-160`, HASH160 (`RIPEMD-160`
 * of SHA-256), and `BIP-340`'s tagged SHA-256.
 *
 * It lives under encoding, not security, because no adversary is guarded against here: a content fingerprint, a
 * checksum, a Git object's name and a Bitcoin transaction's id are each made from what anyone can read, so the hash
 * only names content. security/cryptography stays the folder where every import guards a secret, and HMAC, a hash
 * under a key, lives there in Hmac.ts.
 *
 * Node-only, and synchronous on purpose. `crypto.subtle` has SHA-256 but not `RIPEMD-160`, and every Bitcoin address
 * hashes through it, so the runtime-neutral path can't cover this set. A fingerprint is a few microseconds of work, and
 * a key derivation or a transaction's sighash is a chain of small hashes, so an await on each would only add
 * microtasks; only the file digest waits, for its reads. Every function here goes through one call to Node's
 * createHash, and every one answering bytes answers a Uint8Array backed by its own ArrayBuffer, never a Node Buffer,
 * so a caller comparing or slicing the result gets plain bytes.
 *
 * Node's createHash takes an algorithm as any text OpenSSL knows and an encoding as any text Buffer knows, so a typo
 * is found when it runs, and its digest can't be cut or spelled base64url without a second step at every call. Here
 * both are closed sets, a length is checked against the digest it cuts, and a digest used after it finished says so
 * as the bug it is rather than with OpenSSL's words.
 */

// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// Dependencies - Nexus
import {
    bigIntToBytes,
    bytesToBase64,
    bytesToBase64Url,
    bytesToHex,
    utf8ToBytes,
} from '@nexus/source/encoding/ByteEncoding';
import { BugError } from '@nexus/source/errors/Bug';
import { FileStream } from '@nexus/source/file-system/FileStream';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { encodeCanonicalJson } from '@nexus/source/structured-text/json/CanonicalJson';
import { isPlainObject } from '@nexus/source/validation/Guard';

/*
 * Which hash a digest is made with. Sha256 is the default and the one to choose. Md5 and Sha1 are broken for anything
 * an adversary may shape, two inputs can be made to collide, so they are here only to match a digest another system
 * already gives: a Drive file's md5Checksum, S3's Content-MD5, a Git object's name. Ripemd160 is here for Bitcoin's
 * HASH160, which every address commits to.
 */
export type HashAlgorithmType = 'Sha256' | 'Sha512' | 'Sha1' | 'Md5' | 'Ripemd160';

// How a digest is spelled as text: lowercase hexadecimal, base64 with its padding, or base64url without it.
export type HashEncodingType = 'Hex' | 'Base64' | 'Base64Url';

// What a digest is made of: bytes as they are, or text as its UTF-8 bytes.
export type HashInputType = string | Uint8Array;

export interface HashAlgorithmOptionsInterface {
    // Sha256 unless given.
    readonly algorithm?: HashAlgorithmType;
}

export interface HashTextOptionsInterface {
    // Hex unless given.
    readonly encoding?: HashEncodingType;
    /*
     * Cuts the text to its first lengthInCharacters characters, a whole number from 1 to the whole digest's length in
     * that encoding (64 for SHA-256 in hex, 44 in base64, 43 in base64url). Any other is the caller's defect, so it
     * throws a RangeError. The whole digest unless given.
     */
    readonly lengthInCharacters?: number;
}

export interface HashOptionsInterface extends HashAlgorithmOptionsInterface, HashTextOptionsInterface {}

// A digest being made from pieces given in order, for content that arrives in parts, as a download does.
export interface HashInProgressInterface {
    // Adds a piece after those before it. Adding after a finish is the caller's defect, so it throws.
    readonly add: (input: HashInputType) => void;
    // The digest of every piece, as text. A digest finishes once; a second finish is the caller's defect, so it throws.
    readonly finish: (options?: HashTextOptionsInterface) => string;
    // The digest of every piece, as bytes of their own. Finishes as finish does.
    readonly finishBytes: () => Uint8Array<ArrayBuffer>;
}

/*
 * Each algorithm's name as OpenSSL knows it, and how many bytes its digest is. Exported for Hmac.ts, whose HMAC is
 * made over the same algorithms, so the two can't name them apart.
 */
export const HashAlgorithms: Readonly<
    Record<HashAlgorithmType, { readonly openSslName: string; readonly lengthInBytes: number }>
> = {
    Sha256: { openSslName: 'sha256', lengthInBytes: 32 },
    Sha512: { openSslName: 'sha512', lengthInBytes: 64 },
    Sha1: { openSslName: 'sha1', lengthInBytes: 20 },
    Md5: { openSslName: 'md5', lengthInBytes: 16 },
    Ripemd160: { openSslName: 'ripemd160', lengthInBytes: 20 },
};

// How many characters a digest of lengthInBytes is in the encoding: two a byte in hex, four for every three bytes or
// part of three in base64 with its padding, and six bits a character in base64url without it.
function encodedLength(lengthInBytes: number, encoding: HashEncodingType): number {
    switch(encoding) {
        case 'Hex':
            return lengthInBytes * 2;
        case 'Base64':
            return Math.ceil(lengthInBytes / 3) * 4;
        case 'Base64Url':
            return Math.ceil((lengthInBytes * 8) / 6);
    }
}

/*
 * Refuses a lengthInCharacters the algorithm's digest can't be cut to, naming the call, before any work is done.
 * Exported for Hmac.ts, whose text options are these.
 */
export function checkDigestTextOptions(
    call: string,
    algorithm: HashAlgorithmType,
    options: HashTextOptionsInterface | undefined,
): void {
    if(options?.lengthInCharacters === undefined) {
        return;
    }
    const wholeLength = encodedLength(HashAlgorithms[algorithm].lengthInBytes, options.encoding ?? 'Hex');
    if(
        !Number.isSafeInteger(options.lengthInCharacters) ||
        options.lengthInCharacters < 1 ||
        options.lengthInCharacters > wholeLength
    ) {
        throw new RangeError(
            `${call} takes a lengthInCharacters from 1 to ${String(wholeLength)}, the length of a whole ${algorithm} ` +
                `digest in ${options.encoding ?? 'Hex'}, not ${String(options.lengthInCharacters)}`,
        );
    }
}

/*
 * Spells a digest's bytes in the encoding, cut to the length asked. The options were checked with
 * checkDigestTextOptions before the digest was made. Exported for Hmac.ts, which spells its HMAC the same way.
 */
export function encodeDigest(bytes: Uint8Array, options: HashTextOptionsInterface | undefined): string {
    let text: string;
    switch(options?.encoding ?? 'Hex') {
        case 'Hex':
            text = bytesToHex(bytes);
            break;
        case 'Base64':
            text = bytesToBase64(bytes);
            break;
        case 'Base64Url':
            text = bytesToBase64Url(bytes);
            break;
    }
    return options?.lengthInCharacters === undefined ? text : text.slice(0, options.lengthInCharacters);
}

// Adds a piece to Node's hash, text as its UTF-8 bytes.
function update(hash: NodeCrypto.Hash, input: HashInputType): void {
    if(typeof input === 'string') {
        hash.update(input, 'utf8');
    }
    else {
        hash.update(input);
    }
}

// The digest Node's hash holds, copied out of Node's Buffer into a Uint8Array of its own.
function finishedBytes(hash: NodeCrypto.Hash): Uint8Array<ArrayBuffer> {
    return new Uint8Array(hash.digest());
}

// The digest of text or bytes as bytes of their own, SHA-256 unless the options say otherwise.
export function digestBytes(input: HashInputType, options?: HashAlgorithmOptionsInterface): Uint8Array<ArrayBuffer> {
    const hash = NodeCrypto.createHash(HashAlgorithms[options?.algorithm ?? 'Sha256'].openSslName);
    update(hash, input);
    return finishedBytes(hash);
}

/**
 * The digest of text or bytes, SHA-256 in lowercase hex unless the options say otherwise.
 *
 * @example
 * digest('abc') // Returns "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
 * digest(bytes, { algorithm: 'Md5', encoding: 'Base64' }) // S3's Content-MD5
 * digest(token, { lengthInCharacters: 12 }) // Returns "ba7816bf8f01" for "abc"
 */
export function digest(input: HashInputType, options?: HashOptionsInterface): string {
    checkDigestTextOptions('digest', options?.algorithm ?? 'Sha256', options);
    return encodeDigest(digestBytes(input, options), options);
}

/**
 * A digest made from pieces added in order, which finishes as the digest of them joined would.
 *
 * @example
 * const download = startDigest();
 * for await(const piece of body) download.add(piece);
 * const sha256 = download.finish();
 */
export function startDigest(options?: HashAlgorithmOptionsInterface): HashInProgressInterface {
    const algorithm = options?.algorithm ?? 'Sha256';
    const hash = NodeCrypto.createHash(HashAlgorithms[algorithm].openSslName);
    let finished = false;
    // Refuses a use after the finish, which Node would answer with an error that reads as a failure of OpenSSL's.
    const refuseIfFinished = function(call: string): void {
        if(finished) {
            throw new BugError(`startDigest: ${call} after it finished`);
        }
    };
    const finishOnce = function(call: string): Uint8Array<ArrayBuffer> {
        refuseIfFinished(call);
        finished = true;
        return finishedBytes(hash);
    };
    return {
        add: function(input: HashInputType): void {
            refuseIfFinished('add');
            update(hash, input);
        },
        finish: function(textOptions?: HashTextOptionsInterface): string {
            // Checked before the finish, so a length refused leaves the digest open for a finish that asks rightly.
            checkDigestTextOptions('finish', algorithm, textOptions);
            return encodeDigest(finishOnce('finish'), textOptions);
        },
        finishBytes: function(): Uint8Array<ArrayBuffer> {
            return finishOnce('finishBytes');
        },
    };
}

/**
 * The digest of a file's bytes, read a piece at a time through FileStream.readInPieces, so a file of any size never sits
 * in memory whole. Answers the digest, or the file system's failure that stopped the read. The options are checked
 * before the file is opened, so a length the digest can't be cut to throws rather than waiting for the whole read.
 *
 * @example
 * const checked = await digestFile(path);
 * if(checked.outcome === 'Success' && checked.digest !== expected) ...
 */
export async function digestFile(
    path: string,
    options?: HashOptionsInterface,
): Promise<FileSystemResultType<{ readonly digest: string }>> {
    checkDigestTextOptions('digestFile', options?.algorithm ?? 'Sha256', options);
    const inProgress = startDigest(options);
    const read = await FileStream.readInPieces(path, function(bytes) {
        inProgress.add(bytes);
    });
    if(read.outcome === 'Failure') {
        return read;
    }
    return { outcome: 'Success', digest: inProgress.finish(options) };
}

/**
 * The digest of a list of fields, each framed by its length so no two lists digest alike unless their fields are the
 * same. Joining fields with a separator blurs them: ['a\0', 'b'] and ['a', '\0b'] join to the same text, and so do
 * ['ab', ''] and ['', 'ab'] with no separator at all. Here each field is written as its length in bytes, eight bytes
 * big-endian, then its bytes, which reads back one way only. Text is its UTF-8 bytes, so 'a' and the byte 0x61 are
 * one field; a caller whose fields differ by kind says so in a field of its own.
 *
 * @example
 * digestFields([organizationName, query, String(limit)], { lengthInCharacters: 16 })
 */
export function digestFields(fields: readonly HashInputType[], options?: HashOptionsInterface): string {
    const algorithm = options?.algorithm ?? 'Sha256';
    checkDigestTextOptions('digestFields', algorithm, options);
    const hash = NodeCrypto.createHash(HashAlgorithms[algorithm].openSslName);
    for(const field of fields) {
        const fieldBytes = typeof field === 'string' ? utf8ToBytes(field) : field;
        hash.update(bigIntToBytes(BigInt(fieldBytes.length), 8));
        hash.update(fieldBytes);
    }
    return encodeDigest(finishedBytes(hash), options);
}

// How a place in a JSON value is named in a refusal: "the value" for the value itself, else its path from there.
function placeName(place: string): string {
    return place === '' ? 'the value' : place;
}

/*
 * Refuses, as the bug it is, anything JSON would write as something else, so two values that differ can't digest
 * alike: a Map or a Set (written as {}), a Date or a URL (written as text), any other instance of a class (written as
 * its fields), a number that isn't finite (written as null), undefined or a hole in an array (written as null), a
 * value inside itself (which JSON can't write), and a bigint, a function or a symbol. An object's member that is
 * undefined is let through, since JSON reads it as no member, as a caller writing the object does.
 */
function refuseUnlessJson(value: unknown, place: string, ancestors: readonly object[]): void {
    if(value === null || typeof value === 'string' || typeof value === 'boolean') {
        return;
    }
    if(typeof value === 'number') {
        if(!Number.isFinite(value)) {
            throw new TypeError(`digestJson takes JSON, and ${placeName(place)} is ${String(value)}`);
        }
        return;
    }
    if(value === undefined) {
        throw new TypeError(`digestJson takes JSON, and ${placeName(place)} is undefined`);
    }
    if(typeof value !== 'object') {
        throw new TypeError(`digestJson takes JSON, and ${placeName(place)} is a ${typeof value}`);
    }
    if(!Array.isArray(value) && !isPlainObject(value)) {
        throw new TypeError(
            `digestJson takes JSON, and ${placeName(place)} is ${Object.prototype.toString.call(value)}, ` +
                'which JSON would write as something else; convert it first',
        );
    }
    if(ancestors.includes(value)) {
        throw new TypeError(`digestJson takes JSON, and ${placeName(place)} holds itself`);
    }
    // The objects above a member and the one it is in, so a value met again inside itself is told from one met twice.
    const ancestorsOfMembers = [...ancestors, value];
    if(Array.isArray(value)) {
        // Counted by its length, not walked with forEach, so a hole is read as the undefined JSON would write as null.
        for(let index = 0; index < value.length; index++) {
            refuseUnlessJson(value[index], `${place}[${String(index)}]`, ancestorsOfMembers);
        }
    }
    else {
        for(const [key, member] of Object.entries(value)) {
            if(member !== undefined) {
                refuseUnlessJson(member, `${place}.${key}`, ancestorsOfMembers);
            }
        }
    }
}

/**
 * The digest of a JSON value as its JSON text with every object's keys sorted, so two values that differ only in the
 * order their keys were written digest the same, and an array's order, which is its meaning, is kept. A value JSON
 * would write as something else is refused as a bug, naming where it sits (see refuseUnlessJson). Takes unknown,
 * checked as it is walked, so a caller's own interface is taken as it is, which JsonType's index signature would refuse.
 *
 * @example
 * digestJson({ b: 2, a: 1 }) === digestJson({ a: 1, b: 2 }) // true
 */
export function digestJson(value: unknown, options?: HashOptionsInterface): string {
    checkDigestTextOptions('digestJson', options?.algorithm ?? 'Sha256', options);
    refuseUnlessJson(value, '', []);
    return digest(encodeCanonicalJson(value, { keyOrder: 'ArrayIndicesFirst' }), options);
}

// SHA-256, `FIPS 180-4`.
export function sha256(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return digestBytes(input, { algorithm: 'Sha256' });
}

// SHA-256 of SHA-256, what Bitcoin calls HASH256: transaction ids, block hashes and Base58Check checksums.
export function sha256Double(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return sha256(sha256(input));
}

// `RIPEMD-160`, Dobbertin, Bosselaers and Preneel, 1996.
export function ripemd160(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return digestBytes(input, { algorithm: 'Ripemd160' });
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
        tagHash = digestBytes(tag, { algorithm: 'Sha256' });
        tagHashes.set(tag, tagHash);
    }
    const inProgress = startDigest({ algorithm: 'Sha256' });
    inProgress.add(tagHash);
    inProgress.add(tagHash);
    for(const part of data) {
        inProgress.add(part);
    }
    return inProgress.finishBytes();
}
