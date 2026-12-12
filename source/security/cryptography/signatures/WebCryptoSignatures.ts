/*
 * Signing and verifying under a key, through Web Crypto. A hash with no key is encoding/hashing/Hash.ts's: Hash.digest
 * for text or bytes, Hash.digestJson for a value with its keys sorted.
 */

// Dependencies - Nexus
import { base64ToBytes, bytesToBase64, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type {
    BufferSourceType,
    SignatureAlgorithmType,
} from '@nexus/source/security/cryptography/WebCryptographyTypes';

// Signs data and returns the signature as a base64 encoded string.
export async function sign(
    data: BufferSourceType | string,
    key: CryptoKey,
    algorithm: SignatureAlgorithmType,
): Promise<string> {
    const dataBuffer = typeof data === 'string' ? utf8ToBytes(data) : data;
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
    const dataBuffer = typeof data === 'string' ? utf8ToBytes(data) : data;
    return crypto.subtle.verify(algorithm, key, base64ToBytes(signature), dataBuffer);
}
