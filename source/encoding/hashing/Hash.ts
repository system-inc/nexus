/*
 * Hash - every hash with no key: text or bytes in, SHA-256 in lowercase hex unless asked otherwise, spelled as hex,
 * base64 or base64url and cut to a length when asked. It also hashes a list of fields framed so their boundaries can't blur
 * and a JSON value with its keys sorted. Then the hashes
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
 * microtasks. FileHash uses these same functions while reading a file in pieces. The native operations use Node's
 * createHash, and every one answering bytes answers a Uint8Array backed by its own ArrayBuffer, never a Node Buffer,
 * so a caller comparing or slicing the result gets plain bytes.
 *
 * Node's createHash takes an algorithm as any text OpenSSL knows and an encoding as any text Buffer knows, so a typo
 * is found when it runs, and its hash can't be cut or spelled base64url without a second step at every call. Here
 * both are closed sets, a length is checked against the hash it cuts, and a hash used after it finished says so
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
import { encodeCanonicalJson } from '@nexus/source/structured-text/json/CanonicalJson';
import { isPlainObject } from '@nexus/source/validation/Guard';

/*
 * The algorithm produces a hash, also called a digest. Sha256 is the default. Md5 and Sha1 allow collisions and
 * are provided for compatibility with a Drive file's md5Checksum, S3's Content-MD5 and Git object names. Bitcoin
 * uses Ripemd160 for HASH160.
 */
export type HashAlgorithmType = 'Sha256' | 'Sha512' | 'Sha1' | 'Md5' | 'Ripemd160';

// How a hash is spelled as text: lowercase hexadecimal, base64 with its padding, or base64url without it.
export type HashEncodingType = 'Hex' | 'Base64' | 'Base64Url';

// What a hash is made of: bytes as they are, or text as its UTF-8 bytes.
export type HashInputType = string | Uint8Array;

export interface HashAlgorithmOptionsInterface {
    // Sha256 unless given.
    readonly algorithm?: HashAlgorithmType;
}

export interface HashTextOptionsInterface {
    // Hex unless given.
    readonly encoding?: HashEncodingType;
    /*
     * Cuts the text to its first lengthInCharacters characters, a whole number from 1 to the whole hash's length in
     * that encoding (64 for SHA-256 in hex, 44 in base64, 43 in base64url). Any other is the caller's defect, so it
     * throws a RangeError. The whole hash unless given.
     */
    readonly lengthInCharacters?: number;
}

export interface HashOptionsInterface extends HashAlgorithmOptionsInterface, HashTextOptionsInterface {}

// A hash being made from pieces given in order, for content that arrives in parts, as a download does.
export interface HashInProgressInterface {
    // Adds a piece after those before it. Adding after a finish is the caller's defect, so it throws.
    readonly add: (input: HashInputType) => void;
    // The hash so far, as text. Reading it leaves the hash open for more pieces.
    readonly snapshot: (options?: HashTextOptionsInterface) => string;
    // The hash of every piece, as text. A hash finishes once; a second finish is the caller's defect, so it throws.
    readonly finish: (options?: HashTextOptionsInterface) => string;
    // The hash of every piece, as bytes of their own. Finishes as finish does.
    readonly finishBytes: () => Uint8Array<ArrayBuffer>;
}

/*
 * Each algorithm's name as OpenSSL knows it, and how many bytes its hash is. Exported for Hmac.ts, whose HMAC is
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

// How many characters a hash of lengthInBytes is in the encoding: two a byte in hex, four for every three bytes or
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
 * Refuses a lengthInCharacters the algorithm's hash can't be cut to, naming the call, before any work is done.
 * Exported for Hmac.ts, whose text options are these.
 */
export function checkHashTextOptions(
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
                `hash in ${options.encoding ?? 'Hex'}, not ${String(options.lengthInCharacters)}`,
        );
    }
}

/*
 * Spells a hash's bytes in the encoding, cut to the length asked. The options were checked with
 * checkHashTextOptions before the hash was made. Exported for Hmac.ts, which spells its HMAC the same way.
 */
export function encodeHash(bytes: Uint8Array, options: HashTextOptionsInterface | undefined): string {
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
function update(nativeHash: NodeCrypto.Hash, input: HashInputType): void {
    if(typeof input === 'string') {
        nativeHash.update(input, 'utf8');
    }
    else {
        nativeHash.update(input);
    }
}

// Finishes the native hash and copies its bytes into a Uint8Array of their own.
function finishedBytes(nativeHash: NodeCrypto.Hash): Uint8Array<ArrayBuffer> {
    return new Uint8Array(nativeHash.digest());
}

// The hash of text or bytes as bytes of their own, SHA-256 unless the options say otherwise.
export function hashBytes(input: HashInputType, options?: HashAlgorithmOptionsInterface): Uint8Array<ArrayBuffer> {
    const nativeHash = NodeCrypto.createHash(HashAlgorithms[options?.algorithm ?? 'Sha256'].openSslName);
    update(nativeHash, input);
    return finishedBytes(nativeHash);
}

/**
 * The hash of text or bytes, SHA-256 in lowercase hex unless the options say otherwise.
 *
 * @example
 * hash('abc') // Returns "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
 * hash(bytes, { algorithm: 'Md5', encoding: 'Base64' }) // S3's Content-MD5
 * hash(token, { lengthInCharacters: 12 }) // Returns "ba7816bf8f01" for "abc"
 */
export function hash(input: HashInputType, options?: HashOptionsInterface): string {
    checkHashTextOptions('hash', options?.algorithm ?? 'Sha256', options);
    return encodeHash(hashBytes(input, options), options);
}

/**
 * A hash made from pieces added in order, which finishes as the hash of them joined would.
 *
 * @example
 * const download = startHash();
 * for await(const piece of body) download.add(piece);
 * const sha256 = download.finish();
 */
export function startHash(options?: HashAlgorithmOptionsInterface): HashInProgressInterface {
    const algorithm = options?.algorithm ?? 'Sha256';
    const nativeHash = NodeCrypto.createHash(HashAlgorithms[algorithm].openSslName);
    let finished = false;
    // Refuses a use after the finish, which Node would answer with an error that reads as a failure of OpenSSL's.
    const refuseIfFinished = function(call: string): void {
        if(finished) {
            throw new BugError(`startHash: ${call} after it finished`);
        }
    };
    const finishOnce = function(call: string): Uint8Array<ArrayBuffer> {
        refuseIfFinished(call);
        finished = true;
        return finishedBytes(nativeHash);
    };
    return {
        add: function(input: HashInputType): void {
            refuseIfFinished('add');
            update(nativeHash, input);
        },
        snapshot: function(textOptions?: HashTextOptionsInterface): string {
            refuseIfFinished('snapshot');
            checkHashTextOptions('snapshot', algorithm, textOptions);
            return encodeHash(finishedBytes(nativeHash.copy()), textOptions);
        },
        finish: function(textOptions?: HashTextOptionsInterface): string {
            // Checked before the finish, so a length refused leaves the hash open for a finish that asks rightly.
            checkHashTextOptions('finish', algorithm, textOptions);
            return encodeHash(finishOnce('finish'), textOptions);
        },
        finishBytes: function(): Uint8Array<ArrayBuffer> {
            return finishOnce('finishBytes');
        },
    };
}

/**
 * The hash of a list of fields, each framed by its length so no two lists hash alike unless their fields are the
 * same. Joining fields with a separator blurs them: ['a\0', 'b'] and ['a', '\0b'] join to the same text, and so do
 * ['ab', ''] and ['', 'ab'] with no separator at all. Here each field is written as its length in bytes, eight bytes
 * big-endian, then its bytes, which reads back one way only. Text is its UTF-8 bytes, so 'a' and the byte 0x61 are
 * one field; a caller whose fields differ by kind says so in a field of its own.
 *
 * @example
 * hashFields([organizationName, query, String(limit)], { lengthInCharacters: 16 })
 */
export function hashFields(fields: readonly HashInputType[], options?: HashOptionsInterface): string {
    const algorithm = options?.algorithm ?? 'Sha256';
    checkHashTextOptions('hashFields', algorithm, options);
    const nativeHash = NodeCrypto.createHash(HashAlgorithms[algorithm].openSslName);
    for(const field of fields) {
        const fieldBytes = typeof field === 'string' ? utf8ToBytes(field) : field;
        nativeHash.update(bigIntToBytes(BigInt(fieldBytes.length), 8));
        nativeHash.update(fieldBytes);
    }
    return encodeHash(finishedBytes(nativeHash), options);
}

// How a place in a JSON value is named in a refusal: "the value" for the value itself, else its path from there.
function placeName(place: string): string {
    return place === '' ? 'the value' : place;
}

/*
 * Refuses, as the bug it is, anything JSON would write as something else, so two values that differ can't hash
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
            throw new TypeError(`hashJson takes JSON, and ${placeName(place)} is ${String(value)}`);
        }
        return;
    }
    if(value === undefined) {
        throw new TypeError(`hashJson takes JSON, and ${placeName(place)} is undefined`);
    }
    if(typeof value !== 'object') {
        throw new TypeError(`hashJson takes JSON, and ${placeName(place)} is a ${typeof value}`);
    }
    if(!Array.isArray(value) && !isPlainObject(value)) {
        throw new TypeError(
            `hashJson takes JSON, and ${placeName(place)} is ${Object.prototype.toString.call(value)}, ` +
                'which JSON would write as something else; convert it first',
        );
    }
    if(ancestors.includes(value)) {
        throw new TypeError(`hashJson takes JSON, and ${placeName(place)} holds itself`);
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
 * The hash of a JSON value as its JSON text with every object's keys sorted, so two values that differ only in the
 * order their keys were written hash the same, and an array's order, which is its meaning, is kept. A value JSON
 * would write as something else is refused as a bug, naming where it sits (see refuseUnlessJson). Takes unknown,
 * checked as it is walked, so a caller's own interface is taken as it is, which JsonType's index signature would refuse.
 *
 * @example
 * hashJson({ b: 2, a: 1 }) === hashJson({ a: 1, b: 2 }) // true
 */
export function hashJson(value: unknown, options?: HashOptionsInterface): string {
    checkHashTextOptions('hashJson', options?.algorithm ?? 'Sha256', options);
    refuseUnlessJson(value, '', []);
    // Existing fingerprints enumerate array-index keys numerically before the other keys.
    return hash(encodeCanonicalJson(value, { keyOrder: 'ArrayIndicesFirst' }), options);
}

// SHA-256, `FIPS 180-4`.
export function sha256(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return hashBytes(input, { algorithm: 'Sha256' });
}

// SHA-256 of SHA-256, what Bitcoin calls HASH256: transaction ids, block hashes and Base58Check checksums.
export function sha256Double(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return sha256(sha256(input));
}

// `RIPEMD-160`, Dobbertin, Bosselaers and Preneel, 1996.
export function ripemd160(input: Uint8Array): Uint8Array<ArrayBuffer> {
    return hashBytes(input, { algorithm: 'Ripemd160' });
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
        tagHash = hashBytes(tag, { algorithm: 'Sha256' });
        tagHashes.set(tag, tagHash);
    }
    const inProgress = startHash({ algorithm: 'Sha256' });
    inProgress.add(tagHash);
    inProgress.add(tagHash);
    for(const part of data) {
        inProgress.add(part);
    }
    return inProgress.finishBytes();
}
