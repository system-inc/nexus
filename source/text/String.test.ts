// Holds the code-point helpers to their rules: a count that sees a pair as one character, a text shortened within its
// bound and saying from how long, and a text made one line without losing a word.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import {
    camelCaseToKebabCase,
    codePointCount,
    compareCodePoints,
    editDistance,
    hashString,
    joinStrings,
    lowercaseFirstCharacter,
    oneLine,
    pluralize,
    sanitizeUserText,
    shortenToCodePoints,
    titleCase,
    toScreamingSnakeCase,
    uppercaseFirstCharacter,
} from '@nexus/source/text/String';

Test.group('codePointCount', function() {
    Test.case('a character past the Basic Multilingual Plane counts once', function() {
        Assert.equal(codePointCount(''), 0);
        Assert.equal(codePointCount('abc'), 3);
        Assert.equal(codePointCount('ab😀'), 3);
    });

    Test.case('a lone surrogate counts once', function() {
        Assert.equal(codePointCount('a\uD800b'), 3);
        Assert.equal(codePointCount('a\uDC00'), 2);
    });
});

// Code points order as UTF-8's bytes do, which is not UTF-16's: U+FFFF comes before an emoji, though its UTF-16 unit
// is larger than the emoji's first.
Test.group('compareCodePoints', function() {
    Test.case('a character past the Basic Multilingual Plane sorts after U+FFFF', function() {
        Assert.true(compareCodePoints('\u{FFFF}', '\u{1F600}') < 0, 'U+FFFF sorts before an emoji');
        Assert.true(compareCodePoints('\u{1F600}', '\u{FFFF}') > 0, 'an emoji sorts after U+FFFF');
        Assert.equal(['\u{1F600}', 'b', '\u{FFFF}'].sort(compareCodePoints), ['b', '\u{FFFF}', '\u{1F600}']);
    });

    Test.case('a prefix sorts first, and equal text is zero', function() {
        Assert.true(compareCodePoints('ab', 'abc') < 0, 'a prefix sorts first');
        Assert.true(compareCodePoints('abc', 'ab') > 0, 'a longer text sorts after its prefix');
        Assert.equal(compareCodePoints('same', 'same'), 0);
        Assert.equal(compareCodePoints('', ''), 0);
    });
});

// A text at its bound is kept whole; a longer one keeps its start and ends saying how long it was, the whole within
// the bound, counted in code points so a character past the Basic Multilingual Plane counts once.
Test.group('shortenToCodePoints', function() {
    Test.case('a text at its bound is kept whole', function() {
        Assert.equal(shortenToCodePoints('a'.repeat(400), 400), 'a'.repeat(400));
        Assert.equal(shortenToCodePoints('😀'.repeat(400), 400), '😀'.repeat(400));
    });

    Test.case('a text past its bound is cut with the marker', function() {
        const cut = shortenToCodePoints('a'.repeat(401), 400);
        Assert.equal(codePointCount(cut), 400);
        Assert.equal(cut, `${'a'.repeat(400 - ' [cut from 401 characters]'.length)} [cut from 401 characters]`);
    });

    Test.case('code points are counted, never halved', function() {
        const cut = shortenToCodePoints('😀'.repeat(5000), 4000);
        Assert.equal(codePointCount(cut), 4000);
        Assert.equal(cut.toWellFormed(), cut);
        Assert.equal(cut, `${'😀'.repeat(4000 - ' [cut from 5000 characters]'.length)} [cut from 5000 characters]`);
    });

    Test.case('whitespace is kept as it is', function() {
        Assert.equal(shortenToCodePoints('a\n  b\t', 400), 'a\n  b\t');
    });

    Test.case('a lone surrogate is replaced', function() {
        Assert.equal(shortenToCodePoints('a\uD800b', 400), 'a\uFFFDb');
    });
});

Test.group('oneLine', function() {
    Test.case('each run that breaks a line becomes one space', function() {
        Assert.equal(oneLine('first\r\n\tsecond\u2028third'), 'first second third');
    });

    Test.case('a run at either end is dropped, and spaces already there are kept', function() {
        Assert.equal(oneLine('\n\n  first  \u200B'), '  first  ');
    });

    Test.case('a text already one line is unchanged', function() {
        Assert.equal(oneLine('one line'), 'one line');
        Assert.equal(oneLine(''), '');
        Assert.equal(oneLine('\n\t'), '');
    });
});

Test.group('pluralize', function() {
    /*
     * Zero is the case this exists for. Four hand-rolled sites in the tree used
     * `count > 1 ? 's' : ''` and rendered "0 Day", which is not English.
     */
    Test.case('pluralizes zero', function() {
        Assert.equal(pluralize(0, 'day'), '0 days');
    });

    Test.case('keeps one singular', function() {
        Assert.equal(pluralize(1, 'day'), '1 day');
    });

    Test.case('pluralizes anything above one', function() {
        Assert.equal(pluralize(2, 'day'), '2 days');
        Assert.equal(pluralize(99, 'order'), '99 orders');
    });

    Test.case('takes an explicit plural for an irregular noun', function() {
        Assert.equal(pluralize(2, 'entry', 'entries'), '2 entries');
        Assert.equal(pluralize(1, 'entry', 'entries'), '1 entry');
    });

    Test.case('pluralizes a negative count, which is not one', function() {
        Assert.equal(pluralize(-1, 'day'), '-1 days');
    });
});

Test.group('Utilities', function() {
    Test.group('hashString', function() {
        Test.case('generates consistent hash for same input', function() {
            const input = 'test string';
            const hash1 = hashString(input);
            const hash2 = hashString(input);
            Assert.equal(hash1, hash2);
        });

        Test.case('generates different hashes for different inputs', function() {
            const hash1 = hashString('hello');
            const hash2 = hashString('world');
            Assert.notSame(hash1, hash2);
        });

        Test.case('returns 0 for empty string', function() {
            Assert.equal(hashString(''), 0);
        });

        Test.case('generates numeric hash', function() {
            const hash = hashString('test');
            Assert.equal(typeof hash, 'number');
        });
    });

    Test.group('joinStrings', function() {
        Test.case('concatenates strings with default joiner', function() {
            Assert.equal(joinStrings(['hello', 'world']), 'hello, world');
            Assert.equal(joinStrings(['a', 'b', 'c']), 'a, b, c');
        });

        Test.case('concatenates strings with custom joiner', function() {
            Assert.equal(joinStrings(['hello', 'world'], ' - '), 'hello - world');
            Assert.equal(joinStrings(['a', 'b', 'c'], '|'), 'a|b|c');
        });

        Test.case('handles empty or undefined arrays', function() {
            Assert.equal(joinStrings([]), '');
            Assert.equal(joinStrings(undefined), '');
        });

        Test.case('handles single element array', function() {
            Assert.equal(joinStrings(['single']), 'single');
        });

        Test.case('works with readonly arrays', function() {
            const readonlyArray: readonly string[] = ['readonly', 'array'];
            Assert.equal(joinStrings(readonlyArray), 'readonly, array');
        });
    });
});

Test.group('CaseConversion', function() {
    Test.group('lowercaseFirstCharacter', function() {
        Test.case('lowercases the first letter of a string', function() {
            Assert.equal(lowercaseFirstCharacter('Hello'), 'hello');
            Assert.equal(lowercaseFirstCharacter('WORLD'), 'wORLD');
            Assert.equal(lowercaseFirstCharacter('JavaScript'), 'javaScript');
        });

        Test.case('handles empty string', function() {
            Assert.equal(lowercaseFirstCharacter(''), '');
        });

        Test.case('handles single character strings', function() {
            Assert.equal(lowercaseFirstCharacter('A'), 'a');
            Assert.equal(lowercaseFirstCharacter('z'), 'z');
        });

        Test.case('handles strings with numbers and special characters', function() {
            Assert.equal(lowercaseFirstCharacter('123abc'), '123abc');
            Assert.equal(lowercaseFirstCharacter('!Hello'), '!Hello');
        });
    });

    Test.group('uppercaseFirstCharacter', function() {
        Test.case('uppercases the first letter and leaves the rest alone', function() {
            Assert.equal(uppercaseFirstCharacter('hello'), 'Hello');
            Assert.equal(uppercaseFirstCharacter('hello world'), 'Hello world');
        });

        Test.case('preserves capitals inside the string', function() {
            /*
             * The property the email template lookup depends on. A contact list identifier is a
             * camelCase slug and the template registry is keyed in PascalCase, so `earlyAccess` has
             * to arrive as `EarlyAccess`. A helper that lowercased the tail would produce
             * `Earlyaccess`, and `templates[...]` returns undefined rather than throwing, so the
             * confirmation email would simply stop sending with nothing to read in a log.
             */
            Assert.equal(uppercaseFirstCharacter('earlyAccess'), 'EarlyAccess');
            Assert.equal(uppercaseFirstCharacter('research'), 'Research');
            Assert.equal(uppercaseFirstCharacter('CodieSanchez2025'), 'CodieSanchez2025');
        });

        Test.case('handles empty and single-character input', function() {
            Assert.equal(uppercaseFirstCharacter(''), '');
            Assert.equal(uppercaseFirstCharacter('a'), 'A');
            Assert.equal(uppercaseFirstCharacter('A'), 'A');
        });
    });

    Test.group('titleCase', function() {
        Test.case('lowercases small words and uppercases known acronyms', function() {
            Assert.equal(titleCase('state of the art'), 'State of the Art');
            Assert.equal(titleCase('user id'), 'User ID');
            Assert.equal(titleCase('api url'), 'API URL');
        });

        Test.case('renders a dash as a visible separator', function() {
            // The display shape: `hygge-customers` reads as a list name rather than a slug.
            Assert.equal(titleCase('hygge-customers'), 'Hygge - Customers');
        });

        Test.case('normalizes casing rather than preserve it', function() {
            /*
             * The reason this is the display helper and not the identifier helper: it lowercases
             * the tail of every word, so an internal capital does not survive.
             */
            Assert.equal(titleCase('earlyAccess'), 'Earlyaccess');
            Assert.equal(titleCase('UPPERCASE STRING'), 'Uppercase String');
        });

        Test.case('handles empty input', function() {
            Assert.equal(titleCase(''), '');
        });
    });

    Test.group('camelCaseToKebabCase', function() {
        Test.case('converts camelCase to kebab-case', function() {
            Assert.equal(camelCaseToKebabCase('camelCase'), 'camel-case');
            Assert.equal(camelCaseToKebabCase('thisIsALongName'), 'this-is-a-long-name');
            Assert.equal(camelCaseToKebabCase('HTMLElement'), 'h-t-m-l-element');
        });

        Test.case('handles single words', function() {
            Assert.equal(camelCaseToKebabCase('hello'), 'hello');
            Assert.equal(camelCaseToKebabCase('HELLO'), 'h-e-l-l-o');
        });

        Test.case('handles empty string', function() {
            Assert.equal(camelCaseToKebabCase(''), '');
        });

        Test.case('handles strings starting with uppercase', function() {
            Assert.equal(camelCaseToKebabCase('CamelCase'), 'camel-case');
        });
    });

    Test.group('toScreamingSnakeCase', function() {
        Test.case('converts camelCase to CAPS_AND_UNDERSCORES', function() {
            Assert.equal(toScreamingSnakeCase('camelCase'), 'CAMEL_CASE');
            Assert.equal(toScreamingSnakeCase('thisIsALongName'), 'THIS_IS_ALONG_NAME');
        });

        Test.case('converts space-separated strings', function() {
            Assert.equal(toScreamingSnakeCase('hello world'), 'HELLO_WORLD');
            Assert.equal(toScreamingSnakeCase('the quick brown fox'), 'THE_QUICK_BROWN_FOX');
        });

        Test.case('converts hyphen-separated strings', function() {
            Assert.equal(toScreamingSnakeCase('hello-world'), 'HELLO_WORLD');
            Assert.equal(toScreamingSnakeCase('kebab-case-string'), 'KEBAB_CASE_STRING');
        });

        Test.case('handles mixed formats', function() {
            Assert.equal(toScreamingSnakeCase('camelCase with spaces'), 'CAMEL_CASE_WITH_SPACES');
            Assert.equal(
                toScreamingSnakeCase('mixedFormat-withHyphens andSpaces'),
                'MIXED_FORMAT_WITH_HYPHENS_AND_SPACES',
            );
        });

        Test.case('handles empty string', function() {
            Assert.equal(toScreamingSnakeCase(''), '');
        });

        Test.case('handles single words', function() {
            Assert.equal(toScreamingSnakeCase('hello'), 'HELLO');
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

Test.group('sanitizeUserText', function() {
    Test.group('null and empty handling', function() {
        Test.case('returns null for null input', function() {
            Assert.equal(sanitizeUserText(null), null);
        });

        Test.case('returns null for empty string', function() {
            Assert.equal(sanitizeUserText(''), null);
        });

        Test.case('returns null for whitespace-only string', function() {
            Assert.equal(sanitizeUserText('   \t\n  '), null);
        });
    });

    Test.group('clean input passthrough', function() {
        Test.case('leaves normal text untouched', function() {
            Assert.equal(sanitizeUserText('Happy birthday!'), 'Happy birthday!');
        });

        Test.case('preserves multi-line content with LF', function() {
            Assert.equal(sanitizeUserText('line one\nline two'), 'line one\nline two');
        });

        Test.case('preserves tabs', function() {
            Assert.equal(sanitizeUserText('col1\tcol2'), 'col1\tcol2');
        });

        Test.case('is idempotent on already-clean input', function() {
            const clean = 'Enjoy the gift!\nLove,\nBill';
            Assert.equal(sanitizeUserText(sanitizeUserText(clean)), clean);
        });
    });

    Test.group('CRLF normalization', function() {
        Test.case('converts CRLF to LF', function() {
            Assert.equal(sanitizeUserText('line1\r\nline2'), 'line1\nline2');
        });

        Test.case('converts standalone CR to LF', function() {
            Assert.equal(sanitizeUserText('line1\rline2'), 'line1\nline2');
        });

        Test.case('handles mixed CRLF and LF', function() {
            Assert.equal(sanitizeUserText('a\r\nb\nc\rd'), 'a\nb\nc\nd');
        });
    });

    Test.group('ASCII control character stripping', function() {
        Test.case('strips NUL byte', function() {
            Assert.equal(sanitizeUserText('hi\x00world'), 'hiworld');
        });

        Test.case('strips ANSI escape sequence introducer', function() {
            Assert.equal(sanitizeUserText('msg\x1B[31mred'), 'msg[31mred');
        });

        Test.case('strips DEL (0x7F)', function() {
            Assert.equal(sanitizeUserText('hi\x7Fworld'), 'hiworld');
        });

        Test.case('strips BEL (0x07)', function() {
            Assert.equal(sanitizeUserText('alert\x07here'), 'alerthere');
        });

        Test.case('preserves TAB (0x09) and LF (0x0A)', function() {
            Assert.equal(sanitizeUserText('a\tb\nc'), 'a\tb\nc');
        });
    });

    Test.group('Unicode bidi / format character stripping', function() {
        Test.case('strips RTL override (U+202E)', function() {
            // Classic "filename spoof" character.
            Assert.equal(sanitizeUserText(`normal${bidiRlo}evil`), 'normalevil');
        });

        Test.case('strips LRE (U+202A) and PDF (U+202C)', function() {
            Assert.equal(sanitizeUserText(`a${bidiLre}b${bidiPdf}c`), 'abc');
        });

        Test.case('strips isolate controls (U+2066–U+2069)', function() {
            Assert.equal(sanitizeUserText(`a${isolateLri}b${isolateRli}c${isolateFsi}d${isolatePdi}e`), 'abcde');
        });

        Test.case('strips zero-width space (U+200B)', function() {
            Assert.equal(sanitizeUserText(`hello${zeroWidthSpace}world`), 'helloworld');
        });

        Test.case('strips LRM/RLM (U+200E, U+200F)', function() {
            Assert.equal(sanitizeUserText(`a${lrm}b${rlm}c`), 'abc');
        });

        Test.case('strips BOM (U+FEFF)', function() {
            Assert.equal(sanitizeUserText(`${bom}header`), 'header');
        });
    });

    Test.group('whitespace trimming', function() {
        Test.case('trims outer whitespace', function() {
            Assert.equal(sanitizeUserText('   hello   '), 'hello');
        });

        Test.case('trims trailing whitespace on each line', function() {
            Assert.equal(sanitizeUserText('line1   \nline2\t\nline3'), 'line1\nline2\nline3');
        });

        Test.case('preserves leading whitespace mid-content (e.g. indented paragraphs)', function() {
            Assert.equal(sanitizeUserText('line1\n    line2'), 'line1\n    line2');
        });
    });

    Test.group('unicode preservation (legitimate content)', function() {
        Test.case('preserves non-ASCII letters (CJK, accents, emoji)', function() {
            Assert.equal(sanitizeUserText('生日快乐 🎉 café'), '生日快乐 🎉 café');
        });

        Test.case('preserves punctuation and symbols', function() {
            Assert.equal(sanitizeUserText('Wow — "amazing" gift!'), 'Wow — "amazing" gift!');
        });
    });

    Test.group('combined threats', function() {
        Test.case('strips a classic multi-vector payload', function() {
            // Invisible byte order mark (BOM) + RTL override + CRLF + NUL. Header-injection
            // prevention is the email-worker's job; this helper just makes
            // sure the residue is body-safe text.
            const attack = `${bom}Happy birthday${bidiRlo}\r\nBcc: attacker@evil.com\x00`;
            Assert.equal(sanitizeUserText(attack), 'Happy birthday\nBcc: attacker@evil.com');
        });
    });
});

Test.group('editDistance', function() {
    Test.case('counts nothing between equal strings, and every character against an empty one', function() {
        Assert.equal(editDistance('record', 'record'), 0);
        Assert.equal(editDistance('', 'note'), 4);
        Assert.equal(editDistance('note', ''), 4);
    });

    Test.case('counts one for a character added, removed or replaced', function() {
        Assert.equal(editDistance('dryrun', 'dry-run'), 1);
        Assert.equal(editDistance('dry-run', 'dryrun'), 1);
        Assert.equal(editDistance('json', 'jsan'), 1);
    });

    Test.case('counts two swapped neighbors as one edit', function() {
        Assert.equal(editDistance('recrod', 'record'), 1);
        Assert.equal(editDistance('ab', 'ba'), 1);
    });

    Test.case('counts unlike strings by every edit between them', function() {
        Assert.equal(editDistance('fast', 'note'), 4);
        Assert.equal(editDistance('kitten', 'sitting'), 3);
    });
});
