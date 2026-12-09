// Dependencies - Nexus
import { bytesToBase64, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { importHmacKey } from '@nexus/source/security/cryptography/authentication/WebCryptoHmacKey';
import { randomBytes } from '@nexus/source/security/random/Random';
import { Test } from '@nexus/source/testing/Test';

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
