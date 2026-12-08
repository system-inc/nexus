// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { bytesToHex, concatenateBytes, hexToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { HashAlgorithmType, HashEncodingType } from '@nexus/source/encoding/hashing/Hash';
import {
    digest,
    digestBytes,
    digestFields,
    digestFile,
    digestJson,
    hash160,
    ripemd160,
    sha256,
    sha256Double,
    sha256Tagged,
    startDigest,
} from '@nexus/source/encoding/hashing/Hash';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Test } from '@nexus/source/testing/Test';

/*
 * The digests of "abc" and of nothing are the examples their standards publish: `FIPS 180-4`'s for SHA-256, SHA-1
 * and SHA-512 (`NIST`'s "SHA256.pdf", "SHA1.pdf", "SHA512.pdf" examples), RFC 1321's test suite for MD5, and
 * `RIPEMD-160`'s authors' table for `RIPEMD-160`.
 */
interface KnownDigestRowInterface {
    readonly name: string;
    readonly algorithm: HashAlgorithmType;
    readonly text: string;
    readonly hex: string;
}

Test.table<KnownDigestRowInterface>(
    'a digest matches its standard',
    [
        {
            name: 'SHA-256 of abc',
            algorithm: 'Sha256',
            text: 'abc',
            hex: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
        },
        {
            name: 'SHA-256 of nothing',
            algorithm: 'Sha256',
            text: '',
            hex: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        },
        { name: 'SHA-1 of abc', algorithm: 'Sha1', text: 'abc', hex: 'a9993e364706816aba3e25717850c26c9cd0d89d' },
        { name: 'MD5 of abc', algorithm: 'Md5', text: 'abc', hex: '900150983cd24fb0d6963f7d28e17f72' },
        { name: 'MD5 of nothing', algorithm: 'Md5', text: '', hex: 'd41d8cd98f00b204e9800998ecf8427e' },
        {
            name: 'RIPEMD-160 of abc',
            algorithm: 'Ripemd160',
            text: 'abc',
            hex: '8eb208f7e05d987a9b044a8e98c6b087f15a0bfc',
        },
        {
            name: 'SHA-512 of abc',
            algorithm: 'Sha512',
            text: 'abc',
            hex:
                'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a' +
                '2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
        },
    ],
    function(testContext, row) {
        Assert.equal(digest(row.text, { algorithm: row.algorithm }), row.hex);
        // Text is its UTF-8 bytes, so the bytes digest the same.
        Assert.equal(digest(utf8ToBytes(row.text), { algorithm: row.algorithm }), row.hex);
    },
);

Test.case('a digest is SHA-256 in lowercase hex unless asked otherwise', function() {
    Assert.equal(digest('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

Test.case('a digest is spelled in hex, base64 or unpadded base64url, and cut to the characters asked', function() {
    Assert.equal(digest('abc', { encoding: 'Base64' }), 'ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=');
    Assert.equal(digest('abc', { encoding: 'Base64Url' }), 'ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0');
    Assert.equal(digest('abc', { lengthInCharacters: 12 }), 'ba7816bf8f01');
    Assert.equal(digest('abc', { encoding: 'Base64Url', lengthInCharacters: 8 }), 'ungWv48B');
    // The whole length is a length like any other.
    Assert.count(digest('abc', { algorithm: 'Sha512', lengthInCharacters: 128 }), 128);
});

interface RefusedLengthRowInterface {
    readonly name: string;
    readonly encoding: HashEncodingType;
    readonly lengthInCharacters: number;
}

Test.table<RefusedLengthRowInterface>(
    'a length the digest cannot be cut to is refused as a bug',
    [
        { name: 'zero', encoding: 'Hex', lengthInCharacters: 0 },
        { name: 'past the 64 hex characters SHA-256 has', encoding: 'Hex', lengthInCharacters: 65 },
        { name: 'past the 43 base64url characters SHA-256 has', encoding: 'Base64Url', lengthInCharacters: 44 },
        { name: 'a fraction', encoding: 'Hex', lengthInCharacters: 1.5 },
        { name: 'not a number', encoding: 'Base64', lengthInCharacters: Number.NaN },
    ],
    function(testContext, row) {
        const options = { encoding: row.encoding, lengthInCharacters: row.lengthInCharacters };
        Assert.throws(() => digest('abc', options), { name: 'RangeError', message: /lengthInCharacters/ });
        Assert.throws(() => startDigest().finish(options), { name: 'RangeError', message: /lengthInCharacters/ });
    },
);

Test.case('digestBytes answers the digest itself, as plain bytes of their own', function() {
    const bytes = digestBytes('abc', { algorithm: 'Sha1' });
    Assert.equal(bytes.length, 20);
    Assert.equal(bytes[0], 0xa9);
    Assert.true(bytes.buffer.byteLength === 20, 'the bytes are not a view into a larger pool');
    Assert.equal(digestBytes('').length, 32);
});

Test.case('a digest started and given pieces answers as the whole would', function() {
    const whole = utf8ToBytes('the quick brown fox jumps over the lazy dog');
    const pieced = startDigest({ algorithm: 'Sha512' });
    pieced.add(whole.subarray(0, 3));
    pieced.add('');
    pieced.add(whole.subarray(3, 20));
    pieced.add(whole.subarray(20));
    Assert.equal(pieced.finish({ encoding: 'Base64' }), digest(whole, { algorithm: 'Sha512', encoding: 'Base64' }));

    const asBytes = startDigest();
    asBytes.add('abc');
    Assert.equal(asBytes.finishBytes(), digestBytes('abc'));
});

Test.case('a finish refused for its length leaves the digest open for one that asks rightly', function() {
    const inProgress = startDigest();
    inProgress.add('abc');
    Assert.throws(() => inProgress.finish({ lengthInCharacters: 65 }), { name: 'RangeError' });
    Assert.equal(inProgress.finish({ lengthInCharacters: 64 }), digest('abc'));
});

Test.case('a started digest used after it finished is refused as a bug', function() {
    const finished = startDigest();
    finished.add('abc');
    finished.finish();
    Assert.throws(
        function() {
            finished.add('more');
        },
        { name: 'BugError', message: /after it finished/ },
    );
    Assert.throws(() => finished.finish(), { name: 'BugError', message: /after it finished/ });
    Assert.throws(() => finished.finishBytes(), { name: 'BugError', message: /after it finished/ });
});

/*
 * The framing is each field's length in bytes, eight bytes big-endian, then its bytes. The expected digest is
 * SHA-256 over exactly 00 00 00 00 00 00 00 01 61 00 00 00 00 00 00 00 01 62, worked out apart from this module.
 */
Test.case('fields are digested with each one framed by its length', function() {
    Assert.equal(digestFields(['a', 'b']), '3c9d591045bc8876f9d0399bbfb05c6a412096e906f73278f98406cd5dca86df');
    // Text is its UTF-8 bytes, so a field given as either digests the same.
    Assert.equal(digestFields([utf8ToBytes('a'), 'b']), digestFields(['a', 'b']));
    // No fields is nothing at all; one empty field is its length, zero.
    Assert.equal(digestFields([]), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    Assert.equal(digestFields(['']), 'af5570f5a1810b7af78caf4bc70a660f0df51e42baf91d4de5b2328de0e83dfc');
    Assert.equal(
        digestFields(['a', 'b'], { algorithm: 'Md5', encoding: 'Base64Url', lengthInCharacters: 10 }),
        digest(
            concatenateBytes([
                new Uint8Array([0, 0, 0, 0, 0, 0, 0, 1, 0x61]),
                new Uint8Array([0, 0, 0, 0, 0, 0, 0, 1, 0x62]),
            ]),
            { algorithm: 'Md5', encoding: 'Base64Url', lengthInCharacters: 10 },
        ),
    );
});

Test.case('fields whose joined text is the same still digest apart', function() {
    // Every one of these joins to "ab" or "a\0b" with a separator or none, the blur hand-made framing allowed.
    const fieldLists: (readonly string[])[] = [
        ['ab'],
        ['a', 'b'],
        ['a\0b'],
        ['a\0', 'b'],
        ['a', '\0b'],
        ['', 'ab'],
        ['ab', ''],
    ];
    const digests = new Set(fieldLists.map((fields) => digestFields(fields)));
    Assert.count(digests, fieldLists.length);
});

Test.case('a JSON value digests the same whatever order its keys were written in', function() {
    const written = { b: [2, 3], a: 1, c: { e: 'f', d: null } };
    const reordered = { c: { d: null, e: 'f' }, a: 1, b: [2, 3] };
    // SHA-256 of {"a":1,"b":[2,3],"c":{"d":null,"e":"f"}}, worked out apart from this module.
    Assert.equal(digestJson(written), '13faf4d602f3db6a6c63e5f8b7cc5ddec988efd0dc7523e5b909f26b3a55ef93');
    Assert.equal(digestJson(reordered), digestJson(written));
    // An array's order is its meaning, so it is kept.
    Assert.notEqual(digestJson({ b: [3, 2], a: 1, c: { d: null, e: 'f' } }), digestJson(written));
    // A member that is undefined is no member, as JSON reads it.
    Assert.equal(digestJson({ a: 1, gone: undefined }), digestJson({ a: 1 }));
    Assert.equal(
        digestJson('abc', { algorithm: 'Sha1', lengthInCharacters: 6 }),
        digest('"abc"', { algorithm: 'Sha1', lengthInCharacters: 6 }),
    );
});

interface RefusedJsonRowInterface {
    readonly name: string;
    readonly value: unknown;
    readonly message: RegExp;
}

const cycle: { self?: unknown } = {};
cycle.self = cycle;

Test.table<RefusedJsonRowInterface>(
    'a value JSON would write as something else is refused as a bug, naming where it sits',
    [
        {
            name: 'a Map, which JSON writes as {}',
            value: { tags: new Map([['a', 1]]) },
            message: /\.tags is \[object Map\]/,
        },
        { name: 'a Date, which JSON writes as text', value: [new Date(0)], message: /\[0\] is \[object Date\]/ },
        { name: 'a class instance', value: { at: new URL('https://example.com/') }, message: /\.at is \[object URL\]/ },
        { name: 'not a number, which JSON writes as null', value: { a: [1, Number.NaN] }, message: /\.a\[1\] is NaN/ },
        { name: 'infinity', value: Number.POSITIVE_INFINITY, message: /the value is Infinity/ },
        {
            name: 'undefined in an array, which JSON writes as null',
            value: [1, undefined],
            message: /\[1\] is undefined/,
        },
        // eslint-disable-next-line no-sparse-arrays -- the hole is the case: JSON writes it as null
        { name: 'a hole in an array', value: [1, , 3], message: /\[1\] is undefined/ },
        { name: 'undefined itself', value: undefined, message: /the value is undefined/ },
        { name: 'a bigint, which JSON cannot write', value: { a: 1n }, message: /\.a is a bigint/ },
        { name: 'a function', value: { toJSON: () => 'x' }, message: /\.toJSON is a function/ },
        { name: 'a value inside itself', value: cycle, message: /\.self holds itself/ },
    ],
    function(testContext, row) {
        Assert.throws(() => digestJson(row.value), { name: 'TypeError', message: row.message });
    },
);

Test.case('a value that appears twice but never inside itself is digested', function() {
    const shared = { a: 1 };
    Assert.equal(digestJson({ first: shared, second: shared }), digestJson({ first: { a: 1 }, second: { a: 1 } }));
});

Test.case('a file is digested a piece at a time, as its bytes would be whole', async function(testContext) {
    const directory = testContext.temporaryDirectory();
    // Past several of the 64 KiB pieces a read takes, with a last piece that isn't whole.
    const content = new Uint8Array(200_003);
    testContext.random.fillBytes(content);
    const path = NodePath.join(directory, 'content.bin');
    Assert.succeeded(File.write(path, content));

    const whole = await digestFile(path);
    Assert.succeeded(whole);
    Assert.equal(whole.digest, digest(content));

    const shaped = await digestFile(path, { algorithm: 'Md5', encoding: 'Base64', lengthInCharacters: 10 });
    Assert.succeeded(shaped);
    Assert.equal(shaped.digest, digest(content, { algorithm: 'Md5', encoding: 'Base64', lengthInCharacters: 10 }));

    const emptyPath = NodePath.join(directory, 'empty');
    Assert.succeeded(File.write(emptyPath, ''));
    const empty = await digestFile(emptyPath);
    Assert.succeeded(empty);
    Assert.equal(empty.digest, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

Test.case("a file that can't be read answers the file system's failure", async function(testContext) {
    const directory = testContext.temporaryDirectory();
    const missing = await digestFile(NodePath.join(directory, 'absent'));
    Assert.failed(missing, { message: /no such file/ });
    Assert.equal(missing.failure, 'Missing');

    const isDirectory = await digestFile(directory);
    Assert.failed(isDirectory);
    Assert.equal(isDirectory.failure, 'IsDirectory');
});

Test.case('a file digest refuses a length it cannot give before it reads anything', async function(testContext) {
    // The path is missing, so a refusal that waited for the read would answer Missing instead of throwing.
    const missingPath = NodePath.join(testContext.temporaryDirectory(), 'absent');
    await Assert.rejects(digestFile(missingPath, { lengthInCharacters: 65 }), { name: 'RangeError' });
});

/*
 * `RIPEMD-160`'s own test vectors, from the table on its authors' page,
 * `https://homes.esat.kuleuven.be/~bosselae/ripemd160.html` ("Hash result using `RIPEMD-160`").
 */
const ripemd160Vectors: [string, string][] = [
    ['', '9c1185a5c5e9fc54612808977ee8f548b2258d31'],
    ['a', '0bdc9d2d256b3ee9daae347be6f4dc835a467ffe'],
    ['abc', '8eb208f7e05d987a9b044a8e98c6b087f15a0bfc'],
    ['message digest', '5d0689ef49d2fae572b881b123a85ffa21595f36'],
    ['abcdefghijklmnopqrstuvwxyz', 'f71c27109c692c1b56bbdceb5b9d2865b3708dbc'],
    ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '12a053384a9c0c88e405a06c27dcf49ada62eb2b'],
    ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 'b0e20b6e3116640286ed3a87a5713079b21f5189'],
    ['1234567890'.repeat(8), '9b752e45573d4b39f4dbd3323cab82bf63326bfb'],
    ['a'.repeat(1_000_000), '52783243c1697bdbe16d37f97f68f08325dc1528'],
];

Test.case("RIPEMD-160 matches every one of its authors' published results", function() {
    for(const [message, expected] of ripemd160Vectors) {
        Assert.equal(bytesToHex(ripemd160(utf8ToBytes(message))), expected, message.slice(0, 40));
    }
});

/*
 * SHA-256's "abc" from `FIPS 180-4`'s examples (`NIST`, "SHA256.pdf" in its Cryptographic Standards and
 * Guidelines examples), then the compositions built from it: twice for HASH256, and `RIPEMD-160` after it
 * for HASH160, the latter checked against the generator's well-known compressed public key, whose
 * HASH160 is in `BIP-143`'s and every P2WPKH document's examples as 751e76e8199196d454941c45d1b3a323f1433bd6.
 */
Test.case('SHA-256, double SHA-256 and HASH160 compose as Bitcoin defines them', function() {
    const abc = utf8ToBytes('abc');
    Assert.equal(bytesToHex(sha256(abc)), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    Assert.equal(bytesToHex(sha256Double(abc)), bytesToHex(sha256(sha256(abc))));
    Assert.equal(
        bytesToHex(hash160(hexToBytes('0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'))),
        '751e76e8199196d454941c45d1b3a323f1433bd6',
    );
});

Test.case("a tagged hash is SHA-256 over the tag's hash twice, then the data", function() {
    const tagHash = sha256(utf8ToBytes('BIP0340/challenge'));
    const data = hexToBytes('00112233');
    const expected = sha256(new Uint8Array([...tagHash, ...tagHash, ...data]));
    Assert.equal(bytesToHex(sha256Tagged('BIP0340/challenge', data)), bytesToHex(expected));
    // Split data hashes the same as joined data.
    Assert.equal(
        bytesToHex(sha256Tagged('BIP0340/challenge', data.subarray(0, 1), data.subarray(1))),
        bytesToHex(expected),
    );
});
