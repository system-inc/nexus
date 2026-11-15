// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Nexus
import { bytesToHex, hexToBytes } from '@nexus/source/encoding/ByteEncoding';
import { schnorrPublicKey, schnorrSign, schnorrVerify } from '@nexus/source/security/cryptography/Secp256k1Schnorr';

// Dependencies - Local Components
import bip340 from './fixtures/Bip340TestVectors.json' with { type: 'json' };

/*
 * Bip340TestVectors.json is `BIP-340`'s `test-vectors.csv` at bitcoin/bips commit
 * b34d9f751791d4feb22feff4f2ed00bcac83961b, converted to JSON with every field as published. Vectors
 * with a secret key are signing vectors (the signature must come out byte for byte, then verify);
 * the rest are verification-only, and say whether they verify and, if not, why.
 */

void test('every BIP-340 signing vector signs to the published signature and public key', function() {
    for(const vector of bip340.vectors.filter((candidate) => candidate.secretKey !== '')) {
        const privateKey = hexToBytes(vector.secretKey);
        NodeAssert.equal(
            bytesToHex(schnorrPublicKey(privateKey)).toUpperCase(),
            vector.publicKey,
            `vector ${vector.index}`,
        );
        const signature = schnorrSign(hexToBytes(vector.message), privateKey, hexToBytes(vector.auxiliaryRandom));
        NodeAssert.equal(bytesToHex(signature).toUpperCase(), vector.signature, `vector ${vector.index}`);
    }
});

void test('every BIP-340 vector verifies exactly when the vector says it does', function() {
    for(const vector of bip340.vectors) {
        NodeAssert.equal(
            schnorrVerify(hexToBytes(vector.signature), hexToBytes(vector.message), hexToBytes(vector.publicKey)),
            vector.verifies,
            `vector ${vector.index}: ${vector.comment}`,
        );
    }
});

void test('a signature with fresh randomness verifies, and fails for another message', function() {
    const privateKey = hexToBytes('0000000000000000000000000000000000000000000000000000000000000003');
    const message = new Uint8Array(32).fill(7);
    const signature = schnorrSign(message, privateKey);
    NodeAssert.ok(schnorrVerify(signature, message, schnorrPublicKey(privateKey)));
    NodeAssert.equal(schnorrVerify(signature, new Uint8Array(32).fill(8), schnorrPublicKey(privateKey)), false);
});
