// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// Dependencies - Nexus
import { bytesToHex, hexToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { aesCbcDecrypt, aesCbcEncrypt } from '@nexus/source/security/cryptography/encryption/AesCbc';
import { Test } from '@nexus/source/testing/Test';

/*
 * The vectors are `NIST SP 800-38A`'s appendix F.2: one initialization vector and four blocks of plaintext, encrypted
 * under the appendix's 128, 192 and 256-bit keys. Its plaintext is whole blocks, so it is CBC with no padding. PKCS#7
 * has no vector there of its own; it is proven by its bytes, and by node:crypto, whose OpenSSL pads that way by default,
 * decrypting what this encrypts.
 */
const nistInitializationVector = '000102030405060708090a0b0c0d0e0f';
const nistPlaintext =
    '6bc1bee22e409f96e93d7e117393172a' +
    'ae2d8a571e03ac9c9eb76fac45af8e51' +
    '30c81c46a35ce411e5fbc1191a0a52ef' +
    'f69f2445df4f9b17ad2b417be66c3710';

interface NistRowInterface {
    readonly name: string;
    readonly key: string;
    readonly ciphertext: string;
}

const nistRows: readonly NistRowInterface[] = [
    {
        name: 'F.2.1 and F.2.2, CBC-AES128',
        key: '2b7e151628aed2a6abf7158809cf4f3c',
        ciphertext:
            '7649abac8119b246cee98e9b12e9197d' +
            '5086cb9b507219ee95db113a917678b2' +
            '73bed6b8e3c1743b7116e69e22229516' +
            '3ff1caa1681fac09120eca307586e1a7',
    },
    {
        name: 'F.2.3 and F.2.4, CBC-AES192',
        key: '8e73b0f7da0e6452c810f32b809079e562f8ead2522c6b7b',
        ciphertext:
            '4f021db243bc633d7178183a9fa071e8' +
            'b4d9ada9ad7dedf4e5e738763f69145a' +
            '571b242012fb7ae07fa9baac3df102e0' +
            '08b0e27988598881d920a9e64f5615cd',
    },
    {
        name: 'F.2.5 and F.2.6, CBC-AES256',
        key: '603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4',
        ciphertext:
            'f58c4c04d6e5f1ba779eabfb5f7bfbd6' +
            '9cfc4e967edb808d679f777bc6702c7d' +
            '39f23369a9d9bacfa530e26304231461' +
            'b2eb05e2c39be9fcda6c19078c6a9d1b',
    },
];

Test.table<NistRowInterface>(
    'AES-CBC encrypts and decrypts NIST SP 800-38A appendix F.2 byte for byte',
    nistRows,
    function(testContext, row) {
        const parameters = {
            key: hexToBytes(row.key),
            initializationVector: hexToBytes(nistInitializationVector),
            padding: 'None',
        } as const;
        const encrypted = requireSuccessOutcome(aesCbcEncrypt(hexToBytes(nistPlaintext), parameters));
        Assert.equal(bytesToHex(encrypted.ciphertext), row.ciphertext);
        const decrypted = requireSuccessOutcome(aesCbcDecrypt(hexToBytes(row.ciphertext), parameters));
        Assert.equal(bytesToHex(decrypted.plaintext), nistPlaintext);
    },
);

Test.case('each call starts a fresh chain from the initialization vector it is given', function() {
    const parameters = {
        key: hexToBytes('2b7e151628aed2a6abf7158809cf4f3c'),
        initializationVector: hexToBytes(nistInitializationVector),
        padding: 'None',
    } as const;
    // The first block alone, twice: the same ciphertext each time, F.2.1's first block, nothing chained between calls.
    const firstBlock = hexToBytes(nistPlaintext.slice(0, 32));
    for(let call = 0; call < 2; call++) {
        Assert.equal(
            bytesToHex(requireSuccessOutcome(aesCbcEncrypt(firstBlock, parameters)).ciphertext),
            '7649abac8119b246cee98e9b12e9197d',
        );
    }
    Assert.equal(bytesToHex(requireSuccessOutcome(aesCbcEncrypt(new Uint8Array(0), parameters)).ciphertext), '');
});

Test.case('with no padding, input that is not whole blocks is refused as NotWholeBlocks', function() {
    const parameters = {
        key: hexToBytes('2b7e151628aed2a6abf7158809cf4f3c'),
        initializationVector: hexToBytes(nistInitializationVector),
        padding: 'None',
    } as const;
    const encrypted = aesCbcEncrypt(new Uint8Array(17), parameters);
    Assert.true(encrypted.outcome === 'Failure' && encrypted.failure === 'NotWholeBlocks', encrypted.outcome);
    const decrypted = aesCbcDecrypt(new Uint8Array(15), parameters);
    Assert.true(decrypted.outcome === 'Failure' && decrypted.failure === 'NotWholeBlocks', decrypted.outcome);
});

Test.case(
    'PKCS#7 pads to the next whole block, a whole block when already whole, and node:crypto reads it',
    function() {
        const key = hexToBytes('603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4');
        const initializationVector = hexToBytes(nistInitializationVector);
        const parameters = { key, initializationVector, padding: 'Pkcs7' } as const;
        for(const length of [0, 1, 15, 16, 17, 64]) {
            const plaintext = hexToBytes(nistPlaintext.repeat(2).slice(0, length * 2));
            const encrypted = requireSuccessOutcome(aesCbcEncrypt(plaintext, parameters));
            Assert.equal(encrypted.ciphertext.length, (Math.floor(length / 16) + 1) * 16, `length ${String(length)}`);
            // OpenSSL pads with PKCS#7 unless told not to, so its decrypt checks and strips the padding on its own.
            const decipher = NodeCrypto.createDecipheriv('aes-256-cbc', key, initializationVector);
            const nodeDecrypted = new Uint8Array([...decipher.update(encrypted.ciphertext), ...decipher.final()]);
            Assert.equal(bytesToHex(nodeDecrypted), bytesToHex(plaintext), `length ${String(length)}`);
            const decrypted = requireSuccessOutcome(aesCbcDecrypt(encrypted.ciphertext, parameters));
            Assert.equal(bytesToHex(decrypted.plaintext), bytesToHex(plaintext), `length ${String(length)}`);
        }
        // A whole block of plaintext gains a whole block of sixteen 0x10 bytes: F.2.5's ciphertext, then one block more.
        const whole = requireSuccessOutcome(aesCbcEncrypt(hexToBytes(nistPlaintext), parameters)).ciphertext;
        Assert.equal(bytesToHex(whole.subarray(0, 64)), nistRows[2]?.ciphertext);
        const unpadded = requireSuccessOutcome(
            aesCbcDecrypt(whole, { key, initializationVector, padding: 'None' }),
        ).plaintext;
        Assert.equal(bytesToHex(unpadded.subarray(64)), '10'.repeat(16));
    },
);

Test.case('PKCS#7 padding that is not refuses to decrypt as InvalidPadding', function() {
    const key = hexToBytes('2b7e151628aed2a6abf7158809cf4f3c');
    const initializationVector = hexToBytes(nistInitializationVector);
    // F.2's plaintext ends in 0x10, a length of sixteen, but the fifteen bytes before it are not 0x10.
    const nistDecrypted = aesCbcDecrypt(hexToBytes(nistRows[0]?.ciphertext ?? ''), {
        key,
        initializationVector,
        padding: 'Pkcs7',
    });
    Assert.true(
        nistDecrypted.outcome === 'Failure' && nistDecrypted.failure === 'InvalidPadding',
        nistDecrypted.outcome,
    );
    // A last byte of zero, and of seventeen, are no padding length.
    for(const lastByte of [0x00, 0x11]) {
        const block = new Uint8Array(16).fill(lastByte);
        const ciphertext = requireSuccessOutcome(
            aesCbcEncrypt(block, { key, initializationVector, padding: 'None' }),
        ).ciphertext;
        const decrypted = aesCbcDecrypt(ciphertext, { key, initializationVector, padding: 'Pkcs7' });
        Assert.true(decrypted.outcome === 'Failure' && decrypted.failure === 'InvalidPadding', String(lastByte));
    }
    // No block at all has no padding to read.
    const empty = aesCbcDecrypt(new Uint8Array(0), { key, initializationVector, padding: 'Pkcs7' });
    Assert.true(empty.outcome === 'Failure' && empty.failure === 'InvalidPadding', empty.outcome);
});

Test.case('a key or initialization vector of a length AES does not take is refused as a bug', function() {
    const initializationVector = hexToBytes(nistInitializationVector);
    for(const keyLength of [0, 15, 20, 33]) {
        Assert.throws(
            () =>
                aesCbcEncrypt(new Uint8Array(16), {
                    key: new Uint8Array(keyLength),
                    initializationVector,
                    padding: 'None',
                }),
            { name: 'RangeError', message: /aesCbcEncrypt takes a key of 16, 24 or 32 bytes/ },
            String(keyLength),
        );
    }
    Assert.throws(
        () =>
            aesCbcDecrypt(new Uint8Array(16), {
                key: new Uint8Array(16),
                initializationVector: new Uint8Array(12),
                padding: 'None',
            }),
        { name: 'RangeError', message: /aesCbcDecrypt takes an initialization vector of 16 bytes/ },
    );
});
