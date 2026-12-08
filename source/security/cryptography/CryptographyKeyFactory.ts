// Dependencies - Nexus
import { base64ToBytes, bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
import type {
    BufferSourceType,
    CryptographyKeyPairInterface,
} from '@nexus/source/security/cryptography/types/WebCryptographyTypes';

// Creates a new key pair for ECDH.
export function newKeyPair(): Promise<CryptographyKeyPairInterface> {
    return crypto.subtle.generateKey(
        {
            name: 'ECDH',
            namedCurve: 'P-256',
        },
        true,
        ['deriveKey'],
    );
}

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

// Derives a shared key from a public and private key.
export function deriveKey(publicKey: CryptoKey, privateKey: CryptoKey): Promise<CryptoKey> {
    return crypto.subtle.deriveKey(
        {
            name: 'ECDH',
            public: publicKey, // The public key of the other party.
        },
        privateKey, // The private key of one of the parties.
        {
            name: 'AES-GCM', // The algorithm to use for the derived key.
            length: 128, // Key length in bits.
        },
        true, // Whether the key is extractable (i.e., can be exported out of the browser).
        ['encrypt', 'decrypt'], // The key will be used for encryption and decryption.
    );
}

// Exports a key as a base64 encoded string.
export async function exportKey(key: CryptoKey): Promise<string> {
    // Keyed by `CryptoKey['type']` rather than by `string`, so the three key
    // kinds are exhaustive and the lookup below cannot miss.
    const formatMap: Record<CryptoKey['type'], 'spki' | 'pkcs8' | 'raw'> = {
        public: 'spki',
        private: 'pkcs8',
        secret: 'raw',
    };
    const buffer = await crypto.subtle.exportKey(formatMap[key.type], key);
    return bytesToBase64(buffer);
}

// Imports an elliptic curve private key from a base64 encoded string.
export function importEcPrivateKey(privateKey: string): Promise<CryptoKey> {
    const buffer = base64ToBytes(privateKey);
    return crypto.subtle.importKey(
        'pkcs8',
        buffer,
        {
            name: 'ECDH',
            namedCurve: 'P-256',
        },
        true,
        ['deriveKey'],
    );
}

// Imports an elliptic curve public key from a base64 encoded string.
export function importEcPublicKey(privateKey: string): Promise<CryptoKey> {
    const buffer = base64ToBytes(privateKey);
    return crypto.subtle.importKey(
        'spki',
        buffer,
        {
            name: 'ECDH',
            namedCurve: 'P-256',
        },
        true,
        [],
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
