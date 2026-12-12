/*
 * Hash - every hash with no key: text or bytes in, SHA-256 in lowercase hex unless asked otherwise, spelled as hex,
 * base64 or base64url and cut to a length when asked. It also hashes a list of fields framed so their boundaries can't
 * blur, a JSON value with its keys sorted, and content that arrives in pieces.
 *
 * Hashing is a capability, and Hash is how code reaches it: each call hashes through currentHash(), the hash runWithHash
 * handed the work, or the entered environment's (see environment/Environment.ts). Worlds differ only in the engine:
 * Node's, the test's and a simulated one hash with node:crypto (hash/HashNativeAdapter.ts), and a Cloudflare Worker's
 * and a page's with Web Crypto (hash/HashWebCryptoAdapter.ts). Everything else, the options, spelling the bytes,
 * cutting them, framing fields and writing JSON canonically, is the same in every world and lives here, so a hash made
 * in one world equals the one made of the same in another.
 *
 * Every call but Hash.start has an asynchronous twin, Hash.digestAsynchronously beside Hash.digest and so on, since Web
 * Crypto answers only with a promise: code that may run where Node isn't calls the twins. The synchronous members stay
 * for code that runs in Node, since a fingerprint is a few microseconds of work, and a key derivation or a
 * transaction's sighash is a chain of small hashes, so an await on each would only add microtasks. Hash.start has no
 * twin, since Web Crypto hashes no stream piece by piece. Web Crypto makes neither SHA-224, MD5 nor `RIPEMD-160`, so a
 * Worker or a page asking for one is refused by name. Bitcoin's hashes, by the names its documents use, are
 * BitcoinHashes.ts's, built over this.
 *
 * It lives under encoding, not security, because no adversary is guarded against here: a content fingerprint, a
 * checksum, a Git object's name and a Bitcoin transaction's id are each made from what anyone can read, so the hash
 * only names content. security/cryptography stays the folder where every import guards a secret, and HMAC, a hash
 * under a key, lives there in Hmac.ts.
 *
 * Node's createHash takes an algorithm as any text OpenSSL knows and an encoding as any text Buffer knows, so a typo
 * is found when it runs, and its hash can't be cut or spelled base64url without a second step at every call. Here
 * both are closed sets, a length is checked against the hash it cuts, and a hash used after it finished says so
 * as the bug it is rather than with OpenSSL's words. Every answer in bytes is a Uint8Array over its own ArrayBuffer,
 * never a Node Buffer, so a caller comparing or slicing the result gets plain bytes.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import {
    bigIntToBytes,
    bytesToBase64,
    bytesToBase64Url,
    bytesToHex,
    concatenateBytes,
    utf8ToBytes,
} from '@nexus/source/encoding/ByteEncoding';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { BugError } from '@nexus/source/errors/Bug';
import { encodeCanonicalJson } from '@nexus/source/serialization/CanonicalJson';
import { isPlainObject } from '@nexus/source/validation/Guard';

/*
 * The algorithm produces a hash, also called a digest. Sha256 is the default. Sha384 and Sha224 are SHA-512 and
 * SHA-256 cut short with their own starting values, as `FIPS 180-4` defines them. Md5 and Sha1 allow collisions and
 * are provided for compatibility with a Drive file's md5Checksum, S3's Content-MD5 and Git object names. Bitcoin
 * uses Ripemd160 for HASH160.
 */
export type HashAlgorithmType = 'Sha256' | 'Sha384' | 'Sha512' | 'Sha224' | 'Sha1' | 'Md5' | 'Ripemd160';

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

// Each algorithm's name as OpenSSL knows it, and how many bytes its hash is.
export const HashAlgorithms: Readonly<
    Record<HashAlgorithmType, { readonly openSslName: string; readonly lengthInBytes: number }>
> = {
    Sha256: { openSslName: 'sha256', lengthInBytes: 32 },
    Sha384: { openSslName: 'sha384', lengthInBytes: 48 },
    Sha512: { openSslName: 'sha512', lengthInBytes: 64 },
    Sha224: { openSslName: 'sha224', lengthInBytes: 28 },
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

// Refuses a lengthInCharacters the algorithm's hash can't be cut to, naming the call, before any work is done.
// Exported for Hmac.ts and FileHash.ts, whose answers are spelled and cut as a hash's are.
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

// Spells a hash's bytes in the encoding, cut to the length asked. The options were checked with
// checkHashTextOptions before the hash was made.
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

// A hash an adapter is making from pieces given in order, which Hash.start keeps from being used after its finish.
export interface HashAdapterInProgressInterface {
    // Adds a piece after those before it.
    readonly add: (input: Uint8Array) => void;
    // The hash of the pieces so far, as bytes of their own, leaving the hash open for more.
    readonly snapshotBytes: () => Uint8Array<ArrayBuffer>;
    // The hash of every piece, as bytes of their own. Asked once.
    readonly finishBytes: () => Uint8Array<ArrayBuffer>;
}

/*
 * A world's engine for hashing: node:crypto's in Node (HashNativeAdapter.ts), Web Crypto's in a Worker and a page
 * (HashWebCryptoAdapter.ts). It hashes bytes, at once or asynchronously, and starts a hash made from pieces; text,
 * options and spelling are Hash's. Every answer is bytes over their own ArrayBuffer.
 */
export interface HashAdapterInterface {
    // The hash of input under algorithm.
    readonly digestBytes: (algorithm: HashAlgorithmType, input: Uint8Array) => Uint8Array<ArrayBuffer>;
    // The hash of input under algorithm, answered asynchronously, as Web Crypto answers.
    readonly digestBytesAsynchronously: (
        algorithm: HashAlgorithmType,
        input: Uint8Array,
    ) => Promise<Uint8Array<ArrayBuffer>>;
    // A hash under algorithm made from pieces added in order.
    readonly start: (algorithm: HashAlgorithmType) => HashAdapterInProgressInterface;
}

const hashes = defineCapability<HashAdapterInterface>('Hash', function(environment) {
    return environment.hash;
});

// The hash this work was handed, the innermost when runs nest, or the entered environment's outside every run.
export function currentHash(): HashAdapterInterface {
    return hashes.currentAdapter();
}

// Runs work, and everything it awaits or schedules, hashing through hash, answering what work answers.
export function runWithHash<Result>(hash: HashAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ hash }, work);
}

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

// Text as its UTF-8 bytes, bytes as they are.
function inputBytes(input: HashInputType): Uint8Array {
    return typeof input === 'string' ? utf8ToBytes(input) : input;
}

// The hash of text or bytes as bytes of their own, SHA-256 unless the options say otherwise.
function digestBytes(input: HashInputType, options?: HashAlgorithmOptionsInterface): Uint8Array<ArrayBuffer> {
    return currentHash().digestBytes(options?.algorithm ?? 'Sha256', inputBytes(input));
}

// The hash of text or bytes as bytes of their own, SHA-256 unless the options say otherwise, answered asynchronously.
function digestBytesAsynchronously(
    input: HashInputType,
    options?: HashAlgorithmOptionsInterface,
): Promise<Uint8Array<ArrayBuffer>> {
    return currentHash().digestBytesAsynchronously(options?.algorithm ?? 'Sha256', inputBytes(input));
}

/**
 * The hash of text or bytes, SHA-256 in lowercase hex unless the options say otherwise.
 *
 * @example
 * Hash.digest('abc') // Returns "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
 * Hash.digest(bytes, { algorithm: 'Md5', encoding: 'Base64' }) // S3's Content-MD5
 * Hash.digest(token, { lengthInCharacters: 12 }) // Returns "ba7816bf8f01" for "abc"
 */
function digest(input: HashInputType, options?: HashOptionsInterface): string {
    checkHashTextOptions('Hash.digest', options?.algorithm ?? 'Sha256', options);
    return encodeHash(digestBytes(input, options), options);
}

/**
 * Hash.digest's twin, answered asynchronously, for code that may run where Node isn't. A lengthInCharacters the hash
 * can't be cut to is the caller's defect, and rejects with a RangeError.
 *
 * @example
 * await Hash.digestAsynchronously(body, { encoding: 'Base64' })
 */
async function digestAsynchronously(input: HashInputType, options?: HashOptionsInterface): Promise<string> {
    checkHashTextOptions('Hash.digestAsynchronously', options?.algorithm ?? 'Sha256', options);
    return encodeHash(await digestBytesAsynchronously(input, options), options);
}

/**
 * A hash made from pieces added in order, which finishes as the hash of them joined would. Web Crypto hashes no
 * stream piece by piece, so a Worker or a page is refused, told to hash the joined pieces asynchronously instead.
 *
 * @example
 * const download = Hash.start();
 * for await(const piece of body) download.add(piece);
 * const sha256 = download.finish();
 */
function start(options?: HashAlgorithmOptionsInterface): HashInProgressInterface {
    const algorithm = options?.algorithm ?? 'Sha256';
    const inProgress = currentHash().start(algorithm);
    let finished = false;
    // Refuses a use after the finish, which Node would answer with an error that reads as a failure of OpenSSL's.
    const refuseIfFinished = function(call: string): void {
        if(finished) {
            throw new BugError(`Hash.start: ${call} after it finished`);
        }
    };
    const finishOnce = function(call: string): Uint8Array<ArrayBuffer> {
        refuseIfFinished(call);
        finished = true;
        return inProgress.finishBytes();
    };
    return {
        add: function(input: HashInputType): void {
            refuseIfFinished('add');
            inProgress.add(inputBytes(input));
        },
        snapshot: function(textOptions?: HashTextOptionsInterface): string {
            refuseIfFinished('snapshot');
            checkHashTextOptions('snapshot', algorithm, textOptions);
            return encodeHash(inProgress.snapshotBytes(), textOptions);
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

/*
 * A list of fields as the bytes their hash is made of: each field's length in bytes, eight bytes big-endian, then its
 * bytes, which reads back one way only. Text is its UTF-8 bytes.
 */
function framedFields(fields: readonly HashInputType[]): Uint8Array<ArrayBuffer> {
    return concatenateBytes(
        fields.flatMap(function(field) {
            const fieldBytes = inputBytes(field);
            return [bigIntToBytes(BigInt(fieldBytes.length), 8), fieldBytes];
        }),
    );
}

/**
 * The hash of a list of fields, each framed by its length so no two lists hash alike unless their fields are the
 * same. Joining fields with a separator blurs them: ['a\0', 'b'] and ['a', '\0b'] join to the same text, and so do
 * ['ab', ''] and ['', 'ab'] with no separator at all. Here each field is written as its length in bytes, eight bytes
 * big-endian, then its bytes, which reads back one way only. Text is its UTF-8 bytes, so 'a' and the byte 0x61 are
 * one field; a caller whose fields differ by kind says so in a field of its own.
 *
 * @example
 * Hash.digestFields([organizationName, query, String(limit)], { lengthInCharacters: 16 })
 */
function digestFields(fields: readonly HashInputType[], options?: HashOptionsInterface): string {
    const algorithm = options?.algorithm ?? 'Sha256';
    checkHashTextOptions('Hash.digestFields', algorithm, options);
    return encodeHash(currentHash().digestBytes(algorithm, framedFields(fields)), options);
}

// Hash.digestFields's twin, answered asynchronously, for code that may run where Node isn't.
async function digestFieldsAsynchronously(
    fields: readonly HashInputType[],
    options?: HashOptionsInterface,
): Promise<string> {
    const algorithm = options?.algorithm ?? 'Sha256';
    checkHashTextOptions('Hash.digestFieldsAsynchronously', algorithm, options);
    return encodeHash(await currentHash().digestBytesAsynchronously(algorithm, framedFields(fields)), options);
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
 * undefined is let through, since JSON reads it as no member, as a caller writing the object does. Each refusal names
 * the call that was made.
 */
function refuseUnlessJson(call: string, value: unknown, place: string, ancestors: readonly object[]): void {
    if(value === null || typeof value === 'string' || typeof value === 'boolean') {
        return;
    }
    if(typeof value === 'number') {
        if(!Number.isFinite(value)) {
            throw new TypeError(`${call} takes JSON, and ${placeName(place)} is ${String(value)}`);
        }
        return;
    }
    if(value === undefined) {
        throw new TypeError(`${call} takes JSON, and ${placeName(place)} is undefined`);
    }
    if(typeof value !== 'object') {
        throw new TypeError(`${call} takes JSON, and ${placeName(place)} is a ${typeof value}`);
    }
    if(!Array.isArray(value) && !isPlainObject(value)) {
        throw new TypeError(
            `${call} takes JSON, and ${placeName(place)} is ${Object.prototype.toString.call(value)}, ` +
                'which JSON would write as something else; convert it first',
        );
    }
    if(ancestors.includes(value)) {
        throw new TypeError(`${call} takes JSON, and ${placeName(place)} holds itself`);
    }
    // The objects above a member and the one it is in, so a value met again inside itself is told from one met twice.
    const ancestorsOfMembers = [...ancestors, value];
    if(Array.isArray(value)) {
        // Counted by its length, not walked with forEach, so a hole is read as the undefined JSON would write as null.
        for(let index = 0; index < value.length; index++) {
            refuseUnlessJson(call, value[index], `${place}[${String(index)}]`, ancestorsOfMembers);
        }
    }
    else {
        for(const [key, member] of Object.entries(value)) {
            if(member !== undefined) {
                refuseUnlessJson(call, member, `${place}.${key}`, ancestorsOfMembers);
            }
        }
    }
}

// The JSON text a value is hashed as, its keys sorted, once refuseUnlessJson has let it through, naming call if not.
function canonicalJsonText(call: string, value: unknown, options: HashOptionsInterface | undefined): string {
    checkHashTextOptions(call, options?.algorithm ?? 'Sha256', options);
    refuseUnlessJson(call, value, '', []);
    // Existing fingerprints enumerate array-index keys numerically before the other keys.
    return encodeCanonicalJson(value, { keyOrder: 'ArrayIndicesFirst' });
}

/**
 * The hash of a JSON value as its JSON text with every object's keys sorted, so two values that differ only in the
 * order their keys were written hash the same, and an array's order, which is its meaning, is kept. A value JSON
 * would write as something else is refused as a bug, naming where it sits (see refuseUnlessJson). Takes unknown,
 * checked as it is walked, so a caller's own interface is taken as it is, which JsonType's index signature would refuse.
 *
 * @example
 * Hash.digestJson({ b: 2, a: 1 }) === Hash.digestJson({ a: 1, b: 2 }) // true
 */
function digestJson(value: unknown, options?: HashOptionsInterface): string {
    return digest(canonicalJsonText('Hash.digestJson', value, options), options);
}

// Hash.digestJson's twin, answered asynchronously, for code that may run where Node isn't. A value JSON would write as
// something else rejects as the bug it is.
async function digestJsonAsynchronously(value: unknown, options?: HashOptionsInterface): Promise<string> {
    const text = canonicalJsonText('Hash.digestJsonAsynchronously', value, options);
    return encodeHash(await digestBytesAsynchronously(text, options), options);
}

// Hash as callers reach it: each hash at once, its asynchronous twin, and a hash made from pieces.
export interface HashInterface {
    readonly digest: typeof digest;
    readonly digestBytes: typeof digestBytes;
    readonly digestFields: typeof digestFields;
    readonly digestJson: typeof digestJson;
    readonly start: typeof start;
    readonly digestAsynchronously: typeof digestAsynchronously;
    readonly digestBytesAsynchronously: typeof digestBytesAsynchronously;
    readonly digestFieldsAsynchronously: typeof digestFieldsAsynchronously;
    readonly digestJsonAsynchronously: typeof digestJsonAsynchronously;
}

/**
 * The Hash capability: Hash.digest, Hash.digestBytes, Hash.digestFields, Hash.digestJson and Hash.start, and the
 * asynchronous twins, each hashing through the hash in effect.
 *
 * @example
 * const fingerprint = Hash.digest(content, { lengthInCharacters: 16 });
 * const signature = await Hash.digestAsynchronously(body, { encoding: 'Base64' });
 */
export const Hash: HashInterface = {
    digest,
    digestBytes,
    digestFields,
    digestJson,
    start,
    digestAsynchronously,
    digestBytesAsynchronously,
    digestFieldsAsynchronously,
    digestJsonAsynchronously,
};
