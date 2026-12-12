/*
 * HashOptions - what every hash in nexus is asked for, and how its answer is spelled: the algorithms, the text
 * encodings, the options a call takes, and the helpers that check a length and spell the bytes. Hash.ts, Hmac.ts,
 * FileHash.ts and WebCryptoHash.ts all speak this one vocabulary.
 *
 * It reaches nothing outside the program, so it loads anywhere: Hash.ts imports Node's crypto at its top, and a
 * Worker without Node's compatibility can't load it, while WebCryptoHash.ts can load this.
 */

// Dependencies - Nexus
import { bytesToBase64, bytesToBase64Url, bytesToHex } from '@nexus/source/encoding/ByteEncoding';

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

// Each algorithm's name as OpenSSL knows it, and how many bytes its hash is.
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

// Refuses a lengthInCharacters the algorithm's hash can't be cut to, naming the call, before any work is done.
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
