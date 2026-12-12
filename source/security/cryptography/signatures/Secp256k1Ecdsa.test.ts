// Dependencies - Nexus
import { bigIntToBytes, bytesToBigInt, bytesToHex, hexToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { sha256 } from '@nexus/source/encoding/hashing/BitcoinHashes';
import { Assert } from '@nexus/source/errors/Assert';
import {
    Secp256k1CurveOrder,
    secp256k1GeneratePrivateKey,
    secp256k1PublicKey,
} from '@nexus/source/security/cryptography/Secp256k1';
import {
    secp256k1DeterministicNonce,
    secp256k1RecoverPublicKey,
    secp256k1Sign,
    secp256k1Verify,
} from '@nexus/source/security/cryptography/signatures/Secp256k1Ecdsa';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import bitcoinjsEcdsa from './tests/BitcoinjsEcdsa.json' with { type: 'json' };
import wycheproofBitcoin from './tests/WycheproofEcdsaSecp256k1Sha256BitcoinTest.json' with { type: 'json' };

// bitcoinjs writes a negative integer as a minus sign before the hex, as its invalid cases do for r and s.
function signedHexInteger(hex: string): bigint {
    return hex.startsWith('-') ? -BigInt(`0x${hex.slice(1)}`) : BigInt(`0x${hex}`);
}

function privateKeyBytes(hex: string): Uint8Array {
    return bigIntToBytes(BigInt(`0x${hex}`), 32);
}

/*
 * The r and s of an Elliptic Curve Digital Signature Algorithm (ECDSA) signature written in Distinguished Encoding Rules (DER), or null for anything that isn't strict DER: a `SEQUENCE` of exactly two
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

/*
 * bitcoinjs-lib's Elliptic Curve Digital Signature Algorithm (ECDSA) fixtures, a community set of RFC 6979 vectors for secp256k1 with SHA-256 (RFC
 * 6979 itself gives vectors only for the `NIST` curves): test/fixtures/ecdsa.json at
 * https://github.com/bitcoinjs/bitcoinjs-lib/blob/v5.2.0/test/fixtures/ecdsa.json. valid.ecdsa holds a
 * key, a message, the deterministic nonce k and the signature; valid.rfc6979 holds the first nonce k0 for
 * more keys and messages. Each message is hashed with SHA-256 before signing.
 */
Test.case('bitcoinjs RFC 6979 vectors: the nonce k and the signature for each key and message', async function() {
    Assert.count(bitcoinjsEcdsa.valid.ecdsa, 7);
    await Promise.all(
        bitcoinjsEcdsa.valid.ecdsa.map(async function(vector) {
            const messageHash = sha256(utf8ToBytes(vector.message));
            const privateKey = privateKeyBytes(vector.d);
            Assert.equal(
                await secp256k1DeterministicNonce(messageHash, privateKey),
                BigInt(`0x${vector.k}`),
                vector.message,
            );
            const signature = await secp256k1Sign(messageHash, privateKey);
            Assert.equal(signature.r, BigInt(`0x${vector.signature.r}`), vector.message);
            Assert.equal(signature.s, BigInt(`0x${vector.signature.s}`), vector.message);
            Assert.equal(secp256k1Verify(signature, messageHash, secp256k1PublicKey(privateKey)), true);
        }),
    );
});

Test.case('bitcoinjs RFC 6979 first nonces, k0, for ten more keys and messages', async function() {
    Assert.count(bitcoinjsEcdsa.valid.rfc6979, 10);
    await Promise.all(
        bitcoinjsEcdsa.valid.rfc6979.map(async function(vector) {
            const messageHash = sha256(utf8ToBytes(vector.message));
            Assert.equal(
                await secp256k1DeterministicNonce(messageHash, privateKeyBytes(vector.d)),
                BigInt(`0x${vector.k0}`),
                `${vector.d} ${vector.message}`,
            );
        }),
    );
});

Test.case('bitcoinjs: a wrong signature does not verify', function() {
    for(const vector of bitcoinjsEcdsa.invalid.verify) {
        const messageHash = sha256(utf8ToBytes(vector.message));
        const signature = { r: signedHexInteger(vector.signature.r), s: signedHexInteger(vector.signature.s) };
        Assert.equal(
            secp256k1Verify(signature, messageHash, secp256k1PublicKey(privateKeyBytes(vector.d))),
            false,
            vector.description,
        );
    }
});

/*
 * Project Wycheproof's Elliptic Curve Digital Signature Algorithm (ECDSA) secp256k1 SHA-256 verification vectors
 * under Bitcoin's rules, strict Distinguished Encoding Rules (DER) and low s only, 464 cases across 100 keys: valid signatures and the edge cases a verifier gets wrong
 * (malleated s, r or s of 0 or n, integer overflow, modular inverse corner cases, point doubling inside
 * the verification, special hashes, and every way to mis-encode the DER). testvectors_v1/
 * ecdsa_secp256k1_sha256_bitcoin_test.json at https://github.com/C2SP/wycheproof/blob/65ca494727a52944c204441c860b039e6786b99b/testvectors_v1/ecdsa_secp256k1_sha256_bitcoin_test.json
 */
Test.case('all 464 Wycheproof secp256k1 SHA-256 cases with Bitcoin rules, valid and invalid', function() {
    let checked = 0;
    for(const group of wycheproofBitcoin.testGroups) {
        const publicKey = hexToBytes(group.publicKey.uncompressed);
        for(const testCase of group.tests) {
            const signature = strictDerSignature(hexToBytes(testCase.sig));
            const verified =
                signature !== null && secp256k1Verify(signature, sha256(hexToBytes(testCase.msg)), publicKey);
            Assert.equal(verified, testCase.result === 'valid', `tcId ${testCase.tcId}: ${testCase.comment}`);
            checked++;
        }
    }
    Assert.equal(checked, wycheproofBitcoin.numberOfTests);
});

Test.case(
    'signatures are low s, recover their signer, and are the same every time for the same input',
    async function() {
        for(let index = 0; index < 32; index++) {
            const privateKey = secp256k1GeneratePrivateKey();
            const messageHash = sha256(new Uint8Array([index]));
            const signature = await secp256k1Sign(messageHash, privateKey);
            Assert.atMost(signature.s, Secp256k1CurveOrder / 2n);
            Assert.equal(
                bytesToHex(secp256k1RecoverPublicKey(signature, messageHash)),
                bytesToHex(secp256k1PublicKey(privateKey)),
            );
            Assert.equal(await secp256k1Sign(messageHash, privateKey), signature);
            // The other recovery id names a different key, and the high-s twin is refused by the strict verifier.
            Assert.notEqual(
                bytesToHex(secp256k1RecoverPublicKey({ ...signature, recovery: signature.recovery ^ 1 }, messageHash)),
                bytesToHex(secp256k1PublicKey(privateKey)),
            );
            Assert.equal(
                secp256k1Verify(
                    { r: signature.r, s: Secp256k1CurveOrder - signature.s },
                    messageHash,
                    secp256k1PublicKey(privateKey),
                ),
                false,
            );
        }
    },
);
