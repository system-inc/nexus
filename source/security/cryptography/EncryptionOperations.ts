// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { bytesToBase64, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { EncryptedDataKind } from '@nexus/source/security/cryptography/types/EncryptionTypes';
import type { BufferSourceType } from '@nexus/source/security/cryptography/types/WebCryptographyTypes';
import { NativeRandom } from '@nexus/source/security/random/NativeRandom';
import { randomBytes } from '@nexus/source/security/random/Random';
import { Secret } from '@nexus/source/security/secrets/Secret';
import { encodeAuthenticatedObject } from '@nexus/source/structured-text/json/CanonicalJson';

/**
 * Additional Authenticated Data accepted by the AES-GCM wrappers.
 *
 * A `Secret<string>` may be passed directly — it will be unwrapped at the
 * crypto primitive boundary so callers never have to hand-reveal it.
 */
export type AuthenticatedDataType = DictionaryType<unknown> | string | Secret<string>;

// The bytes of initialization vector that lead every encrypted value, drawn fresh for each one, which DecryptionOperations
// reads back off the front.
export const InitializationVectorByteLength = 12;

/*
 * The bytes AES-GCM authenticates alongside the ciphertext, or undefined when there are none, read the same way by
 * encrypt and decrypt so a value encrypted with some authenticated data decrypts only with the same.
 */
export function authenticatedDataBytes(
    authenticatedData: AuthenticatedDataType | undefined,
): Uint8Array<ArrayBuffer> | undefined {
    // Secret<string> is an object, so check it before the generic
    // `typeof === 'object'` branch below.
    if(authenticatedData instanceof Secret) {
        return utf8ToBytes(authenticatedData.reveal());
    }
    if(typeof authenticatedData === 'object') {
        if(authenticatedData === null) throw new Error('Invalid object');
        return utf8ToBytes(encodeAuthenticatedObject(authenticatedData));
    }
    if(typeof authenticatedData === 'string') {
        return utf8ToBytes(authenticatedData);
    }
    return undefined;
}

// Encrypts a buffer and returns the ciphertext as a Uint8Array.
export async function encrypt(
    data: BufferSourceType,
    key: CryptoKey,
    authenticatedData?: AuthenticatedDataType,
): Promise<ArrayBuffer> {
    // From the platform's cryptographic source whatever random is in effect: a repeated vector under one key undoes GCM.
    const initializationVector = randomBytes(InitializationVectorByteLength, NativeRandom.fillBytes);
    const additionalData = authenticatedDataBytes(authenticatedData);
    const ciphertext = await crypto.subtle.encrypt(
        {
            name: 'AES-GCM',
            // Web Crypto names this parameter iv, its own spelling of the initialization vector.
            iv: initializationVector,
            ...(additionalData === undefined ? {} : { additionalData }),
        },
        key,
        data,
    );
    // The initialization vector leads the ciphertext, so decrypting needs nothing but the value itself.
    const initializationVectorAndCiphertext = new Uint8Array(initializationVector.byteLength + ciphertext.byteLength);
    initializationVectorAndCiphertext.set(initializationVector);
    initializationVectorAndCiphertext.set(new Uint8Array(ciphertext), initializationVector.byteLength);
    return initializationVectorAndCiphertext.buffer;
}

// Encrypts a string and returns it the ciphertext as a Uint8Array.
export function encryptString(
    data: string,
    key: CryptoKey,
    authenticatedData?: AuthenticatedDataType,
): Promise<ArrayBuffer> {
    return encrypt(utf8ToBytes(data), key, authenticatedData);
}

// Encrypts a buffer or string and returns it as a base64 encoded string.
export async function encryptToString(
    data: BufferSourceType | string,
    key: CryptoKey,
    authenticatedData?: AuthenticatedDataType,
): Promise<string> {
    let prefix = '';
    let ciphertext: ArrayBuffer;
    if(typeof data === 'string') {
        prefix += `${EncryptedDataKind.String.toString()}:`;
        ciphertext = await encryptString(data, key, authenticatedData);
    }
    else {
        prefix += `${EncryptedDataKind.Buffer.toString()}:`;
        ciphertext = await encrypt(data, key, authenticatedData);
    }
    return prefix + bytesToBase64(ciphertext);
}
