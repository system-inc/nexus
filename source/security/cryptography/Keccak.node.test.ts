// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import * as NodeCrypto from 'node:crypto';
import { test } from 'node:test';

// Dependencies - Nexus
import { bytesToHex, hexToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { keccak256 } from '@nexus/source/security/cryptography/Keccak';

// Dependencies - Local Components
import keccakKnownAnswers from './fixtures/KeccakShortMessageKnownAnswers.json' with { type: 'json' };

/*
 * The Keccak team's own known answers for Keccak[r=1088, c=512] with a 256-bit output, the original
 * submission Ethereum uses: ShortMsgKAT_256.txt from https://keccak.team/obsolete/KeccakKAT-3.zip, kept
 * to the 256 messages whose length is a whole number of bytes (0 to 255 bytes, so one, two and three
 * absorbed blocks of 136 bytes each).
 */
void test('every byte-aligned Keccak team known answer, 0 to 255 bytes', function() {
    NodeAssert.equal(keccakKnownAnswers.knownAnswers.length, 256);
    for(const knownAnswer of keccakKnownAnswers.knownAnswers) {
        NodeAssert.equal(
            bytesToHex(keccak256(hexToBytes(knownAnswer.message))),
            knownAnswer.digest,
            `${knownAnswer.bits / 8} bytes`,
        );
    }
});

void test('the empty input hashes to the digest Ethereum names for empty code and data', function() {
    // KECCAK_EMPTY in the Yellow Paper and every client: the code hash of an account with no code.
    NodeAssert.equal(
        bytesToHex(keccak256(new Uint8Array())),
        'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470',
    );
});

void test('Keccak-256 is not SHA3-256: the standard changed the padding, and the digests differ', function() {
    for(const text of ['', 'abc']) {
        NodeAssert.notEqual(
            bytesToHex(keccak256(utf8ToBytes(text))),
            NodeCrypto.createHash('sha3-256').update(text).digest('hex'),
        );
    }
});
