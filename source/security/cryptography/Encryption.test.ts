// Dependencies - Nexus
import { bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { newAesKey } from '@nexus/source/security/cryptography/CryptographyKeyFactory';
import { decryptArray, decryptData, decryptDictionary } from '@nexus/source/security/cryptography/Decryption';
import { encryptArray, encryptData, encryptDictionary } from '@nexus/source/security/cryptography/Encryption';
import type { ExportedEncryptionKeyInterface } from '@nexus/source/security/cryptography/EncryptionKey';
import { EncryptionKey } from '@nexus/source/security/cryptography/EncryptionKey';
import { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';
import { Secret } from '@nexus/source/security/secrets/Secret';
import { Test } from '@nexus/source/testing/Test';

// An exported key of fresh random material, for an EncryptionKey and an EncryptionKeyProvider to share.
function testExportedKey(): ExportedEncryptionKeyInterface {
    const keyMaterial = crypto.getRandomValues(new Uint8Array(16));
    return {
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
}

Test.group('Encryption', function() {
    Test.group('encryptData', function() {
        Test.case('encrypts string data with CryptoKey', async function() {
            const testKey = await newAesKey();

            const data = 'test message';
            const encrypted = await encryptData(data, testKey);

            Assert.equal(typeof encrypted, 'string');
            Assert.true(encrypted.length > 0);
            Assert.equal(encrypted.includes(':'), true);
        });

        Test.case('encrypts buffer data with CryptoKey', async function() {
            const testKey = await newAesKey();

            const data = new TextEncoder().encode('test message').buffer;
            const encrypted = await encryptData(data, testKey);

            Assert.equal(typeof encrypted, 'string');
            Assert.true(encrypted.length > 0);
        });

        Test.case('encrypts a typed-array view (BufferSource), not just ArrayBuffer', async function() {
            const testKey = await newAesKey();

            // A Uint8Array is a valid BufferSource per the signature; the
            // guard used to reject anything that wasn't an ArrayBuffer.
            const data = new TextEncoder().encode('test message');
            const encrypted = await encryptData(data, testKey);

            Assert.equal(typeof encrypted, 'string');
            Assert.true(encrypted.length > 0);
        });

        Test.case('encrypts with EncryptionKey and includes key ID', async function() {
            const exportedKey = testExportedKey();
            const encryptionKey = new EncryptionKey(exportedKey);

            const data = 'test message';
            const encrypted = await encryptData(data, encryptionKey);

            Assert.equal(typeof encrypted, 'string');
            Assert.equal(encrypted.startsWith('test-key-1:'), true);
        });

        Test.case('encrypts with EncryptionKeyProvider and includes key ID', async function() {
            const exportedKey = testExportedKey();
            const keyProvider = new EncryptionKeyProvider([exportedKey]);

            const data = 'test message';
            const encrypted = await encryptData(data, keyProvider);

            Assert.equal(typeof encrypted, 'string');
            Assert.equal(encrypted.startsWith('test-key-1:'), true);
        });

        Test.case('encrypts with authenticated data', async function() {
            const testKey = await newAesKey();

            const data = 'test message';
            const authData = { context: 'test' };
            const encrypted = await encryptData(data, testKey, authData);

            Assert.equal(typeof encrypted, 'string');
            Assert.true(encrypted.length > 0);
        });

        Test.case('throws error for unsupported data type', async function() {
            const testKey = await newAesKey();

            // Deliberately wrong type to exercise the runtime guard
            const data = 123 as unknown as string;
            await Assert.rejects(encryptData(data, testKey), { message: /Unsupported type: number/u });
        });
    });

    Test.group('encryptArray', function() {
        Test.case('encrypts array of strings', async function() {
            const testKey = await newAesKey();

            const data = ['message1', 'message2', 'message3'];
            const encrypted = await encryptArray(data, testKey);

            Assert.equal(Array.isArray(encrypted), true);
            Assert.count(encrypted, 3);
            encrypted.forEach(function(item) {
                Assert.equal(typeof item, 'string');
                Assert.true(item.length > 0);
            });
        });

        Test.case('encrypts array of buffers', async function() {
            const testKey = await newAesKey();

            const data = [new TextEncoder().encode('message1').buffer, new TextEncoder().encode('message2').buffer];
            const encrypted = await encryptArray(data, testKey);

            Assert.equal(Array.isArray(encrypted), true);
            Assert.count(encrypted, 2);
            encrypted.forEach(function(item) {
                Assert.equal(typeof item, 'string');
                Assert.true(item.length > 0);
            });
        });

        Test.case('encrypts with EncryptionKey', async function() {
            const exportedKey = testExportedKey();
            const encryptionKey = new EncryptionKey(exportedKey);

            const data = ['message1', 'message2'];
            const encrypted = await encryptArray(data, encryptionKey);

            Assert.equal(Array.isArray(encrypted), true);
            Assert.count(encrypted, 2);
            encrypted.forEach(function(item) {
                Assert.equal(item.startsWith('test-key-1:'), true);
            });
        });

        Test.case('handles empty array', async function() {
            const testKey = await newAesKey();

            const data: string[] = [];
            const encrypted = await encryptArray(data, testKey);

            Assert.equal(Array.isArray(encrypted), true);
            Assert.count(encrypted, 0);
        });
    });

    Test.group('encryptDictionary', function() {
        Test.case('encrypts dictionary with string values', async function() {
            const testKey = await newAesKey();

            const data = {
                name: 'John Doe',
                email: 'john@example.com',
                role: 'admin',
            };
            const encrypted = await encryptDictionary(data, testKey);

            Assert.equal(typeof encrypted, 'object');
            Assert.equal(Object.keys(encrypted), ['name', 'email', 'role']);
            Object.values(encrypted).forEach(function(value) {
                Assert.equal(typeof value, 'string');
                Assert.true(value.length > 0);
            });
        });

        Test.case('encrypts dictionary with buffer values', async function() {
            const testKey = await newAesKey();

            const data = {
                data1: new TextEncoder().encode('buffer1').buffer,
                data2: new TextEncoder().encode('buffer2').buffer,
            };
            const encrypted = await encryptDictionary(data, testKey);

            Assert.equal(typeof encrypted, 'object');
            Assert.equal(Object.keys(encrypted), ['data1', 'data2']);
            Object.values(encrypted).forEach(function(value) {
                Assert.equal(typeof value, 'string');
                Assert.true(value.length > 0);
            });
        });

        Test.case('encrypts dictionary with array values', async function() {
            const testKey = await newAesKey();

            const data = {
                messages: ['msg1', 'msg2'],
                numbers: ['1', '2', '3'],
            };
            const encrypted = await encryptDictionary(data, testKey);

            Assert.equal(typeof encrypted, 'object');
            Assert.equal(Object.keys(encrypted), ['messages', 'numbers']);
            Assert.equal(Array.isArray(encrypted.messages), true);
            Assert.equal(Array.isArray(encrypted.numbers), true);
            Assert.count(encrypted.messages, 2);
            Assert.count(encrypted.numbers, 3);
        });

        Test.case('encrypts with EncryptionKey', async function() {
            const exportedKey = testExportedKey();
            const encryptionKey = new EncryptionKey(exportedKey);

            const data = { message: 'test' };
            const encrypted = await encryptDictionary(data, encryptionKey);

            Assert.equal(encrypted.message.startsWith('test-key-1:'), true);
        });

        Test.case('handles empty dictionary', async function() {
            const testKey = await newAesKey();

            const data = {};
            const encrypted = await encryptDictionary(data, testKey);

            Assert.equal(typeof encrypted, 'object');
            Assert.equal(Object.keys(encrypted), []);
        });
    });

    Test.group('roundtrip encryption/decryption', function() {
        Test.case('decrypts data encrypted with CryptoKey', async function() {
            const testKey = await newAesKey();

            const originalData = 'test message';
            const encrypted = await encryptData(originalData, testKey);
            const decrypted = await decryptData(encrypted, testKey);

            Assert.equal(decrypted, originalData);
        });

        Test.case('decrypts array encrypted with CryptoKey', async function() {
            const testKey = await newAesKey();

            const originalData = ['msg1', 'msg2', 'msg3'];
            const encrypted = await encryptArray(originalData, testKey);
            const decrypted = await decryptArray(encrypted, testKey);

            Assert.equal(decrypted, originalData);
        });

        Test.case('decrypts dictionary encrypted with CryptoKey', async function() {
            const testKey = await newAesKey();

            const originalData = {
                name: 'John',
                email: 'john@test.com',
                messages: ['hello', 'world'],
            };
            const encrypted = await encryptDictionary(originalData, testKey);
            const decrypted = await decryptDictionary(encrypted, testKey);

            Assert.equal(decrypted.name, originalData.name);
            Assert.equal(decrypted.email, originalData.email);
            // Compared as unknown because PlainTextObjectType types every decrypted value as one string or buffer, an
            // array included; deep equality still holds it to the array.
            Assert.equal<unknown>(decrypted.messages, originalData.messages);
        });

        Test.case('decrypts data encrypted with EncryptionKeyProvider', async function() {
            const exportedKey = testExportedKey();
            const keyProvider = new EncryptionKeyProvider([exportedKey]);

            const originalData = 'test message';
            const encrypted = await encryptData(originalData, keyProvider);
            const decrypted = await decryptData(encrypted, keyProvider);

            Assert.equal(decrypted, originalData);
        });

        Test.case('decrypts with authenticated data', async function() {
            const testKey = await newAesKey();

            const originalData = 'test message';
            const authData = { user: 'test', action: 'encrypt' };
            const encrypted = await encryptData(originalData, testKey, authData);
            const decrypted = await decryptData(encrypted, testKey, authData);

            Assert.equal(decrypted, originalData);
        });

        Test.case('fails decryption with wrong authenticated data', async function() {
            const testKey = await newAesKey();

            const originalData = 'test message';
            const authData = { user: 'test' };
            const wrongAuthData = { user: 'wrong' };
            const encrypted = await encryptData(originalData, testKey, authData);

            await Assert.rejects(decryptData(encrypted, testKey, wrongAuthData));
        });
    });
});
