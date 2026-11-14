// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import * as NodeCrypto from 'node:crypto';
import { test } from 'node:test';

// Dependencies - Nexus
import { bigIntToBytes, bytesToBigInt, bytesToHex, hexToBytes } from '@nexus/source/encoding/ByteEncoding';
import {
    Secp256k1CurveOrder,
    Secp256k1FieldPrime,
    Secp256k1Generator,
    Secp256k1Infinity,
    secp256k1DeterministicNonce,
    secp256k1GeneratePrivateKey,
    secp256k1PointAdd,
    secp256k1PointFromBytes,
    secp256k1PointIsInfinity,
    secp256k1PointMultiply,
    secp256k1PointToAffine,
    secp256k1PointToBytes,
    secp256k1PointsToAffine,
    secp256k1PublicKey,
    secp256k1RecoverPublicKey,
    secp256k1Sign,
    secp256k1Verify,
} from '@nexus/source/security/cryptography/Secp256k1';

// Dependencies - Local Components
import bitcoinjsEcdsa from './fixtures/BitcoinjsEcdsa.json' with { type: 'json' };
import wycheproofBitcoin from './fixtures/WycheproofEcdsaSecp256k1Sha256BitcoinTest.json' with { type: 'json' };

function sha256(bytes: Uint8Array): Uint8Array {
    return new Uint8Array(NodeCrypto.createHash('sha256').update(bytes).digest());
}

// bitcoinjs writes a negative integer as a minus sign before the hex, as its invalid cases do for r and s.
function signedHexInteger(hex: string): bigint {
    return hex.startsWith('-') ? -BigInt(`0x${hex.slice(1)}`) : BigInt(`0x${hex}`);
}

function privateKeyBytes(hex: string): Uint8Array {
    return bigIntToBytes(BigInt(`0x${hex}`), 32);
}

/*
 * A DER ECDSA signature's r and s, or null for anything that isn't strict DER: a `SEQUENCE` of exactly two
 * positive `INTEGER`s, each minimally encoded, with short-form lengths (a secp256k1 signature is never 128
 * bytes long) and nothing after. The strictness is the encoding's, not the curve's; it lives in the test
 * because Ethereum never carries DER, and Wycheproof's encoding cases need a parser to reject them.
 */
function strictDerSignature(bytes: Uint8Array): { r: bigint; s: bigint } | null {
    if(bytes.length < 2 || bytes[0] !== 0x30 || bytes[1] !== bytes.length - 2) {
        return null;
    }
    const integers: bigint[] = [];
    let offset = 2;
    while(offset < bytes.length) {
        const tag = bytes[offset];
        const length = bytes[offset + 1];
        if(tag !== 0x02 || length === undefined || length === 0 || length >= 0x80) {
            return null;
        }
        const body = bytes.subarray(offset + 2, offset + 2 + length);
        const first = body[0];
        const second = body[1];
        if(body.length !== length || first === undefined) {
            return null;
        }
        // Negative, or a leading zero byte the next byte doesn't need.
        if(first >= 0x80 || (first === 0x00 && (second === undefined || second < 0x80))) {
            return null;
        }
        integers.push(bytesToBigInt(body));
        offset += 2 + length;
    }
    const [integerR, integerS] = integers;
    if(integers.length !== 2 || integerR === undefined || integerS === undefined) {
        return null;
    }
    return { r: integerR, s: integerS };
}

void test('the generator is on the curve, and n - 1 times it plus it is infinity', function() {
    const affine = secp256k1PointToAffine(Secp256k1Generator);
    NodeAssert.equal((affine.y * affine.y - affine.x ** 3n - 7n) % Secp256k1FieldPrime, 0n);
    const lastPoint = secp256k1PointMultiply(Secp256k1Generator, Secp256k1CurveOrder - 1n);
    NodeAssert.equal(secp256k1PointIsInfinity(secp256k1PointAdd(lastPoint, Secp256k1Generator)), true);
    // (n - 1)G is -G: the same x, y reflected.
    NodeAssert.equal(secp256k1PointToAffine(lastPoint).x, affine.x);
    NodeAssert.equal(secp256k1PointToAffine(lastPoint).y, Secp256k1FieldPrime - affine.y);
});

void test('one addition formula serves doubling, infinity and ordinary sums alike', function() {
    const twice = secp256k1PointAdd(Secp256k1Generator, Secp256k1Generator);
    NodeAssert.deepEqual(
        secp256k1PointToAffine(twice),
        secp256k1PointToAffine(secp256k1PointMultiply(Secp256k1Generator, 2n)),
    );
    NodeAssert.deepEqual(
        secp256k1PointToAffine(secp256k1PointAdd(Secp256k1Generator, Secp256k1Infinity)),
        secp256k1PointToAffine(Secp256k1Generator),
    );
    NodeAssert.equal(secp256k1PointIsInfinity(secp256k1PointMultiply(Secp256k1Generator, 0n)), true);
    // 3G two ways, and the batch normalization agrees with one at a time.
    const threeTimes = secp256k1PointAdd(twice, Secp256k1Generator);
    NodeAssert.deepEqual(
        secp256k1PointToAffine(threeTimes),
        secp256k1PointToAffine(secp256k1PointMultiply(Secp256k1Generator, 3n)),
    );
    NodeAssert.deepEqual(secp256k1PointsToAffine([Secp256k1Generator, twice, threeTimes]), [
        secp256k1PointToAffine(Secp256k1Generator),
        secp256k1PointToAffine(twice),
        secp256k1PointToAffine(threeTimes),
    ]);
    NodeAssert.throws(() => secp256k1PointMultiply(Secp256k1Generator, Secp256k1CurveOrder), /below the curve order/);
});

void test('public keys round-trip through both of their encodings, and a point off the curve is refused', function() {
    const publicKey = secp256k1PublicKey(privateKeyBytes('01'));
    NodeAssert.equal(bytesToHex(publicKey), `04${bytesToHex(secp256k1PointToBytes(Secp256k1Generator)).slice(2)}`);
    const compressed = secp256k1PublicKey(privateKeyBytes('01'), true);
    NodeAssert.equal(compressed.length, 33);
    NodeAssert.deepEqual(
        secp256k1PointToAffine(secp256k1PointFromBytes(compressed)),
        secp256k1PointToAffine(Secp256k1Generator),
    );
    const offCurve = new Uint8Array(publicKey);
    offCurve[64] = (offCurve[64] ?? 0) ^ 1;
    NodeAssert.throws(() => secp256k1PointFromBytes(offCurve), /not a point/);
});

void test('key generation redraws a zero key and one at or above n rather than reducing it', function() {
    const draws = [
        new Uint8Array(32),
        bigIntToBytes(Secp256k1CurveOrder, 32),
        bigIntToBytes(Secp256k1CurveOrder - 1n, 32),
    ];
    let calls = 0;
    const privateKey = secp256k1GeneratePrivateKey(function(length) {
        NodeAssert.equal(length, 32);
        const next = draws[calls++];
        if(next === undefined) {
            throw new Error('drew more than three times');
        }
        return next;
    });
    NodeAssert.equal(calls, 3);
    NodeAssert.equal(bytesToBigInt(privateKey), Secp256k1CurveOrder - 1n);
    // The default source draws distinct keys.
    NodeAssert.notEqual(bytesToHex(secp256k1GeneratePrivateKey()), bytesToHex(secp256k1GeneratePrivateKey()));
});

/*
 * bitcoinjs-lib's ECDSA fixtures, a community set of RFC 6979 vectors for secp256k1 with SHA-256 (RFC
 * 6979 itself gives vectors only for the `NIST` curves): test/fixtures/ecdsa.json at
 * https://github.com/bitcoinjs/bitcoinjs-lib/blob/v5.2.0/test/fixtures/ecdsa.json. valid.ecdsa holds a
 * key, a message, the deterministic nonce k and the signature; valid.rfc6979 holds the first nonce k0 for
 * more keys and messages. Each message is hashed with SHA-256 before signing.
 */
void test('bitcoinjs RFC 6979 vectors: the nonce k and the signature for each key and message', async function() {
    NodeAssert.equal(bitcoinjsEcdsa.valid.ecdsa.length, 7);
    await Promise.all(
        bitcoinjsEcdsa.valid.ecdsa.map(async function(vector) {
            const digest = sha256(new TextEncoder().encode(vector.message));
            const privateKey = privateKeyBytes(vector.d);
            NodeAssert.equal(
                await secp256k1DeterministicNonce(digest, privateKey),
                BigInt(`0x${vector.k}`),
                vector.message,
            );
            const signature = await secp256k1Sign(digest, privateKey);
            NodeAssert.equal(signature.r, BigInt(`0x${vector.signature.r}`), vector.message);
            NodeAssert.equal(signature.s, BigInt(`0x${vector.signature.s}`), vector.message);
            NodeAssert.equal(secp256k1Verify(signature, digest, secp256k1PublicKey(privateKey)), true);
        }),
    );
});

void test('bitcoinjs RFC 6979 first nonces, k0, for ten more keys and messages', async function() {
    NodeAssert.equal(bitcoinjsEcdsa.valid.rfc6979.length, 10);
    await Promise.all(
        bitcoinjsEcdsa.valid.rfc6979.map(async function(vector) {
            const digest = sha256(new TextEncoder().encode(vector.message));
            NodeAssert.equal(
                await secp256k1DeterministicNonce(digest, privateKeyBytes(vector.d)),
                BigInt(`0x${vector.k0}`),
                `${vector.d} ${vector.message}`,
            );
        }),
    );
});

void test('bitcoinjs: a wrong signature does not verify', function() {
    for(const vector of bitcoinjsEcdsa.invalid.verify) {
        const digest = sha256(new TextEncoder().encode(vector.message));
        const signature = { r: signedHexInteger(vector.signature.r), s: signedHexInteger(vector.signature.s) };
        NodeAssert.equal(
            secp256k1Verify(signature, digest, secp256k1PublicKey(privateKeyBytes(vector.d))),
            false,
            vector.description,
        );
    }
});

/*
 * Project Wycheproof's ECDSA secp256k1 SHA-256 verification vectors with Bitcoin's rules (DER encoding,
 * low s only), 464 cases across 100 keys: valid signatures and the edge cases a verifier gets wrong
 * (malleated s, r or s of 0 or n, integer overflow, modular inverse corner cases, point doubling inside
 * the verification, special hashes, and every way to mis-encode the DER). testvectors_v1/
 * ecdsa_secp256k1_sha256_bitcoin_test.json at https://github.com/C2SP/wycheproof/blob/65ca494727a52944c204441c860b039e6786b99b/testvectors_v1/ecdsa_secp256k1_sha256_bitcoin_test.json
 */
void test('Wycheproof secp256k1 SHA-256 with Bitcoin rules: all 464 cases, valid and invalid', function() {
    let checked = 0;
    for(const group of wycheproofBitcoin.testGroups) {
        const publicKey = hexToBytes(group.publicKey.uncompressed);
        for(const testCase of group.tests) {
            const signature = strictDerSignature(hexToBytes(testCase.sig));
            const verified =
                signature !== null && secp256k1Verify(signature, sha256(hexToBytes(testCase.msg)), publicKey);
            NodeAssert.equal(verified, testCase.result === 'valid', `tcId ${testCase.tcId}: ${testCase.comment}`);
            checked++;
        }
    }
    NodeAssert.equal(checked, wycheproofBitcoin.numberOfTests);
});

void test('signatures are low s, recover their signer, and are the same every time for the same input', async function() {
    for(let index = 0; index < 32; index++) {
        const privateKey = secp256k1GeneratePrivateKey();
        const digest = sha256(new Uint8Array([index]));
        const signature = await secp256k1Sign(digest, privateKey);
        NodeAssert.ok(signature.s <= Secp256k1CurveOrder / 2n);
        NodeAssert.equal(
            bytesToHex(secp256k1RecoverPublicKey(signature, digest)),
            bytesToHex(secp256k1PublicKey(privateKey)),
        );
        NodeAssert.deepEqual(await secp256k1Sign(digest, privateKey), signature);
        // The other recovery id names a different key, and the high-s twin is refused by the strict verifier.
        NodeAssert.notEqual(
            bytesToHex(secp256k1RecoverPublicKey({ ...signature, recovery: signature.recovery ^ 1 }, digest)),
            bytesToHex(secp256k1PublicKey(privateKey)),
        );
        NodeAssert.equal(
            secp256k1Verify(
                { r: signature.r, s: Secp256k1CurveOrder - signature.s },
                digest,
                secp256k1PublicKey(privateKey),
            ),
            false,
        );
    }
});
