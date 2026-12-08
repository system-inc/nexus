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
    bytesToHex,
    bytesToUtf16LittleEndian,
    bytesToUtf8,
    canonicalBase64UrlToBytes,
    hexToBytes,
    utf8ByteLength,
    type Utf8ByteOrderMarkType,
    type Utf8InvalidBytesType,
    utf8ToBytes,
} from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { decodeJson, encodeJson } from '@nexus/source/structured-text/json/Json';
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
        Assert.equal(decodeJson(base64UrlToUtf8(header), 'JWT header segment'), {
            outcome: 'Decoded',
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

/*
 * The platform's codecs are the oracle below: ByteEncoding writes its own in plain TypeScript and answers what each
 * platform call answers, byte for byte, so every case compares the two and collects the inputs where they differ.
 */

// A fixed sequence of pseudo-random numbers, so a failure reproduces.
function seededRandom(seed: number): () => number {
    let state = seed;
    return function() {
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        return state / 0x80000000;
    };
}

function byteList(bytes: Uint8Array): string {
    return Array.from(bytes, function(byte) {
        return byte.toString(16).padStart(2, '0');
    }).join(' ');
}

// What a decode did: the bytes it answered, or the error it threw, by class, name and message.
function decodeOutcome(decode: () => Uint8Array): string {
    try {
        return byteList(decode());
    }
    catch(error) {
        if(error instanceof DOMException) {
            return `DOMException ${error.name}: ${error.message}`;
        }
        if(error instanceof Error) {
            return `${error.name}: ${error.message}`;
        }
        throw error;
    }
}

// The platform's Base64 encoding, from a binary string of one character per byte.
function platformBase64(bytes: Uint8Array): string {
    let binary = '';
    for(const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary);
}

function platformBase64ToBytes(base64: string): Uint8Array {
    return Uint8Array.from(atob(base64), function(character) {
        return character.charCodeAt(0);
    });
}

const everyByte = Uint8Array.from({ length: 256 }, function(_, index) {
    return index;
});

Test.group('Base64 and hex against the platform', function() {
    Test.case(
        'every byte value, at every length and so every length mod 3, encodes and decodes as btoa and atob do',
        function() {
            const mismatches: string[] = [];
            for(let start = 0; start < 3; start++) {
                for(let end = start; end <= 256; end++) {
                    const bytes = everyByte.subarray(start, end);
                    const base64 = platformBase64(bytes);
                    const base64Url = base64.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
                    if(bytesToBase64(bytes) !== base64) mismatches.push(`bytesToBase64 ${start}..${end}`);
                    if(bytesToBase64Url(bytes) !== base64Url) mismatches.push(`bytesToBase64Url ${start}..${end}`);
                    if(byteList(base64ToBytes(base64)) !== byteList(bytes)) {
                        mismatches.push(`base64ToBytes ${start}..${end}`);
                    }
                    if(byteList(base64UrlToBytes(base64Url)) !== byteList(bytes)) {
                        mismatches.push(`base64UrlToBytes ${start}..${end}`);
                    }
                    const hex = Array.from(bytes, function(byte) {
                        return byte.toString(16).padStart(2, '0');
                    }).join('');
                    if(bytesToHex(bytes) !== hex) mismatches.push(`bytesToHex ${start}..${end}`);
                    if(byteList(hexToBytes(hex.toUpperCase())) !== byteList(bytes)) {
                        mismatches.push(`hexToBytes ${start}..${end}`);
                    }
                }
            }
            Assert.equal(mismatches, []);
        },
    );

    Test.case('input spanning several chunks encodes and decodes as btoa and atob do', function() {
        const random = seededRandom(3);
        for(const length of [0x6000 - 1, 0x6000, 0x6000 + 1, 0x8000 * 3 + 2]) {
            const bytes = Uint8Array.from({ length }, function() {
                return Math.floor(random() * 256);
            });
            Assert.equal(bytesToBase64(bytes), platformBase64(bytes));
            Assert.equal(byteList(base64ToBytes(platformBase64(bytes))), byteList(bytes));
            Assert.equal(byteList(hexToBytes(bytesToHex(bytes))), byteList(bytes));
        }
    });

    // Whitespace, padding in and out of place, characters outside the alphabet and lengths base64 can't produce.
    Test.case('malformed Base64 decodes or throws exactly as atob does, error and message alike', function() {
        // The last three are outside the alphabet: one in ASCII, one in latin1, and one past latin1.
        const pieces = `ABQYz9+/-_== \n\t\f\r\v*${String.fromCharCode(0xe9, 0x100)}`;
        const random = seededRandom(5);
        const mismatches: string[] = [];
        for(let trial = 0; trial < 20000; trial++) {
            let text = '';
            const length = Math.floor(random() * 10);
            for(let index = 0; index < length; index++) {
                text += pieces.charAt(Math.floor(random() * pieces.length));
            }
            const platform = decodeOutcome(function() {
                return platformBase64ToBytes(text);
            });
            if(decodeOutcome(() => base64ToBytes(text)) !== platform) {
                mismatches.push(`base64ToBytes ${encodeJson(text)}`);
            }
            // base64UrlToBytes is atob over the standard alphabet with the padding restored.
            const remainder = text.length % 4;
            const restored =
                text.replaceAll('-', '+').replaceAll('_', '/') + (remainder > 1 ? '='.repeat(4 - remainder) : '');
            const platformUrl =
                remainder === 1
                    ? 'Error: Invalid base64url: truncated'
                    : decodeOutcome(function() {
                          return platformBase64ToBytes(restored);
                      });
            if(decodeOutcome(() => base64UrlToBytes(text)) !== platformUrl) {
                mismatches.push(`base64UrlToBytes ${encodeJson(text)}`);
            }
        }
        Assert.equal(mismatches, []);
    });

    Test.case('hex that is not hex throws, naming its length or the text', function() {
        Assert.throws(() => hexToBytes('abc'), { message: 'Invalid hex string length: 3' });
        for(const hex of ['0g', 'g0', ' 0', '0x', 'Ā0', '0İ']) {
            Assert.throws(() => hexToBytes(hex), { message: `Invalid hex string: ${hex}` });
        }
    });
});

// Bytes chosen to sit on each edge of UTF-8's ranges: ASCII, continuation bytes at their bounds, the leads that are
// never UTF-8 (C0, C1, F5 to FF), and the leads whose second byte has a narrower range (E0, ED, F0, F4).
const utf8EdgeBytes = [
    0x00, 0x41, 0x7f, 0x80, 0x8f, 0x90, 0x9f, 0xa0, 0xbb, 0xbd, 0xbf, 0xc0, 0xc1, 0xc2, 0xdf, 0xe0, 0xe1, 0xec, 0xed,
    0xee, 0xef, 0xf0, 0xf1, 0xf3, 0xf4, 0xf5, 0xf7, 0xf8, 0xfb, 0xfc, 0xfe, 0xff,
];

const utf8Options: readonly { invalidBytes: Utf8InvalidBytesType; byteOrderMark: Utf8ByteOrderMarkType }[] = [
    { invalidBytes: 'Replace', byteOrderMark: 'Drop' },
    { invalidBytes: 'Replace', byteOrderMark: 'Keep' },
    { invalidBytes: 'Refuse', byteOrderMark: 'Drop' },
    { invalidBytes: 'Refuse', byteOrderMark: 'Keep' },
];

const platformUtf8Decoders = utf8Options.map(function(options) {
    return new TextDecoder('utf-8', {
        fatal: options.invalidBytes === 'Refuse',
        ignoreBOM: options.byteOrderMark === 'Keep',
    });
});

// The options under which bytesToUtf8 reads the bytes differently from TextDecoder, each named with the bytes.
function utf8Mismatches(bytes: Uint8Array): string[] {
    const mismatches: string[] = [];
    for(const [index, options] of utf8Options.entries()) {
        let platform: string | undefined;
        try {
            platform = platformUtf8Decoders[index]?.decode(bytes);
        }
        catch(error) {
            // A fatal decoder refuses bytes that aren't UTF-8 with a TypeError, and its decode is all the try holds.
            if(!(error instanceof TypeError)) throw error;
            platform = undefined;
        }
        if(bytesToUtf8(bytes, options) !== platform) {
            mismatches.push(`${byteList(bytes)} ${options.invalidBytes} ${options.byteOrderMark}`);
        }
    }
    return mismatches;
}

Test.group('UTF-8 against the platform', function() {
    Test.case('every one and two byte sequence reads as TextDecoder reads it, under every option', function() {
        const mismatches: string[] = [];
        for(let first = 0; first < 256; first++) {
            mismatches.push(...utf8Mismatches(new Uint8Array([first])));
            for(let second = 0; second < 256; second++) {
                mismatches.push(...utf8Mismatches(new Uint8Array([first, second])));
            }
        }
        Assert.equal(mismatches, []);
    });

    Test.case('three and four byte sequences on every edge read as TextDecoder reads them', function() {
        const mismatches: string[] = [];
        // A lead reads as the edge lead of its range reads, so the edges stand for every lead.
        const leads = utf8EdgeBytes.filter(function(byte) {
            return byte >= 0x80;
        });
        for(const first of leads) {
            for(const second of utf8EdgeBytes) {
                for(const third of utf8EdgeBytes) {
                    mismatches.push(...utf8Mismatches(new Uint8Array([first, second, third])));
                    for(const fourth of [0x41, 0x80, 0xbf, 0xc2]) {
                        mismatches.push(...utf8Mismatches(new Uint8Array([first, second, third, fourth])));
                    }
                }
            }
        }
        Assert.equal(mismatches, []);
    });

    Test.case(
        'overlong forms, encoded surrogates, truncated sequences and F5 to FF each become U+FFFD as TextDecoder says',
        function() {
            // The bytes, how many U+FFFD they read as, and the text after those.
            const cases: [number[], number, string][] = [
                [[0xc0, 0x80], 2, ''],
                [[0xe0, 0x80, 0x80], 3, ''],
                [[0xf0, 0x80, 0x80, 0x80], 4, ''],
                [[0xed, 0xa0, 0x80], 3, ''],
                [[0xed, 0xbf, 0xbf], 3, ''],
                [[0xf4, 0x90, 0x80, 0x80], 4, ''],
                [[0xe2, 0x82], 1, ''],
                [[0xf0, 0x9f, 0x98, 0x41], 1, 'A'],
                [[0xf5, 0xf6, 0xff, 0x41], 3, 'A'],
            ];
            const mismatches: string[] = [];
            for(const [bytes, replacements, after] of cases) {
                const expected = String.fromCharCode(0xfffd).repeat(replacements) + after;
                Assert.equal(bytesToUtf8(new Uint8Array(bytes)), expected, byteList(new Uint8Array(bytes)));
                mismatches.push(...utf8Mismatches(new Uint8Array(bytes)));
            }
            Assert.equal(mismatches, []);
        },
    );

    Test.case('random runs of edge bytes, and text across chunks, read as TextDecoder reads them', function() {
        const random = seededRandom(11);
        const mismatches: string[] = [];
        for(let trial = 0; trial < 20000; trial++) {
            const bytes = Uint8Array.from({ length: Math.floor(random() * 12) }, function() {
                return utf8EdgeBytes[Math.floor(random() * utf8EdgeBytes.length)] ?? 0;
            });
            mismatches.push(...utf8Mismatches(bytes));
        }
        // Random bytes put characters of every length, and bytes that aren't UTF-8, across the chunks' edges.
        for(const length of [0x8000 - 1, 0x8000, 0x8000 * 3 + 5]) {
            const bytes = Uint8Array.from({ length }, function() {
                return Math.floor(random() * 256);
            });
            mismatches.push(...utf8Mismatches(bytes));
        }
        Assert.equal(mismatches, []);
    });

    Test.case('text, lone surrogates among it, encodes as TextEncoder encodes it, and measures as long', function() {
        const codeUnits = [
            0x41, 0x7f, 0x80, 0x7ff, 0x800, 0xd7ff, 0xd800, 0xdbff, 0xdc00, 0xdfff, 0xe000, 0xfeff, 0xffff,
        ];
        const encoder = new TextEncoder();
        const random = seededRandom(13);
        const mismatches: string[] = [];
        for(let trial = 0; trial < 20000; trial++) {
            const text = String.fromCharCode(
                ...Array.from({ length: Math.floor(random() * 6) }, function() {
                    return codeUnits[Math.floor(random() * codeUnits.length)] ?? 0;
                }),
            );
            const platform = byteList(encoder.encode(text));
            if(byteList(utf8ToBytes(text)) !== platform || utf8ByteLength(text) !== encoder.encode(text).length) {
                mismatches.push(encodeJson(text));
            }
        }
        Assert.equal(mismatches, []);
        Assert.equal(byteList(utf8ToBytes('a\uD800')), '61 ef bf bd');
        Assert.equal(byteList(utf8ToBytes('\uDC00😀')), 'ef bf bd f0 9f 98 80');
    });
});

Test.group('UTF-16 little-endian against the platform', function() {
    Test.case('lone surrogates, odd lengths and a byte order mark read as TextDecoder reads them', function() {
        const pieces = [0x00, 0x41, 0xd8, 0xdb, 0xdc, 0xdf, 0xfe, 0xff];
        const decoder = new TextDecoder('utf-16le');
        const random = seededRandom(17);
        const mismatches: string[] = [];
        for(let trial = 0; trial < 20000; trial++) {
            const bytes = Uint8Array.from({ length: Math.floor(random() * 9) }, function() {
                return pieces[Math.floor(random() * pieces.length)] ?? 0;
            });
            if(bytesToUtf16LittleEndian(bytes) !== decoder.decode(bytes)) {
                mismatches.push(byteList(bytes));
            }
        }
        const large = Uint8Array.from({ length: 0x10000 * 2 + 3 }, function() {
            return Math.floor(random() * 256);
        });
        if(bytesToUtf16LittleEndian(large) !== decoder.decode(large)) mismatches.push('large');
        Assert.equal(mismatches, []);
        Assert.equal(
            bytesToUtf16LittleEndian(new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0x00, 0xd8])),
            `A${String.fromCharCode(0xfffd)}`,
        );
    });
});
