/*
 * AesCbc - AES in cipher block chaining mode, `NIST SP 800-38A` section 6.2, under a key and initialization vector the
 * caller supplies, for the protocols that speak it: AirPlay 1 encrypts each audio packet this way, and Meross plugs
 * encrypt their /config bodies this way. The key is 16, 24 or 32 bytes, AES-128, AES-192 or AES-256; the
 * initialization vector is one 16-byte block.
 *
 * CBC authenticates nothing: whoever can change the ciphertext changes the plaintext, and a receiver that says whether
 * the padding was good tells an attacker the plaintext a byte at a time. So it is here for wire formats that require
 * it, never for a new design, which encrypts with AES-GCM through Encryption.ts.
 *
 * Padding is the caller's choice and part of the wire format, so it is always named. None takes and gives whole
 * 16-byte blocks only, and anything else is answered as a failure before any work is done, since a protocol that pads
 * its own way (Meross with zeros) or leaves its tail clear (AirPlay) decides what a partial block means. Pkcs7 is
 * RFC 5652 section 6.3's padding, one to sixteen bytes each holding the padding's length, added on encrypting and
 * checked and taken off on decrypting.
 *
 * Node-only and synchronous, through node:crypto, which is OpenSSL. Web Crypto's AES-CBC always pads with PKCS#7 and
 * answers a promise, and AirPlay encrypts a packet every eight milliseconds on a synchronous path. The cipher here only
 * ever sees whole blocks with OpenSSL's own padding off, and the padding is done in this file, so no input reaches
 * OpenSSL that it could refuse. Every result is a Uint8Array backed by its own ArrayBuffer.
 */

// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// Dependencies - Nexus
import { concatenateBytes } from '@nexus/source/encoding/ByteEncoding';

// The length of an AES block, and so of the initialization vector and of every whole piece CBC works in.
export const AesBlockLengthInBytes = 16;

// How the plaintext is brought to whole blocks: not at all, or with RFC 5652's PKCS#7 padding.
export type AesCbcPaddingType = 'None' | 'Pkcs7';

export interface AesCbcParametersInterface {
    // 16, 24 or 32 bytes, for AES-128, AES-192 or AES-256. Any other length is the caller's defect, a RangeError.
    readonly key: Uint8Array;
    // One block, 16 bytes. Any other length is the caller's defect, a RangeError.
    readonly initializationVector: Uint8Array;
    readonly padding: AesCbcPaddingType;
}

// Why encrypting or decrypting could not be done: input that is not whole blocks, or PKCS#7 padding that is not.
export type AesCbcFailureType = 'NotWholeBlocks' | 'InvalidPadding';

export type AesCbcEncryptResultType =
    | { readonly outcome: 'Success'; readonly ciphertext: Uint8Array<ArrayBuffer> }
    | { readonly outcome: 'Failure'; readonly failure: 'NotWholeBlocks'; readonly message: string };

export type AesCbcDecryptResultType =
    | { readonly outcome: 'Success'; readonly plaintext: Uint8Array<ArrayBuffer> }
    | { readonly outcome: 'Failure'; readonly failure: AesCbcFailureType; readonly message: string };

// OpenSSL's name for CBC under each key length AES takes.
const cipherNamesByKeyLength: ReadonlyMap<number, string> = new Map([
    [16, 'aes-128-cbc'],
    [24, 'aes-192-cbc'],
    [32, 'aes-256-cbc'],
]);

// OpenSSL's name for the cipher the key's length chooses, after refusing a key or initialization vector of no length
// AES takes as the caller's defect, naming the call.
function cipherName(call: string, parameters: AesCbcParametersInterface): string {
    const name = cipherNamesByKeyLength.get(parameters.key.length);
    if(name === undefined) {
        throw new RangeError(`${call} takes a key of 16, 24 or 32 bytes, not ${String(parameters.key.length)}`);
    }
    if(parameters.initializationVector.length !== AesBlockLengthInBytes) {
        throw new RangeError(
            `${call} takes an initialization vector of 16 bytes, not ${String(parameters.initializationVector.length)}`,
        );
    }
    return name;
}

// The failure for input that is not whole blocks, naming what it was.
function notWholeBlocks(what: string, length: number): Extract<AesCbcEncryptResultType, { outcome: 'Failure' }> {
    return {
        outcome: 'Failure',
        failure: 'NotWholeBlocks',
        message: `AES-CBC takes ${what} of whole 16-byte blocks, and this is ${String(length)} bytes`,
    };
}

// Runs whole blocks through an OpenSSL cipher with its own padding off, so it neither adds a block nor refuses one.
function runWholeBlocks(
    cipher: NodeCrypto.Cipheriv | NodeCrypto.Decipheriv,
    input: Uint8Array,
): Uint8Array<ArrayBuffer> {
    cipher.setAutoPadding(false);
    return concatenateBytes([cipher.update(input), cipher.final()]);
}

/**
 * The plaintext encrypted under the key and initialization vector, a fresh chain from that vector, padded as the
 * parameters say. With padding None a plaintext that is not whole blocks is a NotWholeBlocks failure; with Pkcs7
 * every plaintext encrypts, to one to sixteen bytes longer.
 *
 * @example
 * const encrypted = aesCbcEncrypt(body, { key, initializationVector, padding: 'None' });
 * if(encrypted.outcome === 'Success') send(encrypted.ciphertext);
 */
export function aesCbcEncrypt(plaintext: Uint8Array, parameters: AesCbcParametersInterface): AesCbcEncryptResultType {
    const name = cipherName('aesCbcEncrypt', parameters);
    let wholeBlocks = plaintext;
    if(parameters.padding === 'Pkcs7') {
        const paddingLength = AesBlockLengthInBytes - (plaintext.length % AesBlockLengthInBytes);
        wholeBlocks = concatenateBytes([plaintext, new Uint8Array(paddingLength).fill(paddingLength)]);
    }
    else if(plaintext.length % AesBlockLengthInBytes !== 0) {
        return notWholeBlocks('plaintext', plaintext.length);
    }
    const cipher = NodeCrypto.createCipheriv(name, parameters.key, parameters.initializationVector);
    return { outcome: 'Success', ciphertext: runWholeBlocks(cipher, wholeBlocks) };
}

/**
 * The ciphertext decrypted under the key and initialization vector, its padding checked and taken off as the
 * parameters say. Ciphertext that is not whole blocks is a NotWholeBlocks failure; with Pkcs7, a last block that does
 * not end in one to sixteen bytes each holding that count is an InvalidPadding failure, as is no block at all.
 *
 * @example
 * const decrypted = aesCbcDecrypt(reply, { key, initializationVector, padding: 'None' });
 * if(decrypted.outcome === 'Failure') return {};
 */
export function aesCbcDecrypt(ciphertext: Uint8Array, parameters: AesCbcParametersInterface): AesCbcDecryptResultType {
    const name = cipherName('aesCbcDecrypt', parameters);
    if(ciphertext.length % AesBlockLengthInBytes !== 0) {
        return notWholeBlocks('ciphertext', ciphertext.length);
    }
    const decipher = NodeCrypto.createDecipheriv(name, parameters.key, parameters.initializationVector);
    const padded = runWholeBlocks(decipher, ciphertext);
    if(parameters.padding === 'None') {
        return { outcome: 'Success', plaintext: padded };
    }
    /*
     * The last byte is the padding's length, and every one of the last sixteen bytes it covers must hold it. Each of
     * the last sixteen is read whatever the length says, so the work does not depend on the padding.
     */
    const paddingLength = padded[padded.length - 1] ?? 0;
    let mismatch = paddingLength < 1 || paddingLength > AesBlockLengthInBytes ? 1 : 0;
    for(let fromEnd = 1; fromEnd <= Math.min(AesBlockLengthInBytes, padded.length); fromEnd++) {
        const covered = fromEnd <= paddingLength ? 0xff : 0;
        mismatch |= ((padded[padded.length - fromEnd] ?? 0) ^ paddingLength) & covered;
    }
    if(mismatch !== 0) {
        return {
            outcome: 'Failure',
            failure: 'InvalidPadding',
            message: 'AES-CBC decrypted to a last block without valid PKCS#7 padding',
        };
    }
    return { outcome: 'Success', plaintext: padded.slice(0, padded.length - paddingLength) };
}
