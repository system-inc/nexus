// Dependencies - Nexus
import { bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
import { newAesKey } from '@nexus/source/security/cryptography/CryptographyKeyFactory';
import { decryptArray, decryptData, decryptDictionary } from '@nexus/source/security/cryptography/Decryption';
import { encryptArray, encryptData, encryptDictionary } from '@nexus/source/security/cryptography/Encryption';
import type { ExportedEncryptionKeyInterface } from '@nexus/source/security/cryptography/EncryptionKey';
import { EncryptionKey } from '@nexus/source/security/cryptography/EncryptionKey';
import { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';
import { Secret } from '@nexus/source/security/secrets/Secret';

describe('Encryption', function() {
    let testKey: CryptoKey;
    let encryptionKey: EncryptionKey;
    let keyProvider: EncryptionKeyProvider;

    beforeEach(async function() {
        testKey = await newAesKey();

        // Create an EncryptionKey for testing
        const keyMaterial = crypto.getRandomValues(new Uint8Array(16));
        const exportedKey: ExportedEncryptionKeyInterface = {
            id: 'test-key-1',
            key: new Secret(bytesToBase64(keyMaterial)),
            settings: {
                encrypt: {
                    name: 'AES-GCM',
                    length: 128,
                },
                sign: {
                    name: 'HMAC',
                    hash: { name: 'SHA-256' },
                },
            },
        };
        encryptionKey = new EncryptionKey(exportedKey);

        // Create a KeyProvider for testing
        keyProvider = new EncryptionKeyProvider([exportedKey]);
    });

    describe('encryptData', function() {
        it('should encrypt string data with CryptoKey', async function() {
            const data = 'test message';
            const encrypted = await encryptData(data, testKey);

            expect(typeof encrypted).toBe('string');
            expect(encrypted.length).toBeGreaterThan(0);
            expect(encrypted.includes(':')).toBe(true);
        });

        it('should encrypt buffer data with CryptoKey', async function() {
            const data = new TextEncoder().encode('test message').buffer;
            const encrypted = await encryptData(data, testKey);

            expect(typeof encrypted).toBe('string');
            expect(encrypted.length).toBeGreaterThan(0);
        });

        it('should encrypt a typed-array view (BufferSource), not just ArrayBuffer', async function() {
            // A Uint8Array is a valid BufferSource per the signature; the
            // guard used to reject anything that wasn't an ArrayBuffer.
            const data = new TextEncoder().encode('test message');
            const encrypted = await encryptData(data, testKey);

            expect(typeof encrypted).toBe('string');
            expect(encrypted.length).toBeGreaterThan(0);
        });

        it('should encrypt with EncryptionKey and include key ID', async function() {
            const data = 'test message';
            const encrypted = await encryptData(data, encryptionKey);

            expect(typeof encrypted).toBe('string');
            expect(encrypted.startsWith('test-key-1:')).toBe(true);
        });

        it('should encrypt with EncryptionKeyProvider and include key ID', async function() {
            const data = 'test message';
            const encrypted = await encryptData(data, keyProvider);

            expect(typeof encrypted).toBe('string');
            expect(encrypted.startsWith('test-key-1:')).toBe(true);
        });

        it('should encrypt with authenticated data', async function() {
            const data = 'test message';
            const authData = { context: 'test' };
            const encrypted = await encryptData(data, testKey, authData);

            expect(typeof encrypted).toBe('string');
            expect(encrypted.length).toBeGreaterThan(0);
        });

        it('should throw error for unsupported data type', async function() {
            // Deliberately wrong type to exercise the runtime guard
            const data = 123 as unknown as string;
            await expect(encryptData(data, testKey)).rejects.toThrow('Unsupported type: number');
        });
    });

    describe('encryptArray', function() {
        it('should encrypt array of strings', async function() {
            const data = ['message1', 'message2', 'message3'];
            const encrypted = await encryptArray(data, testKey);

            expect(Array.isArray(encrypted)).toBe(true);
            expect(encrypted).toHaveLength(3);
            encrypted.forEach(function(item) {
                expect(typeof item).toBe('string');
                expect(item.length).toBeGreaterThan(0);
            });
        });

        it('should encrypt array of buffers', async function() {
            const data = [new TextEncoder().encode('message1').buffer, new TextEncoder().encode('message2').buffer];
            const encrypted = await encryptArray(data, testKey);

            expect(Array.isArray(encrypted)).toBe(true);
            expect(encrypted).toHaveLength(2);
            encrypted.forEach(function(item) {
                expect(typeof item).toBe('string');
                expect(item.length).toBeGreaterThan(0);
            });
        });

        it('should encrypt with EncryptionKey', async function() {
            const data = ['message1', 'message2'];
            const encrypted = await encryptArray(data, encryptionKey);

            expect(Array.isArray(encrypted)).toBe(true);
            expect(encrypted).toHaveLength(2);
            encrypted.forEach(function(item) {
                expect(item.startsWith('test-key-1:')).toBe(true);
            });
        });

        it('should handle empty array', async function() {
            const data: string[] = [];
            const encrypted = await encryptArray(data, testKey);

            expect(Array.isArray(encrypted)).toBe(true);
            expect(encrypted).toHaveLength(0);
        });
    });

    describe('encryptDictionary', function() {
        it('should encrypt dictionary with string values', async function() {
            const data = {
                name: 'John Doe',
                email: 'john@example.com',
                role: 'admin',
            };
            const encrypted = await encryptDictionary(data, testKey);

            expect(typeof encrypted).toBe('object');
            expect(Object.keys(encrypted)).toEqual(['name', 'email', 'role']);
            Object.values(encrypted).forEach(function(value) {
                expect(typeof value).toBe('string');
                expect(value.length).toBeGreaterThan(0);
            });
        });

        it('should encrypt dictionary with buffer values', async function() {
            const data = {
                data1: new TextEncoder().encode('buffer1').buffer,
                data2: new TextEncoder().encode('buffer2').buffer,
            };
            const encrypted = await encryptDictionary(data, testKey);

            expect(typeof encrypted).toBe('object');
            expect(Object.keys(encrypted)).toEqual(['data1', 'data2']);
            Object.values(encrypted).forEach(function(value) {
                expect(typeof value).toBe('string');
                expect(value.length).toBeGreaterThan(0);
            });
        });

        it('should encrypt dictionary with array values', async function() {
            const data = {
                messages: ['msg1', 'msg2'],
                numbers: ['1', '2', '3'],
            };
            const encrypted = await encryptDictionary(data, testKey);

            expect(typeof encrypted).toBe('object');
            expect(Object.keys(encrypted)).toEqual(['messages', 'numbers']);
            expect(Array.isArray(encrypted.messages)).toBe(true);
            expect(Array.isArray(encrypted.numbers)).toBe(true);
            expect(encrypted.messages).toHaveLength(2);
            expect(encrypted.numbers).toHaveLength(3);
        });

        it('should encrypt with EncryptionKey', async function() {
            const data = { message: 'test' };
            const encrypted = await encryptDictionary(data, encryptionKey);

            expect(encrypted.message.startsWith('test-key-1:')).toBe(true);
        });

        it('should handle empty dictionary', async function() {
            const data = {};
            const encrypted = await encryptDictionary(data, testKey);

            expect(typeof encrypted).toBe('object');
            expect(Object.keys(encrypted)).toEqual([]);
        });
    });

    describe('roundtrip encryption/decryption', function() {
        it('should decrypt data encrypted with CryptoKey', async function() {
            const originalData = 'test message';
            const encrypted = await encryptData(originalData, testKey);
            const decrypted = await decryptData(encrypted, testKey);

            expect(decrypted).toBe(originalData);
        });

        it('should decrypt array encrypted with CryptoKey', async function() {
            const originalData = ['msg1', 'msg2', 'msg3'];
            const encrypted = await encryptArray(originalData, testKey);
            const decrypted = await decryptArray(encrypted, testKey);

            expect(decrypted).toEqual(originalData);
        });

        it('should decrypt dictionary encrypted with CryptoKey', async function() {
            const originalData = {
                name: 'John',
                email: 'john@test.com',
                messages: ['hello', 'world'],
            };
            const encrypted = await encryptDictionary(originalData, testKey);
            const decrypted = await decryptDictionary(encrypted, testKey);

            expect(decrypted.name).toBe(originalData.name);
            expect(decrypted.email).toBe(originalData.email);
            expect(decrypted.messages).toEqual(originalData.messages);
        });

        it('should decrypt data encrypted with EncryptionKeyProvider', async function() {
            const originalData = 'test message';
            const encrypted = await encryptData(originalData, keyProvider);
            const decrypted = await decryptData(encrypted, keyProvider);

            expect(decrypted).toBe(originalData);
        });

        it('should decrypt with authenticated data', async function() {
            const originalData = 'test message';
            const authData = { user: 'test', action: 'encrypt' };
            const encrypted = await encryptData(originalData, testKey, authData);
            const decrypted = await decryptData(encrypted, testKey, authData);

            expect(decrypted).toBe(originalData);
        });

        it('should fail decryption with wrong authenticated data', async function() {
            const originalData = 'test message';
            const authData = { user: 'test' };
            const wrongAuthData = { user: 'wrong' };
            const encrypted = await encryptData(originalData, testKey, authData);

            await expect(decryptData(encrypted, testKey, wrongAuthData)).rejects.toThrow();
        });
    });
});
