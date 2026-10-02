// Dependencies - Nexus
import {
    base64ToBytes,
    base64UrlToBytes,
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
