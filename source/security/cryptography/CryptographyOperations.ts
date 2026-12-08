/*
 * Signing and verifying under a key, through Web Crypto. A hash with no key is encoding/hashing/Hash.ts's: digest for
 * text or bytes, digestJson for a value with its keys sorted.
 */

// Dependencies - Nexus
import { base64ToBytes, bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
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
