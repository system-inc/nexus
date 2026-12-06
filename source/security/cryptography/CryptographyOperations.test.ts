// Dependencies - Nexus
import { base64ToBytes, bytesToBase64, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { importHmacKey } from '@nexus/source/security/cryptography/CryptographyKeyFactory';
import { hash, hashObject, sign, verify } from '@nexus/source/security/cryptography/CryptographyOperations';
import { Test } from '@nexus/source/testing/Test';

Test.group('CryptoOperations', function() {
    Test.group('sign', function() {
        Test.case('signs string data with HMAC key', async function() {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = bytesToBase64(keyMaterial);
            const hmacKey = await importHmacKey(keyBase64);

            const data = 'test message';
            const signature = await sign(data, hmacKey, 'HMAC');

            Assert.equal(typeof signature, 'string');
            Assert.true(signature.length > 0);
            base64ToBytes(signature);
        });

        Test.case('signs buffer data with HMAC key', async function() {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = bytesToBase64(keyMaterial);
            const hmacKey = await importHmacKey(keyBase64);

            const data = new TextEncoder().encode('test message');
            const signature = await sign(data, hmacKey, 'HMAC');

            Assert.equal(typeof signature, 'string');
            Assert.true(signature.length > 0);
        });

        Test.case('produces different signatures for different data', async function() {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = bytesToBase64(keyMaterial);
            const hmacKey = await importHmacKey(keyBase64);

            const signature1 = await sign('message1', hmacKey, 'HMAC');
            const signature2 = await sign('message2', hmacKey, 'HMAC');

            Assert.notSame(signature1, signature2);
        });

        Test.case('produces consistent signatures for same data and key', async function() {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = bytesToBase64(keyMaterial);
            const hmacKey = await importHmacKey(keyBase64);

            const data = 'consistent message';
            const signature1 = await sign(data, hmacKey, 'HMAC');
            const signature2 = await sign(data, hmacKey, 'HMAC');

            Assert.equal(signature1, signature2);
        });
    });

    Test.group('verify', function() {
        Test.case('verifies a valid signature', async function() {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = bytesToBase64(keyMaterial);
            const hmacKey = await importHmacKey(keyBase64);

            const data = 'test message';
            const signature = await sign(data, hmacKey, 'HMAC');
            const isValid = await verify(data, signature, hmacKey, 'HMAC');

            Assert.equal(isValid, true);
        });

        Test.case('rejects an invalid signature', async function() {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = bytesToBase64(keyMaterial);
            const hmacKey = await importHmacKey(keyBase64);

            const data = 'test message';
            const wrongSignature = bytesToBase64(utf8ToBytes('invalid signature'));
            const isValid = await verify(data, wrongSignature, hmacKey, 'HMAC');

            Assert.equal(isValid, false);
        });

        Test.case('rejects signature for modified data', async function() {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = bytesToBase64(keyMaterial);
            const hmacKey = await importHmacKey(keyBase64);

            const originalData = 'original message';
            const modifiedData = 'modified message';
            const signature = await sign(originalData, hmacKey, 'HMAC');
            const isValid = await verify(modifiedData, signature, hmacKey, 'HMAC');

            Assert.equal(isValid, false);
        });

        Test.case('works with buffer data', async function() {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = bytesToBase64(keyMaterial);
            const hmacKey = await importHmacKey(keyBase64);

            const data = new TextEncoder().encode('test message');
            const signature = await sign(data, hmacKey, 'HMAC');
            const isValid = await verify(data, signature, hmacKey, 'HMAC');

            Assert.equal(isValid, true);
        });
    });

    Test.group('hash', function() {
        Test.case('hashes string data and returns base64', async function() {
            const data = 'test message';
            const hashResult = await hash(data, 'base64');

            Assert.equal(typeof hashResult, 'string');
            Assert.true(hashResult.length > 0);
            base64ToBytes(hashResult);
        });

        Test.case('hashes string data and returns hex', async function() {
            const data = 'test message';
            const hashResult = await hash(data, 'hex');

            Assert.equal(typeof hashResult, 'string');
            Assert.true(hashResult.length > 0);
            Assert.equal(/^[0-9a-f]+$/.test(hashResult), true);
        });

        Test.case('hashes buffer data', async function() {
            const data = new TextEncoder().encode('test message');
            const hashResult = await hash(data, 'base64');

            Assert.equal(typeof hashResult, 'string');
            Assert.true(hashResult.length > 0);
        });

        Test.case('produces consistent hashes for same data', async function() {
            const data = 'consistent message';
            const hash1 = await hash(data, 'base64');
            const hash2 = await hash(data, 'base64');

            Assert.equal(hash1, hash2);
        });

        Test.case('produces different hashes for different data', async function() {
            const hash1 = await hash('message1', 'base64');
            const hash2 = await hash('message2', 'base64');

            Assert.notSame(hash1, hash2);
        });

        Test.case('produces different formats for same data', async function() {
            const data = 'test message';
            const base64Hash = await hash(data, 'base64');
            const hexHash = await hash(data, 'hex');

            Assert.notSame(base64Hash, hexHash);
            Assert.equal(typeof base64Hash, 'string');
            Assert.equal(typeof hexHash, 'string');
        });
    });

    Test.group('hashObject', function() {
        Test.case('hashes an object and returns base64', async function() {
            const object = { name: 'test', value: 42 };
            const hashResult = await hashObject(object);

            Assert.equal(typeof hashResult, 'string');
            Assert.true(hashResult.length > 0);
            base64ToBytes(hashResult);
        });

        Test.case('hashes an object and returns hex', async function() {
            const object = { name: 'test', value: 42 };
            const hashResult = await hashObject(object, 'hex');

            Assert.equal(typeof hashResult, 'string');
            Assert.true(hashResult.length > 0);
            Assert.equal(/^[0-9a-f]+$/.test(hashResult), true);
        });

        Test.case('produces consistent hashes for same object', async function() {
            const object = { name: 'test', value: 42 };
            const hash1 = await hashObject(object);
            const hash2 = await hashObject(object);

            Assert.equal(hash1, hash2);
        });

        Test.case('produces same hash for objects with same content but different order', async function() {
            const obj1 = { name: 'test', value: 42 };
            const obj2 = { value: 42, name: 'test' };
            const hash1 = await hashObject(obj1);
            const hash2 = await hashObject(obj2);

            Assert.equal(hash1, hash2);
        });

        Test.case('produces different hashes for different objects', async function() {
            const obj1 = { name: 'test1', value: 42 };
            const obj2 = { name: 'test2', value: 42 };
            const hash1 = await hashObject(obj1);
            const hash2 = await hashObject(obj2);

            Assert.notSame(hash1, hash2);
        });

        Test.case('handles nested objects', async function() {
            const object = {
                name: 'test',
                nested: { inner: 'value', number: 123 },
            };
            const hashResult = await hashObject(object);

            Assert.equal(typeof hashResult, 'string');
            Assert.true(hashResult.length > 0);
        });

        Test.case('defaults to base64 format', async function() {
            const object = { name: 'test', value: 42 };
            const hashWithDefault = await hashObject(object);
            const hashWithExplicit = await hashObject(object, 'base64');

            Assert.equal(hashWithDefault, hashWithExplicit);
        });
    });
});
