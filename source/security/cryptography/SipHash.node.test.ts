// Dependencies - Node
import * as NodeAssert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Nexus
import { byteView, hexToBytes } from '@nexus/source/encoding/ByteEncoding';
import { sipHash24 } from '@nexus/source/security/cryptography/SipHash';

// Dependencies - Local Components
import sipHashVectors from './fixtures/SipHashReferenceVectors.json' with { type: 'json' };

/*
 * SipHashReferenceVectors.json is `vectors_sip64` from the reference implementation's vectors.h at
 * https://github.com/veorq/SipHash/blob/32d067603b93b47828700880649198e0bfbbcffa/vectors.h, built the way
 * its test.c builds them: the key is the bytes 00 to 0f, and message i is the i bytes 00 to i - 1. The
 * 64 messages cover every leftover length from 0 to 7 bytes, eight times over, and up to seven whole words.
 */
void test('all 64 SipHash-2-4 outputs from the reference implementation', function() {
    NodeAssert.equal(sipHashVectors.outputs.length, 64);
    const key = hexToBytes(sipHashVectors.key);
    const message = Uint8Array.from({ length: 64 }, (unused, index) => index);
    sipHashVectors.outputs.forEach(function(output, length) {
        const expected = byteView(hexToBytes(output)).getBigUint64(0, true);
        NodeAssert.equal(sipHash24(key, message.subarray(0, length)), expected, `${length} bytes`);
    });
});

void test("the paper's appendix A example: a 15-byte message under the key 00 to 0f", function() {
    // Aumasson and Bernstein, "SipHash: a fast short-input PRF", appendix A, which prints the result as a number.
    const key = Uint8Array.from({ length: 16 }, (unused, index) => index);
    const message = Uint8Array.from({ length: 15 }, (unused, index) => index);
    NodeAssert.equal(sipHash24(key, message), 0xa129ca6149be45e5n);
});

void test('a key that is not 16 bytes is refused', function() {
    NodeAssert.throws(() => sipHash24(new Uint8Array(15), new Uint8Array(0)), RangeError);
    NodeAssert.throws(() => sipHash24(new Uint8Array(17), new Uint8Array(0)), RangeError);
});
