// Dependencies - Nexus
import { bech32ConvertBits, bech32Decode, bech32Encode } from '@nexus/source/encoding/Bech32';
import { Assert } from '@nexus/source/errors/Assert';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import vectors from './tests/Bech32TestVectors.json' with { type: 'json' };

/*
 * Bech32TestVectors.json holds the "Test vectors" sections of `BIP-173` (Bech32) and `BIP-350` (Bech32m) at
 * bitcoin/bips commit b34d9f751791d4feb22feff4f2ed00bcac83961b, extracted from the mediawiki source with
 * each string kept exactly, including the control and high characters the invalid lists name by code
 * (0x20, 0x7F, 0x80, 0xFF). The segwit address vectors are tested with the Bitcoin address code, which
 * holds the witness version and program rules.
 */

Test.case('every valid Bech32 string decodes as Bech32 and re-encodes to its lowercase form', function() {
    for(const text of vectors.bech32.valid) {
        const decoded = Assert.exists(bech32Decode(text), text);
        Assert.equal(decoded.variant, 'Bech32', text);
        Assert.equal(bech32Encode(decoded.humanReadablePart, [...decoded.words], 'Bech32'), text.toLowerCase());
    }
});

Test.case('every valid Bech32m string decodes as Bech32m and re-encodes to its lowercase form', function() {
    for(const text of vectors.bech32m.valid) {
        const decoded = Assert.exists(bech32Decode(text), text);
        Assert.equal(decoded.variant, 'Bech32m', text);
        Assert.equal(bech32Encode(decoded.humanReadablePart, [...decoded.words], 'Bech32m'), text.toLowerCase());
    }
});

Test.case('every invalid string in either list is refused', function() {
    for(const { string, reason } of [...vectors.bech32.invalid, ...vectors.bech32m.invalid]) {
        Assert.equal(bech32Decode(string), null, `${encodeJson(string)}: ${reason}`);
    }
});

Test.case('a valid string with one character changed is refused', function() {
    for(const text of [...vectors.bech32.valid, ...vectors.bech32m.valid]) {
        const lower = text.toLowerCase();
        const last = lower.length - 1;
        const altered = lower.slice(0, last) + (lower.charAt(last) === 'q' ? 'p' : 'q');
        Assert.equal(bech32Decode(altered), null, altered);
    }
});

Test.case('bytes and 5-bit words convert both ways, and bad padding is refused', function() {
    const bytes = [0x75, 0x1e, 0x76, 0xe8, 0x19, 0x91, 0x96, 0xd4, 0x54, 0x94];
    const words = Assert.exists(bech32ConvertBits(bytes, 8, 5, true));
    Assert.equal(bech32ConvertBits(words, 5, 8, false), bytes);
    // One 5-bit word holds no whole byte, and its leftover bits are not zero.
    Assert.equal(bech32ConvertBits([1], 5, 8, false), null);
    Assert.equal(bech32ConvertBits([32], 5, 8, false), null);
});
