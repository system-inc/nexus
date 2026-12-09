// Dependencies - Nexus
import { base64ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { BufferSourceType } from '@nexus/source/security/cryptography/types/WebCryptographyTypes';

/**
 * Imports an HMAC-SHA-256 key. Accepts either a base64-encoded string
 * (legacy convention) or raw bytes (preferred when the caller already
 * has a buffer in hand — e.g. chained HMAC protocols where each step's
 * output feeds the next).
 *
 * @param privateKey base64 string or raw key bytes
 */
export function importHmacKey(privateKey: string | BufferSourceType): Promise<CryptoKey> {
    const buffer = typeof privateKey === 'string' ? base64ToBytes(privateKey) : privateKey;
    return crypto.subtle.importKey(
        'raw',
        buffer,
        {
            name: 'HMAC',
            hash: { name: 'SHA-256' },
        },
        true,
        ['sign', 'verify'],
    );
}
