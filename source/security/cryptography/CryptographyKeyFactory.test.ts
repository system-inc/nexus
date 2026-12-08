// Dependencies - Nexus
import { base64ToBytes, bytesToBase64, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import {
    deriveKey,
    exportKey,
    importAesKey,
    importEcPrivateKey,
    importEcPublicKey,
    importHmacKey,
    newAesKey,
    newKeyPair,
} from '@nexus/source/security/cryptography/CryptographyKeyFactory';
import { randomBytes } from '@nexus/source/security/random/Random';
import { Test } from '@nexus/source/testing/Test';

Test.group('CryptoKeyFactory', function() {
    Test.group('newKeyPair', function() {
        Test.case('creates a new ECDH key pair', async function() {
            const keyPair = await newKeyPair();

            Assert.notEqual(keyPair, undefined);
            Assert.notEqual(keyPair.publicKey, undefined);
            Assert.notEqual(keyPair.privateKey, undefined);
            Assert.equal(keyPair.publicKey.algorithm.name, 'ECDH');
            Assert.equal(keyPair.privateKey.algorithm.name, 'ECDH');
            Assert.equal(keyPair.publicKey.type, 'public');
            Assert.equal(keyPair.privateKey.type, 'private');
        });

        Test.case('creates extractable keys', async function() {
            const keyPair = await newKeyPair();

            Assert.equal(keyPair.publicKey.extractable, true);
            Assert.equal(keyPair.privateKey.extractable, true);
        });

        Test.case('creates keys with correct usages', async function() {
            const keyPair = await newKeyPair();

            Assert.contains(keyPair.privateKey.usages, 'deriveKey');
        });
    });

    Test.group('newAesKey', function() {
        Test.case('creates a new AES-GCM key', async function() {
            const key = await newAesKey();

            Assert.notEqual(key, undefined);
            Assert.equal(key.algorithm.name, 'AES-GCM');
            Assert.equal(key.type, 'secret');
            Assert.equal(key.extractable, true);
        });

        Test.case('creates key with correct usages', async function() {
            const key = await newAesKey();

            Assert.contains(key.usages, 'encrypt');
            Assert.contains(key.usages, 'decrypt');
        });
    });

    Test.group('deriveKey', function() {
        Test.case('derives a shared AES key from ECDH key pair', async function() {
            const keyPair1 = await newKeyPair();
            const keyPair2 = await newKeyPair();

            const sharedKey1 = await deriveKey(keyPair2.publicKey, keyPair1.privateKey);
            const sharedKey2 = await deriveKey(keyPair1.publicKey, keyPair2.privateKey);

            Assert.notEqual(sharedKey1, undefined);
            Assert.notEqual(sharedKey2, undefined);
            Assert.equal(sharedKey1.algorithm.name, 'AES-GCM');
            Assert.equal(sharedKey2.algorithm.name, 'AES-GCM');
            Assert.equal(sharedKey1.type, 'secret');
            Assert.equal(sharedKey2.type, 'secret');

            // Both parties should derive the same key
            const exported1 = await exportKey(sharedKey1);
            const exported2 = await exportKey(sharedKey2);
            Assert.equal(exported1, exported2);
        });
    });

    Test.group('exportKey', function() {
        Test.case('exports public key in SPKI format', async function() {
            const keyPair = await newKeyPair();
            const exported = await exportKey(keyPair.publicKey);

            Assert.equal(typeof exported, 'string');
            Assert.true(exported.length > 0);
            // Base64 encoded string should be valid
            base64ToBytes(exported);
        });

        Test.case('exports private key in PKCS8 format', async function() {
            const keyPair = await newKeyPair();
            const exported = await exportKey(keyPair.privateKey);

            Assert.equal(typeof exported, 'string');
            Assert.true(exported.length > 0);
            base64ToBytes(exported);
        });

        Test.case('exports AES key in raw format', async function() {
            const key = await newAesKey();
            const exported = await exportKey(key);

            Assert.equal(typeof exported, 'string');
            Assert.true(exported.length > 0);
            base64ToBytes(exported);
        });
    });

    Test.group('importEcPrivateKey', function() {
        Test.case('imports an EC private key from base64', async function() {
            const keyPair = await newKeyPair();
            const exported = await exportKey(keyPair.privateKey);
            const imported = await importEcPrivateKey(exported);

            Assert.notEqual(imported, undefined);
            Assert.equal(imported.algorithm.name, 'ECDH');
            Assert.equal(imported.type, 'private');
            Assert.contains(imported.usages, 'deriveKey');
        });

        Test.case('creates functionally equivalent keys', async function() {
            const originalKeyPair = await newKeyPair();
            const testKeyPair = await newKeyPair();

            const exported = await exportKey(originalKeyPair.privateKey);
            const imported = await importEcPrivateKey(exported);

            // Both keys should derive the same shared key
            const sharedKey1 = await deriveKey(testKeyPair.publicKey, originalKeyPair.privateKey);
            const sharedKey2 = await deriveKey(testKeyPair.publicKey, imported);

            const exported1 = await exportKey(sharedKey1);
            const exported2 = await exportKey(sharedKey2);
            Assert.equal(exported1, exported2);
        });
    });

    Test.group('importEcPublicKey', function() {
        Test.case('imports an EC public key from base64', async function() {
            const keyPair = await newKeyPair();
            const exported = await exportKey(keyPair.publicKey);
            const imported = await importEcPublicKey(exported);

            Assert.notEqual(imported, undefined);
            Assert.equal(imported.algorithm.name, 'ECDH');
            Assert.equal(imported.type, 'public');
        });

        Test.case('creates functionally equivalent keys', async function() {
            const originalKeyPair = await newKeyPair();
            const testKeyPair = await newKeyPair();

            const exported = await exportKey(originalKeyPair.publicKey);
            const imported = await importEcPublicKey(exported);

            // Both keys should derive the same shared key
            const sharedKey1 = await deriveKey(originalKeyPair.publicKey, testKeyPair.privateKey);
            const sharedKey2 = await deriveKey(imported, testKeyPair.privateKey);

            const exported1 = await exportKey(sharedKey1);
            const exported2 = await exportKey(sharedKey2);
            Assert.equal(exported1, exported2);
        });
    });

    Test.group('importAesKey', function() {
        Test.case('imports an AES key from base64', async function() {
            const originalKey = await newAesKey();
            const exported = await exportKey(originalKey);
            const imported = await importAesKey(exported);

            Assert.notEqual(imported, undefined);
            Assert.equal(imported.algorithm.name, 'AES-GCM');
            Assert.equal(imported.type, 'secret');
            Assert.contains(imported.usages, 'encrypt');
            Assert.contains(imported.usages, 'decrypt');
        });

        Test.case('creates functionally equivalent keys', async function() {
            const originalKey = await newAesKey();
            const exported = await exportKey(originalKey);
            const imported = await importAesKey(exported);

            const exportedOriginal = await exportKey(originalKey);
            const exportedImported = await exportKey(imported);
            Assert.equal(exportedOriginal, exportedImported);
        });
    });

    Test.group('importHmacKey', function() {
        Test.case('imports an HMAC key from base64', async function() {
            // Create a sample key material for HMAC
            const keyMaterial = randomBytes(32);
            const keyBase64 = bytesToBase64(keyMaterial);

            const imported = await importHmacKey(keyBase64);

            Assert.notEqual(imported, undefined);
            Assert.equal(imported.algorithm.name, 'HMAC');
            Assert.equal(imported.type, 'secret');
            Assert.contains(imported.usages, 'sign');
            Assert.contains(imported.usages, 'verify');
        });

        Test.case('creates keys that can sign and verify', async function() {
            const keyMaterial = randomBytes(32);
            const keyBase64 = bytesToBase64(keyMaterial);
            const key = await importHmacKey(keyBase64);

            const testData = utf8ToBytes('test message');

            // Should be able to sign
            const signature = await crypto.subtle.sign('HMAC', key, testData);
            Assert.notEqual(signature, undefined);

            // Should be able to verify
            const isValid = await crypto.subtle.verify('HMAC', key, signature, testData);
            Assert.equal(isValid, true);
        });
    });
});
