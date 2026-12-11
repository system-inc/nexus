// Dependencies - Nexus
import { base64ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { CryptographyKeyPairInterface } from '@nexus/source/security/cryptography/WebCryptographyTypes';

// Creates a new key pair for Elliptic Curve Diffie-Hellman (ECDH).
export function generateEcdhP256KeyPair(): Promise<CryptographyKeyPairInterface> {
    return crypto.subtle.generateKey(
        {
            name: 'ECDH',
            namedCurve: 'P-256',
        },
        true,
        ['deriveKey'],
    );
}

// Derives a shared key from a public and private key.
export function deriveAesGcmKey(publicKey: CryptoKey, privateKey: CryptoKey): Promise<CryptoKey> {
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

// Imports an elliptic curve private key from a base64 encoded string.
export function importEcdhP256PrivateKey(privateKey: string): Promise<CryptoKey> {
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
export function importEcdhP256PublicKey(publicKey: string): Promise<CryptoKey> {
    const buffer = base64ToBytes(publicKey);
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
