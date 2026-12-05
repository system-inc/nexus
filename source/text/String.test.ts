// Dependencies - Nexus
import {
    pluralize,
    joinStrings,
    hashString,
    containsWhitespace,
    isAlphanumericWithHyphens,
    camelCaseToKebabCase,
    lowercaseFirstCharacter,
    titleCase,
    toScreamingSnakeCase,
    uppercaseFirstCharacter,
    sanitizeUserText,
    editDistance,
} from '@nexus/source/text/String';

describe('pluralize', function() {
    /*
     * Zero is the case this exists for. Four hand-rolled sites in the tree used
     * `count > 1 ? 's' : ''` and rendered "0 Day", which is not English.
     */
    it('pluralizes zero', function() {
        expect(pluralize(0, 'day')).toBe('0 days');
    });

    it('keeps one singular', function() {
        expect(pluralize(1, 'day')).toBe('1 day');
    });

    it('pluralizes anything above one', function() {
        expect(pluralize(2, 'day')).toBe('2 days');
        expect(pluralize(99, 'order')).toBe('99 orders');
    });

    it('takes an explicit plural for an irregular noun', function() {
        expect(pluralize(2, 'entry', 'entries')).toBe('2 entries');
        expect(pluralize(1, 'entry', 'entries')).toBe('1 entry');
    });

    it('pluralizes a negative count, which is not one', function() {
        expect(pluralize(-1, 'day')).toBe('-1 days');
    });
});

describe('Utilities', function() {
    describe('hashString', function() {
        test('should generate consistent hash for same input', function() {
            const input = 'test string';
            const hash1 = hashString(input);
            const hash2 = hashString(input);
            expect(hash1).toBe(hash2);
        });

        test('should generate different hashes for different inputs', function() {
            const hash1 = hashString('hello');
            const hash2 = hashString('world');
            expect(hash1).not.toBe(hash2);
        });

        test('should return 0 for empty string', function() {
            expect(hashString('')).toBe(0);
        });

        test('should generate numeric hash', function() {
            const hash = hashString('test');
            expect(typeof hash).toBe('number');
        });
    });

    describe('joinStrings', function() {
        test('should concatenate strings with default joiner', function() {
            expect(joinStrings(['hello', 'world'])).toBe('hello, world');
            expect(joinStrings(['a', 'b', 'c'])).toBe('a, b, c');
        });

        test('should concatenate strings with custom joiner', function() {
            expect(joinStrings(['hello', 'world'], ' - ')).toBe('hello - world');
            expect(joinStrings(['a', 'b', 'c'], '|')).toBe('a|b|c');
        });

        test('should handle empty or undefined arrays', function() {
            expect(joinStrings([])).toBe('');
            expect(joinStrings(undefined)).toBe('');
        });

        test('should handle single element array', function() {
            expect(joinStrings(['single'])).toBe('single');
        });

        test('should work with readonly arrays', function() {
            const readonlyArray: readonly string[] = ['readonly', 'array'];
            expect(joinStrings(readonlyArray)).toBe('readonly, array');
        });
    });
});

describe('Validation', function() {
    describe('containsWhitespace', function() {
        test('should return true for strings containing whitespace', function() {
            expect(containsWhitespace('hello world')).toBe(true);
            expect(containsWhitespace('a b')).toBe(true);
            expect(containsWhitespace(' leading')).toBe(true);
            expect(containsWhitespace('trailing ')).toBe(true);
            expect(containsWhitespace('middle space')).toBe(true);
        });

        test('should return true for strings with tabs and newlines', function() {
            expect(containsWhitespace('hello\tworld')).toBe(true);
            expect(containsWhitespace('hello\nworld')).toBe(true);
            expect(containsWhitespace('hello\r\nworld')).toBe(true);
        });

        test('should return false for strings without whitespace', function() {
            expect(containsWhitespace('hello')).toBe(false);
            expect(containsWhitespace('helloworld')).toBe(false);
            expect(containsWhitespace('123456')).toBe(false);
            expect(containsWhitespace('')).toBe(false);
        });
    });

    describe('isAlphanumericWithHyphens', function() {
        test('should return true for valid alphanumeric strings with hyphens and dots', function() {
            expect(isAlphanumericWithHyphens('hello-world')).toBe(true);
            expect(isAlphanumericWithHyphens('test123')).toBe(true);
            expect(isAlphanumericWithHyphens('ABC-123-xyz')).toBe(true);
            expect(isAlphanumericWithHyphens('simple')).toBe(true);
            expect(isAlphanumericWithHyphens('123')).toBe(true);
            expect(isAlphanumericWithHyphens('hello.world')).toBe(true);
            expect(isAlphanumericWithHyphens('www.google.com')).toBe(true);
        });

        test('should return false for strings with invalid characters', function() {
            expect(isAlphanumericWithHyphens('hello world')).toBe(false);
            expect(isAlphanumericWithHyphens('hello_world')).toBe(false);
            expect(isAlphanumericWithHyphens('hello@world')).toBe(false);
            expect(isAlphanumericWithHyphens('')).toBe(false);
        });
    });
});

describe('CaseConversion', function() {
    describe('lowercaseFirstCharacter', function() {
        test('should lowercase the first letter of a string', function() {
            expect(lowercaseFirstCharacter('Hello')).toBe('hello');
            expect(lowercaseFirstCharacter('WORLD')).toBe('wORLD');
            expect(lowercaseFirstCharacter('JavaScript')).toBe('javaScript');
        });

        test('should handle empty string', function() {
            expect(lowercaseFirstCharacter('')).toBe('');
        });

        test('should handle single character strings', function() {
            expect(lowercaseFirstCharacter('A')).toBe('a');
            expect(lowercaseFirstCharacter('z')).toBe('z');
        });

        test('should handle strings with numbers and special characters', function() {
            expect(lowercaseFirstCharacter('123abc')).toBe('123abc');
            expect(lowercaseFirstCharacter('!Hello')).toBe('!Hello');
        });
    });

    describe('uppercaseFirstCharacter', function() {
        test('should uppercase the first letter and leave the rest alone', function() {
            expect(uppercaseFirstCharacter('hello')).toBe('Hello');
            expect(uppercaseFirstCharacter('hello world')).toBe('Hello world');
        });

        test('should preserve capitals inside the string', function() {
            /*
             * The property the email template lookup depends on. A contact list identifier is a
             * camelCase slug and the template registry is keyed in PascalCase, so `earlyAccess` has
             * to arrive as `EarlyAccess`. A helper that lowercased the tail would produce
             * `Earlyaccess`, and `templates[...]` returns undefined rather than throwing, so the
             * confirmation email would simply stop sending with nothing to read in a log.
             */
            expect(uppercaseFirstCharacter('earlyAccess')).toBe('EarlyAccess');
            expect(uppercaseFirstCharacter('research')).toBe('Research');
            expect(uppercaseFirstCharacter('CodieSanchez2025')).toBe('CodieSanchez2025');
        });

        test('should handle empty and single-character input', function() {
            expect(uppercaseFirstCharacter('')).toBe('');
            expect(uppercaseFirstCharacter('a')).toBe('A');
            expect(uppercaseFirstCharacter('A')).toBe('A');
        });
    });

    describe('titleCase', function() {
        test('should lowercase small words and uppercase known acronyms', function() {
            expect(titleCase('state of the art')).toBe('State of the Art');
            expect(titleCase('user id')).toBe('User ID');
            expect(titleCase('api url')).toBe('API URL');
        });

        test('should render a dash as a visible separator', function() {
            // The display shape: `hygge-customers` reads as a list name rather than a slug.
            expect(titleCase('hygge-customers')).toBe('Hygge - Customers');
        });

        test('should normalize casing rather than preserve it', function() {
            /*
             * The reason this is the display helper and not the identifier helper: it lowercases
             * the tail of every word, so an internal capital does not survive.
             */
            expect(titleCase('earlyAccess')).toBe('Earlyaccess');
            expect(titleCase('UPPERCASE STRING')).toBe('Uppercase String');
        });

        test('should handle empty input', function() {
            expect(titleCase('')).toBe('');
        });
    });

    describe('camelCaseToKebabCase', function() {
        test('should convert camelCase to kebab-case', function() {
            expect(camelCaseToKebabCase('camelCase')).toBe('camel-case');
            expect(camelCaseToKebabCase('thisIsALongName')).toBe('this-is-a-long-name');
            expect(camelCaseToKebabCase('HTMLElement')).toBe('h-t-m-l-element');
        });

        test('should handle single words', function() {
            expect(camelCaseToKebabCase('hello')).toBe('hello');
            expect(camelCaseToKebabCase('HELLO')).toBe('h-e-l-l-o');
        });

        test('should handle empty string', function() {
            expect(camelCaseToKebabCase('')).toBe('');
        });

        test('should handle strings starting with uppercase', function() {
            expect(camelCaseToKebabCase('CamelCase')).toBe('camel-case');
        });
    });

    describe('toScreamingSnakeCase', function() {
        test('should convert camelCase to CAPS_AND_UNDERSCORES', function() {
            expect(toScreamingSnakeCase('camelCase')).toBe('CAMEL_CASE');
            expect(toScreamingSnakeCase('thisIsALongName')).toBe('THIS_IS_ALONG_NAME');
        });

        test('should convert space-separated strings', function() {
            expect(toScreamingSnakeCase('hello world')).toBe('HELLO_WORLD');
            expect(toScreamingSnakeCase('the quick brown fox')).toBe('THE_QUICK_BROWN_FOX');
        });

        test('should convert hyphen-separated strings', function() {
            expect(toScreamingSnakeCase('hello-world')).toBe('HELLO_WORLD');
            expect(toScreamingSnakeCase('kebab-case-string')).toBe('KEBAB_CASE_STRING');
        });

        test('should handle mixed formats', function() {
            expect(toScreamingSnakeCase('camelCase with spaces')).toBe('CAMEL_CASE_WITH_SPACES');
            expect(toScreamingSnakeCase('mixedFormat-withHyphens andSpaces')).toBe(
                'MIXED_FORMAT_WITH_HYPHENS_AND_SPACES',
            );
        });

        test('should handle empty string', function() {
            expect(toScreamingSnakeCase('')).toBe('');
        });

        test('should handle single words', function() {
            expect(toScreamingSnakeCase('hello')).toBe('HELLO');
        });
    });
});

// Named Unicode constants built from code points so source stays readable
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

describe('sanitizeUserText', function() {
    describe('null and empty handling', function() {
        test('returns null for null input', function() {
            expect(sanitizeUserText(null)).toBe(null);
        });

        test('returns null for empty string', function() {
            expect(sanitizeUserText('')).toBe(null);
        });

        test('returns null for whitespace-only string', function() {
            expect(sanitizeUserText('   \t\n  ')).toBe(null);
        });
    });

    describe('clean input passthrough', function() {
        test('leaves normal text untouched', function() {
            expect(sanitizeUserText('Happy birthday!')).toBe('Happy birthday!');
        });

        test('preserves multi-line content with LF', function() {
            expect(sanitizeUserText('line one\nline two')).toBe('line one\nline two');
        });

        test('preserves tabs', function() {
            expect(sanitizeUserText('col1\tcol2')).toBe('col1\tcol2');
        });

        test('is idempotent on already-clean input', function() {
            const clean = 'Enjoy the gift!\nLove,\nBill';
            expect(sanitizeUserText(sanitizeUserText(clean))).toBe(clean);
        });
    });

    describe('CRLF normalization', function() {
        test('converts CRLF to LF', function() {
            expect(sanitizeUserText('line1\r\nline2')).toBe('line1\nline2');
        });

        test('converts standalone CR to LF', function() {
            expect(sanitizeUserText('line1\rline2')).toBe('line1\nline2');
        });

        test('handles mixed CRLF and LF', function() {
            expect(sanitizeUserText('a\r\nb\nc\rd')).toBe('a\nb\nc\nd');
        });
    });

    describe('ASCII control character stripping', function() {
        test('strips NUL byte', function() {
            expect(sanitizeUserText('hi\x00world')).toBe('hiworld');
        });

        test('strips ANSI escape sequence introducer', function() {
            expect(sanitizeUserText('msg\x1B[31mred')).toBe('msg[31mred');
        });

        test('strips DEL (0x7F)', function() {
            expect(sanitizeUserText('hi\x7Fworld')).toBe('hiworld');
        });

        test('strips BEL (0x07)', function() {
            expect(sanitizeUserText('alert\x07here')).toBe('alerthere');
        });

        test('preserves TAB (0x09) and LF (0x0A)', function() {
            expect(sanitizeUserText('a\tb\nc')).toBe('a\tb\nc');
        });
    });

    describe('Unicode bidi / format character stripping', function() {
        test('strips RTL override (U+202E)', function() {
            // Classic "filename spoof" character.
            expect(sanitizeUserText(`normal${bidiRlo}evil`)).toBe('normalevil');
        });

        test('strips LRE (U+202A) and PDF (U+202C)', function() {
            expect(sanitizeUserText(`a${bidiLre}b${bidiPdf}c`)).toBe('abc');
        });

        test('strips isolate controls (U+2066–U+2069)', function() {
            expect(sanitizeUserText(`a${isolateLri}b${isolateRli}c${isolateFsi}d${isolatePdi}e`)).toBe('abcde');
        });

        test('strips zero-width space (U+200B)', function() {
            expect(sanitizeUserText(`hello${zeroWidthSpace}world`)).toBe('helloworld');
        });

        test('strips LRM/RLM (U+200E, U+200F)', function() {
            expect(sanitizeUserText(`a${lrm}b${rlm}c`)).toBe('abc');
        });

        test('strips BOM (U+FEFF)', function() {
            expect(sanitizeUserText(`${bom}header`)).toBe('header');
        });
    });

    describe('whitespace trimming', function() {
        test('trims outer whitespace', function() {
            expect(sanitizeUserText('   hello   ')).toBe('hello');
        });

        test('trims trailing whitespace on each line', function() {
            expect(sanitizeUserText('line1   \nline2\t\nline3')).toBe('line1\nline2\nline3');
        });

        test('preserves leading whitespace mid-content (e.g. indented paragraphs)', function() {
            expect(sanitizeUserText('line1\n    line2')).toBe('line1\n    line2');
        });
    });

    describe('unicode preservation (legitimate content)', function() {
        test('preserves non-ASCII letters (CJK, accents, emoji)', function() {
            expect(sanitizeUserText('生日快乐 🎉 café')).toBe('生日快乐 🎉 café');
        });

        test('preserves punctuation and symbols', function() {
            expect(sanitizeUserText('Wow — "amazing" gift!')).toBe('Wow — "amazing" gift!');
        });
    });

    describe('combined threats', function() {
        test('strips a classic multi-vector payload', function() {
            // Invisible BOM + RTL override + CRLF + NUL. Header-injection
            // prevention is the email-worker's job; this helper just makes
            // sure the residue is body-safe text.
            const attack = `${bom}Happy birthday${bidiRlo}\r\nBcc: attacker@evil.com\x00`;
            expect(sanitizeUserText(attack)).toBe('Happy birthday\nBcc: attacker@evil.com');
        });
    });
});

describe('editDistance', function() {
    it('counts nothing between equal strings, and every character against an empty one', function() {
        expect(editDistance('record', 'record')).toBe(0);
        expect(editDistance('', 'note')).toBe(4);
        expect(editDistance('note', '')).toBe(4);
    });

    it('counts one for a character added, removed or replaced', function() {
        expect(editDistance('dryrun', 'dry-run')).toBe(1);
        expect(editDistance('dry-run', 'dryrun')).toBe(1);
        expect(editDistance('json', 'jsan')).toBe(1);
    });

    it('counts two swapped neighbors as one edit', function() {
        expect(editDistance('recrod', 'record')).toBe(1);
        expect(editDistance('ab', 'ba')).toBe(1);
    });

    it('counts unlike strings by every edit between them', function() {
        expect(editDistance('fast', 'note')).toBe(4);
        expect(editDistance('kitten', 'sitting')).toBe(3);
    });
});
