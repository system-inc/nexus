// Dependencies - Nexus
import { base64UrlToBytes, base64UrlToUtf8, bytesToBase64Url, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';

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
        expect(JSON.parse(base64UrlToUtf8(header))).toEqual({
            alg: 'ES256',
            x5c: ['one'],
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
