// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { exportKey } from '@nexus/source/security/cryptography/WebCryptoKeyEncoding';
import {
    deriveAesGcmKey,
    generateEcdhP256KeyPair,
    importEcdhP256PrivateKey,
    importEcdhP256PublicKey,
} from '@nexus/source/security/cryptography/key-agreement/EcdhP256';
import { Test } from '@nexus/source/testing/Test';

Test.group('generateEcdhP256KeyPair', function() {
    Test.case('creates a new ECDH key pair', async function() {
        const keyPair = await generateEcdhP256KeyPair();

        Assert.notEqual(keyPair, undefined);
        Assert.notEqual(keyPair.publicKey, undefined);
        Assert.notEqual(keyPair.privateKey, undefined);
        Assert.equal(keyPair.publicKey.algorithm.name, 'ECDH');
        Assert.equal(keyPair.privateKey.algorithm.name, 'ECDH');
        Assert.equal(keyPair.publicKey.type, 'public');
        Assert.equal(keyPair.privateKey.type, 'private');
    });

    Test.case('creates extractable keys', async function() {
        const keyPair = await generateEcdhP256KeyPair();

        Assert.equal(keyPair.publicKey.extractable, true);
        Assert.equal(keyPair.privateKey.extractable, true);
    });

    Test.case('creates keys with correct usages', async function() {
        const keyPair = await generateEcdhP256KeyPair();

        Assert.contains(keyPair.privateKey.usages, 'deriveKey');
    });
});

Test.group('deriveAesGcmKey', function() {
    Test.case('derives a shared AES key from ECDH key pair', async function() {
        const keyPair1 = await generateEcdhP256KeyPair();
        const keyPair2 = await generateEcdhP256KeyPair();

        const sharedKey1 = await deriveAesGcmKey(keyPair2.publicKey, keyPair1.privateKey);
        const sharedKey2 = await deriveAesGcmKey(keyPair1.publicKey, keyPair2.privateKey);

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

Test.group('importEcdhP256PrivateKey', function() {
    Test.case('imports an EC private key from base64', async function() {
        const keyPair = await generateEcdhP256KeyPair();
        const exported = await exportKey(keyPair.privateKey);
        const imported = await importEcdhP256PrivateKey(exported);

        Assert.notEqual(imported, undefined);
        Assert.equal(imported.algorithm.name, 'ECDH');
        Assert.equal(imported.type, 'private');
        Assert.contains(imported.usages, 'deriveKey');
    });

    Test.case('creates functionally equivalent keys', async function() {
        const originalKeyPair = await generateEcdhP256KeyPair();
        const testKeyPair = await generateEcdhP256KeyPair();

        const exported = await exportKey(originalKeyPair.privateKey);
        const imported = await importEcdhP256PrivateKey(exported);

        // Both keys should derive the same shared key
        const sharedKey1 = await deriveAesGcmKey(testKeyPair.publicKey, originalKeyPair.privateKey);
        const sharedKey2 = await deriveAesGcmKey(testKeyPair.publicKey, imported);

        const exported1 = await exportKey(sharedKey1);
        const exported2 = await exportKey(sharedKey2);
        Assert.equal(exported1, exported2);
    });
});

Test.group('importEcdhP256PublicKey', function() {
    Test.case('imports an EC public key from base64', async function() {
        const keyPair = await generateEcdhP256KeyPair();
        const exported = await exportKey(keyPair.publicKey);
        const imported = await importEcdhP256PublicKey(exported);

        Assert.notEqual(imported, undefined);
        Assert.equal(imported.algorithm.name, 'ECDH');
        Assert.equal(imported.type, 'public');
    });

    Test.case('creates functionally equivalent keys', async function() {
        const originalKeyPair = await generateEcdhP256KeyPair();
        const testKeyPair = await generateEcdhP256KeyPair();

        const exported = await exportKey(originalKeyPair.publicKey);
        const imported = await importEcdhP256PublicKey(exported);

        // Both keys should derive the same shared key
        const sharedKey1 = await deriveAesGcmKey(originalKeyPair.publicKey, testKeyPair.privateKey);
        const sharedKey2 = await deriveAesGcmKey(imported, testKeyPair.privateKey);

        const exported1 = await exportKey(sharedKey1);
        const exported2 = await exportKey(sharedKey2);
        Assert.equal(exported1, exported2);
    });
});
