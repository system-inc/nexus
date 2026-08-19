// Named Unicode constants built from code points so source stays readable

import { sanitizeUserText } from '@nexus/source/text/String';

// and lint-friendly. These are the characters the sanitizer should strip.
const bidiRlo = String.fromCharCode(0x202e); // Right-to-left override
const bidiLre = String.fromCharCode(0x202a); // Left-to-right embedding
const bidiPdf = String.fromCharCode(0x202c); // Pop directional formatting
const isolateLri = String.fromCharCode(0x2066);
const isolateRli = String.fromCharCode(0x2067);
const isolateFsi = String.fromCharCode(0x2068);
const isolatePdi = String.fromCharCode(0x2069);
const zeroWidthSpace = String.fromCharCode(0x200b);
const lrm = String.fromCharCode(0x200e);
const rlm = String.fromCharCode(0x200f);
const bom = String.fromCharCode(0xfeff);

describe('sanitizeUserText', function () {
    describe('null and empty handling', function () {
        test('returns null for null input', function () {
            expect(sanitizeUserText(null)).toBe(null);
        });

        test('returns null for empty string', function () {
            expect(sanitizeUserText('')).toBe(null);
        });

        test('returns null for whitespace-only string', function () {
            expect(sanitizeUserText('   \t\n  ')).toBe(null);
        });
    });

    describe('clean input passthrough', function () {
        test('leaves normal text untouched', function () {
            expect(sanitizeUserText('Happy birthday!')).toBe('Happy birthday!');
        });

        test('preserves multi-line content with LF', function () {
            expect(sanitizeUserText('line one\nline two')).toBe('line one\nline two');
        });

        test('preserves tabs', function () {
            expect(sanitizeUserText('col1\tcol2')).toBe('col1\tcol2');
        });

        test('is idempotent on already-clean input', function () {
            const clean = 'Enjoy the gift!\nLove,\nBill';
            expect(sanitizeUserText(sanitizeUserText(clean))).toBe(clean);
        });
    });

    describe('CRLF normalization', function () {
        test('converts CRLF to LF', function () {
            expect(sanitizeUserText('line1\r\nline2')).toBe('line1\nline2');
        });

        test('converts standalone CR to LF', function () {
            expect(sanitizeUserText('line1\rline2')).toBe('line1\nline2');
        });

        test('handles mixed CRLF and LF', function () {
            expect(sanitizeUserText('a\r\nb\nc\rd')).toBe('a\nb\nc\nd');
        });
    });

    describe('ASCII control character stripping', function () {
        test('strips NUL byte', function () {
            expect(sanitizeUserText('hi\x00world')).toBe('hiworld');
        });

        test('strips ANSI escape sequence introducer', function () {
            expect(sanitizeUserText('msg\x1B[31mred')).toBe('msg[31mred');
        });

        test('strips DEL (0x7F)', function () {
            expect(sanitizeUserText('hi\x7Fworld')).toBe('hiworld');
        });

        test('strips BEL (0x07)', function () {
            expect(sanitizeUserText('alert\x07here')).toBe('alerthere');
        });

        test('preserves TAB (0x09) and LF (0x0A)', function () {
            expect(sanitizeUserText('a\tb\nc')).toBe('a\tb\nc');
        });
    });

    describe('Unicode bidi / format character stripping', function () {
        test('strips RTL override (U+202E)', function () {
            // Classic "filename spoof" character.
            expect(sanitizeUserText(`normal${bidiRlo}evil`)).toBe('normalevil');
        });

        test('strips LRE (U+202A) and PDF (U+202C)', function () {
            expect(sanitizeUserText(`a${bidiLre}b${bidiPdf}c`)).toBe('abc');
        });

        test('strips isolate controls (U+2066–U+2069)', function () {
            expect(sanitizeUserText(`a${isolateLri}b${isolateRli}c${isolateFsi}d${isolatePdi}e`)).toBe('abcde');
        });

        test('strips zero-width space (U+200B)', function () {
            expect(sanitizeUserText(`hello${zeroWidthSpace}world`)).toBe('helloworld');
        });

        test('strips LRM/RLM (U+200E, U+200F)', function () {
            expect(sanitizeUserText(`a${lrm}b${rlm}c`)).toBe('abc');
        });

        test('strips BOM (U+FEFF)', function () {
            expect(sanitizeUserText(`${bom}header`)).toBe('header');
        });
    });

    describe('whitespace trimming', function () {
        test('trims outer whitespace', function () {
            expect(sanitizeUserText('   hello   ')).toBe('hello');
        });

        test('trims trailing whitespace on each line', function () {
            expect(sanitizeUserText('line1   \nline2\t\nline3')).toBe('line1\nline2\nline3');
        });

        test('preserves leading whitespace mid-content (e.g. indented paragraphs)', function () {
            expect(sanitizeUserText('line1\n    line2')).toBe('line1\n    line2');
        });
    });

    describe('unicode preservation (legitimate content)', function () {
        test('preserves non-ASCII letters (CJK, accents, emoji)', function () {
            expect(sanitizeUserText('生日快乐 🎉 café')).toBe('生日快乐 🎉 café');
        });

        test('preserves punctuation and symbols', function () {
            expect(sanitizeUserText('Wow — "amazing" gift!')).toBe('Wow — "amazing" gift!');
        });
    });

    describe('combined threats', function () {
        test('strips a classic multi-vector payload', function () {
            // Invisible BOM + RTL override + CRLF + NUL. Header-injection
            // prevention is the email-worker's job; this helper just makes
            // sure the residue is body-safe text.
            const attack = `${bom}Happy birthday${bidiRlo}\r\nBcc: attacker@evil.com\x00`;
            expect(sanitizeUserText(attack)).toBe('Happy birthday\nBcc: attacker@evil.com');
        });
    });
});
