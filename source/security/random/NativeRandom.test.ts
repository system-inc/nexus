/*
 * Checks the platform's cryptographic source, and that every key, initialization vector and nonce nexus draws comes
 * from it whatever random is in effect, while the doors in Random.ts draw from the random in effect.
 */

// Dependencies - Nexus
import { bytesToHex } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { SeededRandom } from '@nexus/source/numbers/SeededRandom';
import { webSocketKey } from '@nexus/source/protocols/websocket/WebSocketHandshake';
import { secp256k1GeneratePrivateKey } from '@nexus/source/security/cryptography/curves/Secp256k1';
import { newAesKey } from '@nexus/source/security/cryptography/encryption/AesGcm';
import { encrypt, InitializationVectorByteLength } from '@nexus/source/security/cryptography/encryption/AesGcm';
import { rsaOaepEncrypt, rsaPublicKeyFromJsonWebKey } from '@nexus/source/security/cryptography/encryption/RsaOaep';
import {
    schnorrPublicKey,
    schnorrSign,
    schnorrVerify,
} from '@nexus/source/security/cryptography/signatures/Secp256k1Schnorr';
import { NativeRandom } from '@nexus/source/security/random/NativeRandom';
import { generateNonce } from '@nexus/source/security/random/NonceGeneration';
import type { RandomInterface } from '@nexus/source/security/random/Random';
import { currentRandom, randomHex, runWithRandom } from '@nexus/source/security/random/Random';
import type { TestContext } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';

// A random that answers zeros and records every draw, so a value drawn from it is plain to see and so is the draw.
interface ZeroRandomInterface extends RandomInterface {
    readonly draws: () => number;
}

function zeroRandom(testContext: TestContext): ZeroRandomInterface {
    const fillBytes = testContext.fake(function(bytes: Uint8Array<ArrayBuffer>) {
        bytes.fill(0);
    });
    const fillWords = testContext.fake(function(words: Uint32Array<ArrayBuffer>) {
        words.fill(0);
    });
    return {
        fillBytes,
        fillWords,
        draws: function() {
            return fillBytes.calls.length + fillWords.calls.length;
        },
    };
}

// Whether every byte is zero, as a value drawn from zeroRandom would be.
function allZero(bytes: Uint8Array): boolean {
    return bytes.every(function(byte) {
        return byte === 0;
    });
}

Test.group('NativeRandom', function() {
    Test.case('fills more bytes than Web Crypto takes in one draw', function() {
        const bytes = new Uint8Array(65_536 * 2 + 3);
        NativeRandom.fillBytes(bytes);

        // Three pieces each holding only zeros would take 2^(8 * 65_536) to one odds; each is seen drawn.
        Assert.false(allZero(bytes.subarray(0, 65_536)));
        Assert.false(allZero(bytes.subarray(65_536, 131_072)));
        Assert.false(allZero(bytes.subarray(131_072)));
    });

    Test.case('fills more words than Web Crypto takes in one draw', function() {
        const words = new Uint32Array(16_384 * 2 + 1);
        NativeRandom.fillWords(words);

        Assert.true(words.subarray(0, 16_384).some((word) => word !== 0));
        Assert.true(words.subarray(16_384).some((word) => word !== 0));
    });

    Test.case("is the random in effect outside every run, and a door draws from the run's", function(testContext) {
        Assert.same(currentRandom(), NativeRandom);
        const zeros = zeroRandom(testContext);

        const drawn = runWithRandom(zeros, function() {
            return randomHex(8);
        });

        Assert.equal(drawn, '00000000');
        Assert.equal(zeros.draws(), 1);
    });

    Test.case('is what every nonce draws from, whatever random is in effect', function(testContext) {
        const zeros = zeroRandom(testContext);

        const drawn = runWithRandom(zeros, function() {
            return { nonce: generateNonce(), webSocketKey: webSocketKey() };
        });

        Assert.notEqual(drawn.nonce, '0'.repeat(32));
        Assert.notEqual(drawn.webSocketKey, 'AAAAAAAAAAAAAAAAAAAAAA==');
        Assert.equal(zeros.draws(), 0);
    });

    Test.case('is what every key and signature draws from, whatever random is in effect', function(testContext) {
        const zeros = zeroRandom(testContext);

        runWithRandom(zeros, function() {
            const privateKey = secp256k1GeneratePrivateKey();
            const message = new Uint8Array(32).fill(7);
            // Two signatures of one message under one key differ only by their auxiliary randomness.
            const first = schnorrSign(message, privateKey);
            const second = schnorrSign(message, privateKey);
            Assert.notEqual(bytesToHex(first), bytesToHex(second));
            Assert.true(schnorrVerify(first, message, schnorrPublicKey(privateKey)));
        });

        Assert.equal(zeros.draws(), 0);
    });

    Test.case('is what every initialization vector and padding seed draws from', async function(testContext) {
        const zeros = zeroRandom(testContext);
        const aesKey = await newAesKey();
        const rsaKeys = await globalThis.crypto.subtle.generateKey(
            { name: 'RSA-OAEP', modulusLength: 1024, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-1' },
            true,
            ['encrypt', 'decrypt'],
        );
        const rsaJsonWebKey = await globalThis.crypto.subtle.exportKey('jwk', rsaKeys.publicKey);
        const rsaPublicKey = requireSuccessOutcome(
            rsaPublicKeyFromJsonWebKey({ kty: 'RSA', n: rsaJsonWebKey.n ?? '', e: rsaJsonWebKey.e ?? '' }),
        ).publicKey;

        await runWithRandom(zeros, async function() {
            const encrypted = new Uint8Array(await encrypt(new Uint8Array([1, 2, 3]), aesKey));
            Assert.false(allZero(encrypted.subarray(0, InitializationVectorByteLength)));
            const message = new Uint8Array(16).fill(9);
            const first = requireSuccessOutcome(rsaOaepEncrypt(message, rsaPublicKey, { hashAlgorithm: 'Sha1' }));
            const second = requireSuccessOutcome(rsaOaepEncrypt(message, rsaPublicKey, { hashAlgorithm: 'Sha1' }));
            Assert.notEqual(bytesToHex(first.ciphertext), bytesToHex(second.ciphertext));
        });

        Assert.equal(zeros.draws(), 0);
    });

    Test.case('reaches no key under a seeded random either', function() {
        const keys = runWithRandom(new SeededRandom('the same seed'), function() {
            return [bytesToHex(secp256k1GeneratePrivateKey()), bytesToHex(secp256k1GeneratePrivateKey())];
        });
        const again = runWithRandom(new SeededRandom('the same seed'), function() {
            return bytesToHex(secp256k1GeneratePrivateKey());
        });

        Assert.notEqual(keys[0], keys[1]);
        Assert.notEqual(keys[0], again);
    });
});
