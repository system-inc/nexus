// Dependencies - Nexus
import { bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';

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
