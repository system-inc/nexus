// Dependencies - Nexus
import { base64ToBytes, bytesToBase64 } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { newAesKey } from '@nexus/source/security/cryptography/CryptographyKeyFactory';
import { decryptString } from '@nexus/source/security/cryptography/DecryptionOperations';
import { encrypt, encryptString, encryptToString } from '@nexus/source/security/cryptography/EncryptionOperations';
import { EncryptedDataKind } from '@nexus/source/security/cryptography/types/EncryptionTypes';
import { Test } from '@nexus/source/testing/Test';

Test.group('EncryptionOperations', function() {
    Test.group('encrypt', function() {
        Test.case('encrypts buffer data', async function() {
            const testKey = await newAesKey();

            const data = new TextEncoder().encode('test message');
            const encrypted = await encrypt(data, testKey);

            Assert.instanceOf(encrypted, ArrayBuffer);
            Assert.true(encrypted.byteLength > data.byteLength);
            // Should include IV (12 bytes) + data + auth tag
            Assert.atLeast(encrypted.byteLength, data.byteLength + 12 + 16);
        });

        Test.case('encrypts with authenticated data object', async function() {
            const testKey = await newAesKey();

            const data = new TextEncoder().encode('test message');
            const authData = { user: 'test', role: 'admin' };
            const encrypted = await encrypt(data, testKey, authData);

            Assert.instanceOf(encrypted, ArrayBuffer);
            Assert.true(encrypted.byteLength > data.byteLength);
        });

        Test.case('encrypts with authenticated data string', async function() {
            const testKey = await newAesKey();

            const data = new TextEncoder().encode('test message');
            const authData = 'additional data';
            const encrypted = await encrypt(data, testKey, authData);

            Assert.instanceOf(encrypted, ArrayBuffer);
            Assert.true(encrypted.byteLength > data.byteLength);
        });

        Test.case('produces different ciphertexts for same data', async function() {
            const testKey = await newAesKey();

            const data = new TextEncoder().encode('test message');
            const encrypted1 = await encrypt(data, testKey);
            const encrypted2 = await encrypt(data, testKey);

            Assert.notSame(bytesToBase64(encrypted1), bytesToBase64(encrypted2));
        });
    });

    Test.group('encryptString', function() {
        Test.case('encrypts string data', async function() {
            const testKey = await newAesKey();

            const data = 'test message';
            const encrypted = await encryptString(data, testKey);

            Assert.instanceOf(encrypted, ArrayBuffer);
            Assert.true(encrypted.byteLength > data.length);
        });
    });

    Test.group('encryptToString', function() {
        Test.case('encrypts string and returns base64 with type prefix', async function() {
            const testKey = await newAesKey();

            const data = 'test message';
            const encrypted = await encryptToString(data, testKey);

            Assert.equal(typeof encrypted, 'string');
            Assert.equal(encrypted.startsWith(`${EncryptedDataKind.String}:`), true);

            const parts = encrypted.split(':');
            Assert.count(parts, 2);
            Assert.equal(parts[0], EncryptedDataKind.String.toString());
            base64ToBytes(parts[1] ?? '');
        });

        Test.case('encrypts buffer and returns base64 with type prefix', async function() {
            const testKey = await newAesKey();

            const data = new TextEncoder().encode('test message');
            const encrypted = await encryptToString(data, testKey);

            Assert.equal(typeof encrypted, 'string');
            Assert.equal(encrypted.startsWith(`${EncryptedDataKind.Buffer}:`), true);

            const parts = encrypted.split(':');
            Assert.count(parts, 2);
            Assert.equal(parts[0], EncryptedDataKind.Buffer.toString());
            base64ToBytes(parts[1] ?? '');
        });

        Test.case('encrypts with authenticated data', async function() {
            const testKey = await newAesKey();

            const data = 'test message';
            const authData = { context: 'test' };
            const encrypted = await encryptToString(data, testKey, authData);

            Assert.equal(typeof encrypted, 'string');
            Assert.equal(encrypted.startsWith(`${EncryptedDataKind.String}:`), true);
        });
    });

    Test.group('roundtrip encryption/decryption', function() {
        Test.case('decrypts string data correctly', async function() {
            const testKey = await newAesKey();

            const originalData = 'test message with special chars: éñ中文';
            const encrypted = await encryptToString(originalData, testKey);
            const decrypted = await decryptString(encrypted, testKey);

            Assert.equal(decrypted, originalData);
        });

        Test.case('decrypts buffer data correctly', async function() {
            const testKey = await newAesKey();

            const originalData = new TextEncoder().encode('test buffer data');
            const encrypted = await encryptToString(originalData, testKey);
            const decrypted = (await decryptString(encrypted, testKey)) as ArrayBuffer;
            const decryptedString = new TextDecoder().decode(decrypted);

            Assert.equal(decryptedString, 'test buffer data');
        });

        Test.case('decrypts with authenticated data object', async function() {
            const testKey = await newAesKey();

            const originalData = 'test message';
            const authData = { user: 'test', action: 'read' };
            const encrypted = await encryptToString(originalData, testKey, authData);
            const decrypted = await decryptString(encrypted, testKey, authData);

            Assert.equal(decrypted, originalData);
        });

        Test.case('decrypts with authenticated data string', async function() {
            const testKey = await newAesKey();

            const originalData = 'test message';
            const authData = 'context info';
            const encrypted = await encryptToString(originalData, testKey, authData);
            const decrypted = await decryptString(encrypted, testKey, authData);

            Assert.equal(decrypted, originalData);
        });

        Test.case('refuses a value shorter than its initialization vector as invalid data', async function() {
            const testKey = await newAesKey();
            // Four bytes, as a cookie cut short or tampered with carries, where twelve of initialization vector belong
            const shortValue = `${EncryptedDataKind.String}:${bytesToBase64(new Uint8Array([1, 2, 3, 4]))}`;

            await Assert.rejects(decryptString(shortValue, testKey), {
                name: 'Error',
                message: 'Invalid data: shorter than its initialization vector',
            });
        });

        Test.case('fails decryption with wrong authenticated data', async function() {
            const testKey = await newAesKey();

            const originalData = 'test message';
            const authData = { user: 'test' };
            const wrongAuthData = { user: 'wrong' };
            const encrypted = await encryptToString(originalData, testKey, authData);

            await Assert.rejects(decryptString(encrypted, testKey, wrongAuthData));
        });

        Test.case('fails decryption with wrong key', async function() {
            const testKey = await newAesKey();

            const originalData = 'test message';
            const wrongKey = await newAesKey();
            const encrypted = await encryptToString(originalData, testKey);

            await Assert.rejects(decryptString(encrypted, wrongKey));
        });

        Test.case('handles empty string', async function() {
            const testKey = await newAesKey();

            const originalData = '';
            const encrypted = await encryptToString(originalData, testKey);
            const decrypted = await decryptString(encrypted, testKey);

            Assert.equal(decrypted, originalData);
        });

        Test.case('handles large data', async function() {
            const testKey = await newAesKey();

            const originalData = 'x'.repeat(10000);
            const encrypted = await encryptToString(originalData, testKey);
            const decrypted = await decryptString(encrypted, testKey);

            Assert.equal(decrypted, originalData);
        });
    });
});
