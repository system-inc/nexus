// Dependencies - Nexus
import { base64ToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { objectToBuffer } from '@nexus/source/security/cryptography/CryptographyObjectOperations';
import type { AuthenticatedDataType } from '@nexus/source/security/cryptography/EncryptionOperations';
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
    // buffersource to uint8array
    let iv: Uint8Array<ArrayBuffer>;
    let ciphertext: Uint8Array<ArrayBuffer>;

    // If data is a string, convert to buffer
    // all string inputs to the system are base64 encoded
    const dataBuffer = typeof data === 'string' ? base64ToBytes(data) : data;

    // Create views into the buffer, this avoids copying the data
    if(ArrayBuffer.isView(dataBuffer)) {
        iv = new Uint8Array(dataBuffer.buffer, dataBuffer.byteOffset, 12);
        ciphertext = new Uint8Array(dataBuffer.buffer, dataBuffer.byteOffset + 12, dataBuffer.byteLength - 12);
    }
    else {
        iv = new Uint8Array(dataBuffer, 0, 12);
        ciphertext = new Uint8Array(dataBuffer, 12);
    }

    const algorithm: AesGcmParams = {
        name: 'AES-GCM',
        iv: iv,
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
    const [kind, cipherText, ...extraParts] = data.split(':');
    if(kind === undefined || cipherText === undefined || extraParts.length > 0) {
        throw new Error('Invalid data');
    }

    const type = parseInt(kind, 10) as EncryptedDataKindType;

    if(type === EncryptedDataKind.String) {
        return decryptToString(cipherText, key, authenticatedData);
    }
    else if(type === EncryptedDataKind.Buffer) {
        return decrypt(cipherText, key, authenticatedData);
    }

    throw new Error('Invalid type');
}
