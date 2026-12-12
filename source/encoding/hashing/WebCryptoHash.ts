/*
 * WebCryptoHash - Hash.ts's hash for where Node isn't: a Cloudflare Worker without Node's compatibility, a page, a
 * SharedWorker. It hashes through Web Crypto (`crypto.subtle.digest`), which every one of those has, so it is
 * asynchronous, and it imports nothing built into Node, so it loads where Hash.ts can't.
 *
 * Same options, same answers: text is its UTF-8 bytes, SHA-256 in lowercase hex unless asked otherwise, spelled and
 * cut as HashOptions.ts spells and cuts every hash, so a value hashed here equals Hash.ts's hash of it, which a test
 * holds. Web Crypto makes SHA-1, SHA-256 and SHA-512 among the house's algorithms; MD5 and `RIPEMD-160` it doesn't,
 * so those stay Hash.ts's alone.
 */

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import {
    checkHashTextOptions,
    encodeHash,
    type HashAlgorithmType,
    type HashInputType,
    type HashTextOptionsInterface,
} from '@nexus/source/encoding/hashing/HashOptions';

// The algorithms Web Crypto makes, of the house's.
export type WebCryptoHashAlgorithmType = Extract<HashAlgorithmType, 'Sha256' | 'Sha512' | 'Sha1'>;

export interface WebCryptoHashAlgorithmOptionsInterface {
    // Sha256 unless given.
    readonly algorithm?: WebCryptoHashAlgorithmType;
}

export interface WebCryptoHashOptionsInterface
    extends WebCryptoHashAlgorithmOptionsInterface, HashTextOptionsInterface {}

// Each algorithm's name as Web Crypto knows it. Exported for WebCryptoHmac.ts, whose HMAC is made over the same.
export const WebCryptoHashNames: Readonly<Record<WebCryptoHashAlgorithmType, string>> = {
    Sha256: 'SHA-256',
    Sha512: 'SHA-512',
    Sha1: 'SHA-1',
};

/*
 * The bytes Web Crypto reads: text as its UTF-8 bytes, and bytes as a view over their own ArrayBuffer, made without a
 * copy, so a large upload isn't held twice. Bytes over a SharedArrayBuffer, which Web Crypto refuses, are copied.
 * Exported for WebCryptoHmac.ts, which hands Web Crypto its key and input the same way.
 */
export function webCryptoBytes(input: HashInputType): Uint8Array<ArrayBuffer> {
    if(typeof input === 'string') {
        return utf8ToBytes(input);
    }
    if(input.buffer instanceof ArrayBuffer) {
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    return Uint8Array.from(input);
}

// The hash of text or bytes as bytes of their own, SHA-256 unless the options say otherwise.
export async function hashBytesAsynchronously(
    input: HashInputType,
    options?: WebCryptoHashAlgorithmOptionsInterface,
): Promise<Uint8Array<ArrayBuffer>> {
    const hashBuffer = await crypto.subtle.digest(
        WebCryptoHashNames[options?.algorithm ?? 'Sha256'],
        webCryptoBytes(input),
    );
    return new Uint8Array(hashBuffer);
}

/**
 * The hash of text or bytes, SHA-256 in lowercase hex unless the options say otherwise, equal to Hash.ts's hash of
 * the same. A lengthInCharacters the hash can't be cut to is the caller's defect, and rejects with a RangeError.
 *
 * @example
 * await hashAsynchronously('abc') // Returns "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
 * await hashAsynchronously(body, { encoding: 'Base64' })
 */
export async function hashAsynchronously(
    input: HashInputType,
    options?: WebCryptoHashOptionsInterface,
): Promise<string> {
    checkHashTextOptions('hashAsynchronously', options?.algorithm ?? 'Sha256', options);
    return encodeHash(await hashBytesAsynchronously(input, options), options);
}
