/*
 * Base58 - the Bitcoin alphabet's base 58, and Base58Check, which adds a four-byte checksum: legacy
 * addresses, `WIF` private keys and `BIP-32`'s extended keys are all written this way.
 *
 * The alphabet and the encoding are Bitcoin Core's `src/base58.cpp`: the 58 characters left once 0, O,
 * I and l are removed, big-endian, with each leading zero byte written as a leading "1". Base58Check
 * appends the first four bytes of SHA-256(SHA-256(payload)) before encoding, and decoding refuses a
 * string whose checksum doesn't match, so a mistyped address fails here rather than paying a stranger.
 *
 * Base58Check's checksum is BitcoinHashes.ts's double SHA-256, made at once through the hash in effect, which Node's
 * engine makes and Web Crypto's refuses. Plain base 58 is pure.
 */

// Dependencies - Nexus
import { bytesAreEqual, concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { sha256Double } from '@nexus/source/encoding/hashing/BitcoinHashes';

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
// Each character's value, or -1 for a character outside the alphabet.
const characterValues = new Int8Array(128).fill(-1);
for(let index = 0; index < alphabet.length; index++) {
    characterValues[alphabet.charCodeAt(index)] = index;
}

// Bytes as base 58. Each leading zero byte becomes a leading "1".
export function base58Encode(bytes: Uint8Array): string {
    let leadingZeros = 0;
    while(leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
        leadingZeros++;
    }
    let value = 0n;
    for(const byte of bytes) {
        value = (value << 8n) | BigInt(byte);
    }
    let encoded = '';
    while(value > 0n) {
        encoded = alphabet.charAt(Number(value % 58n)) + encoded;
        value /= 58n;
    }
    return '1'.repeat(leadingZeros) + encoded;
}

// Base 58 as bytes, or null when the text holds a character outside the alphabet.
export function base58Decode(text: string): Uint8Array<ArrayBuffer> | null {
    let leadingOnes = 0;
    while(leadingOnes < text.length && text.charAt(leadingOnes) === '1') {
        leadingOnes++;
    }
    let value = 0n;
    for(let index = 0; index < text.length; index++) {
        const code = text.charCodeAt(index);
        const characterValue = code < 128 ? (characterValues[code] ?? -1) : -1;
        if(characterValue < 0) {
            return null;
        }
        value = value * 58n + BigInt(characterValue);
    }
    const body: number[] = [];
    while(value > 0n) {
        body.unshift(Number(value & 0xffn));
        value >>= 8n;
    }
    const bytes = new Uint8Array(leadingOnes + body.length);
    bytes.set(body, leadingOnes);
    return bytes;
}

// A payload as Base58Check: the payload, then the first four bytes of its double SHA-256, in base 58.
export function base58CheckEncode(payload: Uint8Array): string {
    return base58Encode(concatenateBytes([payload, sha256Double(payload).subarray(0, 4)]));
}

// A Base58Check string's payload, or null when it isn't base 58 or its checksum doesn't match.
export function base58CheckDecode(text: string): Uint8Array<ArrayBuffer> | null {
    const bytes = base58Decode(text);
    if(bytes === null || bytes.length < 4) {
        return null;
    }
    const payload = bytes.slice(0, bytes.length - 4);
    if(!bytesAreEqual(sha256Double(payload).subarray(0, 4), bytes.subarray(bytes.length - 4))) {
        return null;
    }
    return payload;
}
