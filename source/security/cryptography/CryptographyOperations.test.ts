import { importHmacKey } from '@nexus/source/security/cryptography/CryptographyKeyFactory';
import { hash, hashObject, sign, verify } from '@nexus/source/security/cryptography/CryptographyOperations';

describe('CryptoOperations', function () {
    describe('sign', function () {
        it('should sign string data with HMAC key', async function () {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = Buffer.from(keyMaterial).toString('base64');
            const hmacKey = await importHmacKey(keyBase64);

            const data = 'test message';
            const signature = await sign(data, hmacKey, 'HMAC');

            expect(typeof signature).toBe('string');
            expect(signature.length).toBeGreaterThan(0);
            expect(() => Buffer.from(signature, 'base64')).not.toThrow();
        });

        it('should sign buffer data with HMAC key', async function () {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = Buffer.from(keyMaterial).toString('base64');
            const hmacKey = await importHmacKey(keyBase64);

            const data = new TextEncoder().encode('test message');
            const signature = await sign(data, hmacKey, 'HMAC');

            expect(typeof signature).toBe('string');
            expect(signature.length).toBeGreaterThan(0);
        });

        it('should produce different signatures for different data', async function () {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = Buffer.from(keyMaterial).toString('base64');
            const hmacKey = await importHmacKey(keyBase64);

            const signature1 = await sign('message1', hmacKey, 'HMAC');
            const signature2 = await sign('message2', hmacKey, 'HMAC');

            expect(signature1).not.toBe(signature2);
        });

        it('should produce consistent signatures for same data and key', async function () {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = Buffer.from(keyMaterial).toString('base64');
            const hmacKey = await importHmacKey(keyBase64);

            const data = 'consistent message';
            const signature1 = await sign(data, hmacKey, 'HMAC');
            const signature2 = await sign(data, hmacKey, 'HMAC');

            expect(signature1).toBe(signature2);
        });
    });

    describe('verify', function () {
        it('should verify a valid signature', async function () {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = Buffer.from(keyMaterial).toString('base64');
            const hmacKey = await importHmacKey(keyBase64);

            const data = 'test message';
            const signature = await sign(data, hmacKey, 'HMAC');
            const isValid = await verify(data, signature, hmacKey, 'HMAC');

            expect(isValid).toBe(true);
        });

        it('should reject an invalid signature', async function () {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = Buffer.from(keyMaterial).toString('base64');
            const hmacKey = await importHmacKey(keyBase64);

            const data = 'test message';
            const wrongSignature = Buffer.from('invalid signature').toString('base64');
            const isValid = await verify(data, wrongSignature, hmacKey, 'HMAC');

            expect(isValid).toBe(false);
        });

        it('should reject signature for modified data', async function () {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = Buffer.from(keyMaterial).toString('base64');
            const hmacKey = await importHmacKey(keyBase64);

            const originalData = 'original message';
            const modifiedData = 'modified message';
            const signature = await sign(originalData, hmacKey, 'HMAC');
            const isValid = await verify(modifiedData, signature, hmacKey, 'HMAC');

            expect(isValid).toBe(false);
        });

        it('should work with buffer data', async function () {
            const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
            const keyBase64 = Buffer.from(keyMaterial).toString('base64');
            const hmacKey = await importHmacKey(keyBase64);

            const data = new TextEncoder().encode('test message');
            const signature = await sign(data, hmacKey, 'HMAC');
            const isValid = await verify(data, signature, hmacKey, 'HMAC');

            expect(isValid).toBe(true);
        });
    });

    describe('hash', function () {
        it('should hash string data and return base64', async function () {
            const data = 'test message';
            const hashResult = await hash(data, 'base64');

            expect(typeof hashResult).toBe('string');
            expect(hashResult.length).toBeGreaterThan(0);
            expect(() => Buffer.from(hashResult, 'base64')).not.toThrow();
        });

        it('should hash string data and return hex', async function () {
            const data = 'test message';
            const hashResult = await hash(data, 'hex');

            expect(typeof hashResult).toBe('string');
            expect(hashResult.length).toBeGreaterThan(0);
            expect(/^[0-9a-f]+$/.test(hashResult)).toBe(true);
        });

        it('should hash buffer data', async function () {
            const data = new TextEncoder().encode('test message');
            const hashResult = await hash(data, 'base64');

            expect(typeof hashResult).toBe('string');
            expect(hashResult.length).toBeGreaterThan(0);
        });

        it('should produce consistent hashes for same data', async function () {
            const data = 'consistent message';
            const hash1 = await hash(data, 'base64');
            const hash2 = await hash(data, 'base64');

            expect(hash1).toBe(hash2);
        });

        it('should produce different hashes for different data', async function () {
            const hash1 = await hash('message1', 'base64');
            const hash2 = await hash('message2', 'base64');

            expect(hash1).not.toBe(hash2);
        });

        it('should produce different formats for same data', async function () {
            const data = 'test message';
            const base64Hash = await hash(data, 'base64');
            const hexHash = await hash(data, 'hex');

            expect(base64Hash).not.toBe(hexHash);
            expect(typeof base64Hash).toBe('string');
            expect(typeof hexHash).toBe('string');
        });
    });

    describe('hashObject', function () {
        it('should hash an object and return base64', async function () {
            const object = { name: 'test', value: 42 };
            const hashResult = await hashObject(object);

            expect(typeof hashResult).toBe('string');
            expect(hashResult.length).toBeGreaterThan(0);
            expect(() => Buffer.from(hashResult, 'base64')).not.toThrow();
        });

        it('should hash an object and return hex', async function () {
            const object = { name: 'test', value: 42 };
            const hashResult = await hashObject(object, 'hex');

            expect(typeof hashResult).toBe('string');
            expect(hashResult.length).toBeGreaterThan(0);
            expect(/^[0-9a-f]+$/.test(hashResult)).toBe(true);
        });

        it('should produce consistent hashes for same object', async function () {
            const object = { name: 'test', value: 42 };
            const hash1 = await hashObject(object);
            const hash2 = await hashObject(object);

            expect(hash1).toBe(hash2);
        });

        it('should produce same hash for objects with same content but different order', async function () {
            const obj1 = { name: 'test', value: 42 };
            const obj2 = { value: 42, name: 'test' };
            const hash1 = await hashObject(obj1);
            const hash2 = await hashObject(obj2);

            expect(hash1).toBe(hash2);
        });

        it('should produce different hashes for different objects', async function () {
            const obj1 = { name: 'test1', value: 42 };
            const obj2 = { name: 'test2', value: 42 };
            const hash1 = await hashObject(obj1);
            const hash2 = await hashObject(obj2);

            expect(hash1).not.toBe(hash2);
        });

        it('should handle nested objects', async function () {
            const object = {
                name: 'test',
                nested: { inner: 'value', number: 123 },
            };
            const hashResult = await hashObject(object);

            expect(typeof hashResult).toBe('string');
            expect(hashResult.length).toBeGreaterThan(0);
        });

        it('should default to base64 format', async function () {
            const object = { name: 'test', value: 42 };
            const hashWithDefault = await hashObject(object);
            const hashWithExplicit = await hashObject(object, 'base64');

            expect(hashWithDefault).toBe(hashWithExplicit);
        });
    });
});
