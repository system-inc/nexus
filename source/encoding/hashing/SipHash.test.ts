// Dependencies - Nexus
import { byteView, hexToBytes } from '@nexus/source/encoding/ByteEncoding';
import { sipHash24 } from '@nexus/source/encoding/hashing/SipHash';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import sipHashVectors from './tests/SipHashReferenceVectors.json' with { type: 'json' };

/*
 * SipHashReferenceVectors.json is `vectors_sip64` from the reference implementation's vectors.h at
 * https://github.com/veorq/SipHash/blob/32d067603b93b47828700880649198e0bfbbcffa/vectors.h, built the way
 * its test.c builds them: the key is the bytes 00 to 0f, and message i is the i bytes 00 to i - 1. The
 * 64 messages cover every leftover length from 0 to 7 bytes, eight times over, and up to seven whole words.
 */
Test.case('all 64 SipHash-2-4 outputs from the reference implementation', function() {
    Assert.count(sipHashVectors.outputs, 64);
    const key = hexToBytes(sipHashVectors.key);
    const message = Uint8Array.from({ length: 64 }, (unused, index) => index);
    sipHashVectors.outputs.forEach(function(output, length) {
        const expected = byteView(hexToBytes(output)).getBigUint64(0, true);
        Assert.equal(sipHash24(key, message.subarray(0, length)), expected, `${length} bytes`);
    });
});

Test.case("the paper's appendix A example: a 15-byte message under the key 00 to 0f", function() {
    // Aumasson and Bernstein, "SipHash: a fast short-input PRF", appendix A, which prints the result as a number.
    const key = Uint8Array.from({ length: 16 }, (unused, index) => index);
    const message = Uint8Array.from({ length: 15 }, (unused, index) => index);
    Assert.equal(sipHash24(key, message), 0xa129ca6149be45e5n);
});

Test.case('a key that is not 16 bytes is refused', function() {
    Assert.throws(() => sipHash24(new Uint8Array(15), new Uint8Array(0)), { name: 'RangeError' });
    Assert.throws(() => sipHash24(new Uint8Array(17), new Uint8Array(0)), { name: 'RangeError' });
});
