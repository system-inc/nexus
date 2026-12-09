// Dependencies - Nexus
import { bytesToHex, hexToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import {
    schnorrPublicKey,
    schnorrSign,
    schnorrVerify,
} from '@nexus/source/security/cryptography/signatures/Secp256k1Schnorr';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import bip340 from './tests/Bip340TestVectors.json' with { type: 'json' };

/*
 * Bip340TestVectors.json is `BIP-340`'s `test-vectors.csv` at bitcoin/bips commit
 * b34d9f751791d4feb22feff4f2ed00bcac83961b, converted to JSON with every field as published. Vectors
 * with a secret key are signing vectors (the signature must come out byte for byte, then verify);
 * the rest are verification-only, and say whether they verify and, if not, why.
 */

Test.case('every BIP-340 signing vector signs to the published signature and public key', function() {
    for(const vector of bip340.vectors.filter((candidate) => candidate.secretKey !== '')) {
        const privateKey = hexToBytes(vector.secretKey);
        Assert.equal(
            bytesToHex(schnorrPublicKey(privateKey)).toUpperCase(),
            vector.publicKey,
            `vector ${vector.index}`,
        );
        const signature = schnorrSign(hexToBytes(vector.message), privateKey, hexToBytes(vector.auxiliaryRandom));
        Assert.equal(bytesToHex(signature).toUpperCase(), vector.signature, `vector ${vector.index}`);
    }
});

Test.case('every BIP-340 vector verifies exactly when the vector says it does', function() {
    for(const vector of bip340.vectors) {
        Assert.equal(
            schnorrVerify(hexToBytes(vector.signature), hexToBytes(vector.message), hexToBytes(vector.publicKey)),
            vector.verifies,
            `vector ${vector.index}: ${vector.comment}`,
        );
    }
});

Test.case('a signature with fresh randomness verifies, and fails for another message', function() {
    const privateKey = hexToBytes('0000000000000000000000000000000000000000000000000000000000000003');
    const message = new Uint8Array(32).fill(7);
    const signature = schnorrSign(message, privateKey);
    Assert.true(schnorrVerify(signature, message, schnorrPublicKey(privateKey)));
    Assert.equal(schnorrVerify(signature, new Uint8Array(32).fill(8), schnorrPublicKey(privateKey)), false);
});
