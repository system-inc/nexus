// Dependencies - Nexus
import { bytesToHex, hexToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { hash160, ripemd160, sha256, sha256Double, sha256Tagged } from '@nexus/source/encoding/hashing/BitcoinHashes';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

/*
 * SHA-256's "abc" from `FIPS 180-4`'s examples (`NIST`, "SHA256.pdf" in its Cryptographic Standards and
 * Guidelines examples), then the compositions built from it: twice for HASH256, and `RIPEMD-160` after it
 * for HASH160, the latter checked against the generator's well-known compressed public key, whose
 * HASH160 is in `BIP-143`'s and every P2WPKH document's examples as 751e76e8199196d454941c45d1b3a323f1433bd6.
 * `RIPEMD-160`'s own "abc" is from its authors' table, which Hash.test.ts holds every row of.
 */
Test.case('SHA-256, double SHA-256, RIPEMD-160 and HASH160 compose as Bitcoin defines them', function() {
    const abc = utf8ToBytes('abc');
    Assert.equal(bytesToHex(sha256(abc)), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    Assert.equal(bytesToHex(sha256Double(abc)), bytesToHex(sha256(sha256(abc))));
    Assert.equal(bytesToHex(ripemd160(abc)), '8eb208f7e05d987a9b044a8e98c6b087f15a0bfc');
    Assert.equal(
        bytesToHex(hash160(hexToBytes('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'))),
        '751e76e8199196d454941c45d1b3a323f1433bd6',
    );
});

Test.case("a tagged hash is SHA-256 over the tag's hash twice, then the data", function() {
    const tagHash = sha256(utf8ToBytes('BIP0340/challenge'));
    const data = hexToBytes('00112233');
    const expected = sha256(new Uint8Array([...tagHash, ...tagHash, ...data]));
    Assert.equal(bytesToHex(sha256Tagged('BIP0340/challenge', data)), bytesToHex(expected));
    // Split data hashes the same as joined data, and the cached tag hashes the same the second time.
    Assert.equal(
        bytesToHex(sha256Tagged('BIP0340/challenge', data.subarray(0, 1), data.subarray(1))),
        bytesToHex(expected),
    );
});
