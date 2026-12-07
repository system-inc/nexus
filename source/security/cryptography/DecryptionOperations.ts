// Dependencies - Nexus
import { base64ToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { objectToBuffer } from '@nexus/source/security/cryptography/CryptographyObjectOperations';
import {
    type AuthenticatedDataType,
    InitializationVectorByteLength,
} from '@nexus/source/security/cryptography/EncryptionOperations';
import {
    EncryptedDataKind,
    type EncryptedDataKindType,
} from '@nexus/source/security/cryptography/types/EncryptionTypes';
import { Secret } from '@nexus/source/security/secrets/Secret';

// Decrypts a buffer and returns it decrypted as an ArrayBuffer.
export async function decrypt(
    data: BufferSource | string,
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

    const algorithm: AesGcmParams = {
        name: 'AES-GCM',
        // Web Crypto names this parameter iv, its own spelling of the initialization vector.
        iv: initializationVector,
    };
    // Secret<string> is an object, so check it before the generic
    // `typeof === 'object'` branch below.
    if(authenticatedData instanceof Secret) {
        algorithm.additionalData = utf8ToBytes(authenticatedData.reveal());
    }
    else if(typeof authenticatedData === 'object') {
        algorithm.additionalData = objectToBuffer(authenticatedData);
    }
    else if(typeof authenticatedData === 'string') {
        algorithm.additionalData = utf8ToBytes(authenticatedData);
    }
    const plaintext = await crypto.subtle.decrypt(algorithm, key, ciphertext);
    return plaintext;
}

// Decrypts base64 encoded string data and returns it decrypted as an ArrayBuffer.
export async function decryptToString(
    data: BufferSource | string,
    key: CryptoKey,
    authenticatedData?: AuthenticatedDataType,
): Promise<string> {
    const plaintext = await decrypt(
        // all string inputs to the system are base64 encoded
        data,
        key,
        authenticatedData,
    );
    return new TextDecoder().decode(plaintext);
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
