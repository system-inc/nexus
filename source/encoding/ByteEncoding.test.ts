// Holds the UTF-8 reader to its options, all four pairs of them: bytes that aren't UTF-8 replaced or refused, a byte
// order mark dropped or kept, and the answer typed so only a reader that may refuse can answer undefined.

// Dependencies - Nexus
import {
    base64ToBytes,
    base64UrlToBytes,
    base64UrlToUtf8,
    bytesToAscii,
    bytesToBase64,
    bytesToBase64Url,
    bytesToUtf8,
    canonicalBase64UrlToBytes,
    utf8ToBytes,
} from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { parseJson } from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';

// True only when the two types are the same type, so neither a wider nor a narrower answer passes.
type TypesAreEqualType<First, Second> =
    (<Probe>() => Probe extends First ? 1 : 2) extends <Probe>() => Probe extends Second ? 1 : 2 ? true : false;

// A byte UTF-8 never uses, a sequence cut short, an overlong encoding, and an encoded surrogate, each after an a.
const invalidByteRuns = [[0xff], [0xc3], [0xc0, 0xaf], [0xed, 0xa0, 0x80]];

const byteOrderMarkThenA = new Uint8Array([0xef, 0xbb, 0xbf, 0x61]);

Test.group('bytesToUtf8', function() {
    Test.case('valid UTF-8 reads the same under every option', function() {
        const bytes = utf8ToBytes('é 😀');
        Assert.equal(bytesToUtf8(bytes), 'é 😀');
        Assert.equal(bytesToUtf8(bytes, { invalidBytes: 'Replace', byteOrderMark: 'Drop' }), 'é 😀');
        Assert.equal(bytesToUtf8(bytes, { invalidBytes: 'Replace', byteOrderMark: 'Keep' }), 'é 😀');
        Assert.equal(bytesToUtf8(bytes, { invalidBytes: 'Refuse', byteOrderMark: 'Drop' }), 'é 😀');
        Assert.equal(bytesToUtf8(bytes, { invalidBytes: 'Refuse', byteOrderMark: 'Keep' }), 'é 😀');
        Assert.equal(bytesToUtf8(new Uint8Array(), { invalidBytes: 'Refuse' }), '');
    });

    Test.case('`Replace` and Drop, the default: a bad run becomes U+FFFD and the mark is dropped', function() {
        for(const run of invalidByteRuns) {
            const bytes = new Uint8Array([0x61, ...run]);
            Assert.startsWith(bytesToUtf8(bytes), 'a\uFFFD', `${run.join(',')} was not replaced`);
            Assert.equal(bytesToUtf8(bytes, {}), bytesToUtf8(bytes));
        }
        Assert.equal(bytesToUtf8(byteOrderMarkThenA), 'a');
        Assert.equal(bytesToUtf8(byteOrderMarkThenA, { invalidBytes: 'Replace', byteOrderMark: 'Drop' }), 'a');
    });

    Test.case('`Replace` and Keep: a bad run becomes U+FFFD and the mark is kept', function() {
        Assert.equal(
            bytesToUtf8(new Uint8Array([0x61, 0xff]), { invalidBytes: 'Replace', byteOrderMark: 'Keep' }),
            'a\uFFFD',
        );
        Assert.equal(bytesToUtf8(byteOrderMarkThenA, { invalidBytes: 'Replace', byteOrderMark: 'Keep' }), '\uFEFFa');
    });

    Test.case('`Refuse` and Drop: a bad run is refused and the mark is dropped', function() {
        for(const run of invalidByteRuns) {
            Assert.missing(
                bytesToUtf8(new Uint8Array([0x61, ...run]), { invalidBytes: 'Refuse', byteOrderMark: 'Drop' }),
                `${run.join(',')} was read`,
            );
        }
        Assert.equal(bytesToUtf8(byteOrderMarkThenA, { invalidBytes: 'Refuse', byteOrderMark: 'Drop' }), 'a');
    });

    Test.case('`Refuse` and Keep: a bad run is refused and the mark is kept', function() {
        for(const run of invalidByteRuns) {
            Assert.missing(
                bytesToUtf8(new Uint8Array([0x61, ...run]), { invalidBytes: 'Refuse', byteOrderMark: 'Keep' }),
                `${run.join(',')} was read`,
            );
        }
        Assert.equal(bytesToUtf8(byteOrderMarkThenA, { invalidBytes: 'Refuse', byteOrderMark: 'Keep' }), '\uFEFFa');
    });

    Test.case('a byte range and a view onto part of a buffer decode only that part', function() {
        const buffer = new Uint8Array([0xff, 0x61, 0x62, 0xff]);
        Assert.equal(bytesToUtf8(buffer, 1, 3), 'ab');
        Assert.equal(bytesToUtf8(buffer.subarray(1, 3), { invalidBytes: 'Refuse' }), 'ab');
    });

    // The types are checked by the compiler: the answers fail to type-check when an overload answers the wrong type.
    Test.case('only a reader that may refuse answers undefined', function() {
        const bytes = new Uint8Array([0x61]);
        const plain = bytesToUtf8(bytes);
        const ranged = bytesToUtf8(bytes, 0, 1);
        const replacing = bytesToUtf8(bytes, { invalidBytes: 'Replace', byteOrderMark: 'Keep' });
        const keepingOnly = bytesToUtf8(bytes, { byteOrderMark: 'Keep' });
        const refusing = bytesToUtf8(bytes, { invalidBytes: 'Refuse' });
        const invalidBytes: 'Replace' | 'Refuse' = bytes.length > 0 ? 'Refuse' : 'Replace';
        const chosen = bytesToUtf8(bytes, { invalidBytes });
        const answers: [
            TypesAreEqualType<typeof plain, string>,
            TypesAreEqualType<typeof ranged, string>,
            TypesAreEqualType<typeof replacing, string>,
            TypesAreEqualType<typeof keepingOnly, string>,
            TypesAreEqualType<typeof refusing, string | undefined>,
            TypesAreEqualType<typeof chosen, string | undefined>,
        ] = [true, true, true, true, true, true];
        Assert.equal(answers, [true, true, true, true, true, true]);
        Assert.equal([plain, ranged, replacing, keepingOnly, refusing, chosen], ['a', 'a', 'a', 'a', 'a', 'a']);
    });
});

// The URL-safe alphabet swaps + for - and / for _. 0xFB 0xFF encodes to
// "+/8" in standard base64, which exercises both substitutions at once.
const bytesWithBothSubstitutions = new Uint8Array([0xfb, 0xff, 0x00]);

Test.group('base64url', function() {
    Test.case('round-trips bytes through the URL-safe alphabet', function() {
        const encoded = bytesToBase64Url(bytesWithBothSubstitutions);
        Assert.doesNotContain(encoded, '+');
        Assert.doesNotContain(encoded, '/');
        Assert.equal(Array.from(base64UrlToBytes(encoded)), [0xfb, 0xff, 0x00]);
    });

    Test.case('encodes without padding', function() {
        Assert.doesNotContain(bytesToBase64Url(utf8ToBytes('a')), '=');
        Assert.doesNotContain(bytesToBase64Url(utf8ToBytes('ab')), '=');
    });

    Test.case('decodes unpadded input of every remainder length', function() {
        for(const text of ['a', 'ab', 'abc', 'abcd']) {
            Assert.equal(base64UrlToUtf8(bytesToBase64Url(utf8ToBytes(text))), text);
        }
    });

    Test.case('decodes input that still carries padding', function() {
        // "YQ==" is the padded standard encoding of "a".
        Assert.equal(base64UrlToUtf8('YQ=='), 'a');
    });

    Test.case('reads a JWT header segment', function() {
        // The base64url of {"alg":"ES256","x5c":["one"]} with no padding.
        const header = bytesToBase64Url(utf8ToBytes('{"alg":"ES256","x5c":["one"]}'));
        Assert.equal(parseJson(base64UrlToUtf8(header), 'JWT header segment'), {
            outcome: 'Parsed',
            value: { alg: 'ES256', x5c: ['one'] },
        });
    });

    Test.case('decodes multi-byte UTF-8', function() {
        const text = 'héllo 💜';
        Assert.equal(base64UrlToUtf8(bytesToBase64Url(utf8ToBytes(text))), text);
    });

    // A length that is 1 more than a multiple of 4 cannot be produced by any
    // base64 encoding, so it is truncated rather than merely unpadded.
    Test.case('rejects a length base64 cannot produce', function() {
        Assert.throws(() => base64UrlToBytes('YQAAA'.slice(0, 5)));
    });
});

// Larger than the chunk the encoder builds its binary string in, and not a multiple of it, so
// the join across chunk boundaries and the short last chunk are both exercised.
const largeBytes = new Uint8Array(0x8000 * 2 + 7).map(function(byte, index) {
    return (index * 31) & 0xff;
});

Test.group('base64', function() {
    Test.case('encodes input spanning several chunks the same as one byte at a time', function() {
        let binary = '';
        for(const byte of largeBytes) {
            binary += String.fromCharCode(byte);
        }
        Assert.equal(bytesToBase64(largeBytes), btoa(binary));
    });

    Test.case('round-trips through base64ToBytes', function() {
        Assert.equal(Array.from(base64ToBytes(bytesToBase64(largeBytes))), Array.from(largeBytes));
        Assert.equal(bytesToBase64(new Uint8Array(0)), '');
    });
});

Test.group('bytesToAscii', function() {
    Test.case('reads every byte value as the character of the same code', function() {
        const everyByte = new Uint8Array(256).map(function(byte, index) {
            return index;
        });
        const text = bytesToAscii(everyByte);
        Assert.equal(text.length, 256);
        for(const [index, byte] of everyByte.entries()) {
            Assert.equal(text.charCodeAt(index), byte);
        }
    });

    Test.case('reads input spanning several chunks the same as one byte at a time', function() {
        let text = '';
        for(const byte of largeBytes) {
            text += String.fromCharCode(byte);
        }
        Assert.equal(bytesToAscii(largeBytes), text);
        Assert.equal(bytesToAscii(new Uint8Array(0)), '');
    });

    Test.case('reads only the bytes a view covers', function() {
        const view = new Uint8Array(largeBytes.buffer, 3, 0x8000 + 2);
        Assert.equal(bytesToAscii(view).length, 0x8000 + 2);
        Assert.equal(bytesToAscii(view).charCodeAt(0), largeBytes[3]);
    });
});

Test.group('canonicalBase64UrlToBytes', function() {
    Test.case('decodes exactly what bytesToBase64Url writes, at every length', function() {
        for(let length = 0; length <= 6; length++) {
            const bytes = new Uint8Array(length);
            for(let index = 0; index < length; index++) bytes[index] = (index * 37 + 251) % 256;
            const encoded = bytesToBase64Url(bytes);
            Assert.equal(Array.from(canonicalBase64UrlToBytes(encoded) ?? [-1]), Array.from(bytes));
        }
    });

    Test.case('refuses a nonzero unused bit, so one byte has one spelling', function() {
        Assert.equal(Array.from(canonicalBase64UrlToBytes('AA') ?? [-1]), [0]);
        Assert.equal(canonicalBase64UrlToBytes('AB'), null);
        // Two characters leave four unused bits, so a set bit above the lowest two is refused too.
        Assert.equal(canonicalBase64UrlToBytes('AE'), null);
        // Three characters leave two unused bits.
        Assert.equal(Array.from(canonicalBase64UrlToBytes('AAA') ?? [-1]), [0, 0]);
        Assert.equal(canonicalBase64UrlToBytes('AAB'), null);
        // The lenient decoder reads both spellings as the same byte, which is the gap this closes.
        Assert.equal(Array.from(base64UrlToBytes('AB')), [0]);
    });

    Test.case(
        'refuses padding, characters outside the URL-safe alphabet, and a length base64 cannot produce',
        function() {
            Assert.equal(canonicalBase64UrlToBytes('AA=='), null);
            Assert.equal(canonicalBase64UrlToBytes('A*'), null);
            Assert.equal(canonicalBase64UrlToBytes('+/8'), null);
            Assert.equal(canonicalBase64UrlToBytes('AA A'), null);
            Assert.equal(canonicalBase64UrlToBytes('AAAAA'), null);
        },
    );
});
