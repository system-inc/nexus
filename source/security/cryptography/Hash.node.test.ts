// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Nexus
import { bytesToHex, hexToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import {
    hash160,
    hmacSha512,
    ripemd160,
    sha256,
    sha256Double,
    sha256Tagged,
} from '@nexus/source/security/cryptography/Hash';

// Dependencies - Local Components
import rfc4231 from './fixtures/Rfc4231HmacSha512.json' with { type: 'json' };

/*
 * `RIPEMD-160`'s own test vectors, from the table on its authors' page,
 * `https://homes.esat.kuleuven.be/~bosselae/ripemd160.html` ("Hash result using `RIPEMD-160`").
 */
const ripemd160Vectors: [string, string][] = [
    ['', '9c1185a5c5e9fc54612808977ee8f548b2258d31'],
    ['a', '0bdc9d2d256b3ee9daae347be6f4dc835a467ffe'],
    ['abc', '8eb208f7e05d987a9b044a8e98c6b087f15a0bfc'],
    ['message digest', '5d0689ef49d2fae572b881b123a85ffa21595f36'],
    ['abcdefghijklmnopqrstuvwxyz', 'f71c27109c692c1b56bbdceb5b9d2865b3708dbc'],
    ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '12a053384a9c0c88e405a06c27dcf49ada62eb2b'],
    ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 'b0e20b6e3116640286ed3a87a5713079b21f5189'],
    ['1234567890'.repeat(8), '9b752e45573d4b39f4dbd3323cab82bf63326bfb'],
    ['a'.repeat(1_000_000), '52783243c1697bdbe16d37f97f68f08325dc1528'],
];

void test("RIPEMD-160 matches every one of its authors' published results", function() {
    for(const [message, expected] of ripemd160Vectors) {
        NodeAssert.equal(bytesToHex(ripemd160(utf8ToBytes(message))), expected, message.slice(0, 40));
    }
});

void test('HMAC-SHA512 matches every RFC 4231 case', function() {
    for(const testCase of rfc4231.cases) {
        const result = bytesToHex(hmacSha512(hexToBytes(testCase.key), hexToBytes(testCase.data)));
        NodeAssert.equal(result.slice(0, testCase.hmacSha512.length), testCase.hmacSha512, `case ${testCase.case}`);
    }
});

/*
 * SHA-256's "abc" from `FIPS 180-4`'s examples (`NIST`, "SHA256.pdf" in its Cryptographic Standards and
 * Guidelines examples), then the compositions built from it: twice for HASH256, and `RIPEMD-160` after it
 * for HASH160, the latter checked against the generator's well-known compressed public key, whose
 * HASH160 is in `BIP-143`'s and every P2WPKH document's examples as 751e76e8199196d454941c45d1b3a323f1433bd6.
 */
void test('SHA-256, double SHA-256 and HASH160 compose as Bitcoin defines them', function() {
    const abc = utf8ToBytes('abc');
    NodeAssert.equal(bytesToHex(sha256(abc)), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    NodeAssert.equal(bytesToHex(sha256Double(abc)), bytesToHex(sha256(sha256(abc))));
    NodeAssert.equal(
        bytesToHex(hash160(hexToBytes('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'))),
        '751e76e8199196d454941c45d1b3a323f1433bd6',
    );
});

void test("a tagged hash is SHA-256 over the tag's hash twice, then the data", function() {
    const tagHash = sha256(utf8ToBytes('BIP0340/challenge'));
    const data = hexToBytes('00112233');
    const expected = sha256(new Uint8Array([...tagHash, ...tagHash, ...data]));
    NodeAssert.equal(bytesToHex(sha256Tagged('BIP0340/challenge', data)), bytesToHex(expected));
    // Split data hashes the same as joined data.
    NodeAssert.equal(
        bytesToHex(sha256Tagged('BIP0340/challenge', data.subarray(0, 1), data.subarray(1))),
        bytesToHex(expected),
    );
});
