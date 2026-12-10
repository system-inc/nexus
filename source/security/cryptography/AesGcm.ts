// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { base64ToBytes, bytesToBase64, bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Random } from '@nexus/source/security/Random';
import {
    EncryptedDataKind,
    type EncryptedDataKindType,
} from '@nexus/source/security/cryptography/encryption/EncryptionTypes';
import type { BufferSourceType } from '@nexus/source/security/cryptography/types/WebCryptographyTypes';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';
import { Secret } from '@nexus/source/security/secrets/Secret';
import { encodeAuthenticatedObject } from '@nexus/source/serialization/CanonicalJson';

// Creates a new AES key.
export function newAesKey(): Promise<CryptoKey> {
    return crypto.subtle.generateKey(
        {
            name: 'AES-GCM',
            length: 128,
        },
        true,
        ['encrypt', 'decrypt'],
    );
}

// Imports an AES key from a base64 encoded string.
export function importAesKey(privateKey: string): Promise<CryptoKey> {
    const buffer = base64ToBytes(privateKey);
    return crypto.subtle.importKey(
        'raw',
        buffer,
        {
            name: 'AES-GCM',
            length: 128,
        },
        true,
        ['encrypt', 'decrypt'],
    );
}

/**
 * Additional Authenticated Data accepted by the AES-GCM wrappers.
 *
 * A `Secret<string>` may be passed directly — it will be unwrapped at the
 * crypto primitive boundary so callers never have to hand-reveal it.
 */
export type AuthenticatedDataType = DictionaryType<unknown> | string | Secret<string>;

// The byte length of the fresh initialization vector that prefixes every encrypted value.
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
    const initializationVector = Random.bytes(InitializationVectorByteLength, RandomNativeAdapter.fillBytes);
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

// Decrypts a buffer and returns it decrypted as an ArrayBuffer.
export async function decrypt(
    data: BufferSourceType | string,
    key: CryptoKey,
    authenticatedData?: AuthenticatedDataType,
): Promise<ArrayBuffer> {
    let initializationVector: Uint8Array<ArrayBuffer>;
    let ciphertext: Uint8Array<ArrayBuffer>;

    // If data is a string, convert to buffer
    // all string inputs to the system are base64 encoded
    const dataBuffer = typeof data === 'string' ? base64ToBytes(data) : data;

    // A value cut short or tampered with is refused here as invalid data, a failure, where the views below would
    // throw a RangeError, a bug's kind, for a length they can't cover.
    if(dataBuffer.byteLength < InitializationVectorByteLength) {
        throw new Error('Invalid data: shorter than its initialization vector');
    }

    // Create views into the buffer, this avoids copying the data
    if(ArrayBuffer.isView(dataBuffer)) {
        initializationVector = new Uint8Array(dataBuffer.buffer, dataBuffer.byteOffset, InitializationVectorByteLength);
        ciphertext = new Uint8Array(
            dataBuffer.buffer,
            dataBuffer.byteOffset + InitializationVectorByteLength,
            dataBuffer.byteLength - InitializationVectorByteLength,
        );
    }
    else {
        initializationVector = new Uint8Array(dataBuffer, 0, InitializationVectorByteLength);
        ciphertext = new Uint8Array(dataBuffer, InitializationVectorByteLength);
    }

    const additionalData = authenticatedDataBytes(authenticatedData);
    const plaintext = await crypto.subtle.decrypt(
        {
            name: 'AES-GCM',
            // Web Crypto names this parameter iv, its own spelling of the initialization vector.
            iv: initializationVector,
            ...(additionalData === undefined ? {} : { additionalData }),
        },
        key,
        ciphertext,
    );
    return plaintext;
}

// Decrypts base64 encoded string data and returns it decrypted as an ArrayBuffer.
export async function decryptToString(
    data: BufferSourceType | string,
    key: CryptoKey,
    authenticatedData?: AuthenticatedDataType,
): Promise<string> {
    const plaintext = await decrypt(
        // all string inputs to the system are base64 encoded
        data,
        key,
        authenticatedData,
    );
    return bytesToUtf8(plaintext);
}

// Decrypts base64 encoded string data and returns it decrypted as an ArrayBuffer.
export function decryptString(
    data: string,
    key: CryptoKey,
    authenticatedData?: AuthenticatedDataType,
): Promise<string | ArrayBuffer> {
    // Both halves must be present and nothing may follow them, so a malformed
    // value is rejected here rather than having its tail silently dropped.
    // Testing the parts themselves is also what narrows them for the reads below.
    const [kind, ciphertext, ...extraParts] = data.split(':');
    if(kind === undefined || ciphertext === undefined || extraParts.length > 0) {
        throw new Error('Invalid data');
    }

    const type = parseInt(kind, 10) as EncryptedDataKindType;

    if(type === EncryptedDataKind.String) {
        return decryptToString(ciphertext, key, authenticatedData);
    }
    else if(type === EncryptedDataKind.Buffer) {
        return decrypt(ciphertext, key, authenticatedData);
    }

    throw new Error('Invalid type');
}
