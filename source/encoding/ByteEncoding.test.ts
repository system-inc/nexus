// Dependencies - Nexus
import {
    base64ToBytes,
    base64UrlToBytes,
    canonicalBase64UrlToBytes,
    base64UrlToUtf8,
    bytesToBase64,
    bytesToBase64Url,
    utf8ToBytes,
} from '@nexus/source/encoding/ByteEncoding';
import { parseJson } from '@nexus/source/structured-text/json/Json';

describe('base64url', function() {
    // The URL-safe alphabet swaps + for - and / for _. 0xFB 0xFF encodes to
    // "+/8" in standard base64, which exercises both substitutions at once.
    const bytesWithBothSubstitutions = new Uint8Array([0xfb, 0xff, 0x00]);

    it('round-trips bytes through the URL-safe alphabet', function() {
        const encoded = bytesToBase64Url(bytesWithBothSubstitutions);
        expect(encoded).not.toContain('+');
        expect(encoded).not.toContain('/');
        expect(Array.from(base64UrlToBytes(encoded))).toEqual([0xfb, 0xff, 0x00]);
    });

    it('encodes without padding', function() {
        expect(bytesToBase64Url(utf8ToBytes('a'))).not.toContain('=');
        expect(bytesToBase64Url(utf8ToBytes('ab'))).not.toContain('=');
    });

    it('decodes unpadded input of every remainder length', function() {
        for(const text of ['a', 'ab', 'abc', 'abcd']) {
            expect(base64UrlToUtf8(bytesToBase64Url(utf8ToBytes(text)))).toBe(text);
        }
    });

    it('decodes input that still carries padding', function() {
        // "YQ==" is the padded standard encoding of "a".
        expect(base64UrlToUtf8('YQ==')).toBe('a');
    });

    it('reads a JWT header segment', function() {
        // The base64url of {"alg":"ES256","x5c":["one"]} with no padding.
        const header = bytesToBase64Url(utf8ToBytes('{"alg":"ES256","x5c":["one"]}'));
        expect(parseJson(base64UrlToUtf8(header), 'JWT header segment')).toEqual({
            outcome: 'Parsed',
            value: { alg: 'ES256', x5c: ['one'] },
        });
    });

    it('decodes multi-byte UTF-8', function() {
        const text = 'héllo 💜';
        expect(base64UrlToUtf8(bytesToBase64Url(utf8ToBytes(text)))).toBe(text);
    });

    // A length that is 1 more than a multiple of 4 cannot be produced by any
    // base64 encoding, so it is truncated rather than merely unpadded.
    it('rejects a length base64 cannot produce', function() {
        expect(() => base64UrlToBytes('YQAAA'.slice(0, 5))).toThrow();
    });
});

describe('base64', function() {
    // Larger than the chunk the encoder builds its binary string in, and not a multiple of it, so
    // the join across chunk boundaries and the short last chunk are both exercised.
    const largeBytes = new Uint8Array(0x8000 * 2 + 7).map(function(_byte, index) {
        return (index * 31) & 0xff;
    });

    it('encodes input spanning several chunks the same as one byte at a time', function() {
        let binary = '';
        for(const byte of largeBytes) {
            binary += String.fromCharCode(byte);
        }
        expect(bytesToBase64(largeBytes)).toBe(btoa(binary));
    });

    it('round-trips through base64ToBytes', function() {
        expect(Array.from(base64ToBytes(bytesToBase64(largeBytes)))).toEqual(Array.from(largeBytes));
        expect(bytesToBase64(new Uint8Array(0))).toBe('');
    });
});

describe('canonicalBase64UrlToBytes', function() {
    it('decodes exactly what bytesToBase64Url writes, at every length', function() {
        for(let length = 0; length <= 6; length++) {
            const bytes = new Uint8Array(length);
            for(let index = 0; index < length; index++) bytes[index] = (index * 37 + 251) % 256;
            const encoded = bytesToBase64Url(bytes);
            expect(Array.from(canonicalBase64UrlToBytes(encoded) ?? [-1])).toEqual(Array.from(bytes));
        }
    });

    it('refuses a nonzero unused bit, so one byte has one spelling', function() {
        expect(Array.from(canonicalBase64UrlToBytes('AA') ?? [-1])).toEqual([0]);
        expect(canonicalBase64UrlToBytes('AB')).toBeNull();
        // Two characters leave four unused bits, so a set bit above the lowest two is refused too.
        expect(canonicalBase64UrlToBytes('AE')).toBeNull();
        // Three characters leave two unused bits.
        expect(Array.from(canonicalBase64UrlToBytes('AAA') ?? [-1])).toEqual([0, 0]);
        expect(canonicalBase64UrlToBytes('AAB')).toBeNull();
        // The lenient decoder reads both spellings as the same byte, which is the gap this closes.
        expect(Array.from(base64UrlToBytes('AB'))).toEqual([0]);
    });

    it('refuses padding, characters outside the URL-safe alphabet, and a length base64 cannot produce', function() {
        expect(canonicalBase64UrlToBytes('AA==')).toBeNull();
        expect(canonicalBase64UrlToBytes('A*')).toBeNull();
        expect(canonicalBase64UrlToBytes('+/8')).toBeNull();
        expect(canonicalBase64UrlToBytes('AA A')).toBeNull();
        expect(canonicalBase64UrlToBytes('AAAAA')).toBeNull();
    });
});
