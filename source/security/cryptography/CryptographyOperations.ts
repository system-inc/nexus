// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { base64ToBytes, bytesToBase64, bytesToHex } from '@nexus/source/encoding/ByteEncoding';
import { objectToBuffer } from '@nexus/source/security/cryptography/CryptographyObjectOperations';
import type {
    BufferSourceType,
    SignatureAlgorithmType,
} from '@nexus/source/security/cryptography/types/WebCryptographyTypes';

// Signs data and returns the signature as a base64 encoded string.
export async function sign(
    data: BufferSourceType | string,
    key: CryptoKey,
    algorithm: SignatureAlgorithmType,
): Promise<string> {
    const dataBuffer = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const signature = await crypto.subtle.sign(algorithm, key, dataBuffer);
    return bytesToBase64(signature);
}

// Verifies a signature.
export function verify(
    data: BufferSourceType | string,
    signature: string,
    key: CryptoKey,
    algorithm: SignatureAlgorithmType,
): Promise<boolean> {
    const dataBuffer = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    return crypto.subtle.verify(algorithm, key, base64ToBytes(signature), dataBuffer);
}

// Hashes data and returns the hash as a base64 or hex encoded string.
export async function hash(data: BufferSourceType | string, format: 'base64' | 'hex'): Promise<string> {
    const dataBuffer = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const hashBuffer = await crypto.subtle.digest(
        {
            name: 'SHA-256',
        },
        dataBuffer,
    );
    return format === 'hex' ? bytesToHex(hashBuffer) : bytesToBase64(hashBuffer);
}

// Hashes an object and returns the hash as a base64 or hex encoded string.
export function hashObject(object: DictionaryType<unknown>, format: 'base64' | 'hex' = 'base64'): Promise<string> {
    const buffer = objectToBuffer(object);
    return hash(buffer, format);
}
