// Dependencies - Nexus
import { concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type {
    HashAdapterInterface,
    HashAlgorithmType,
    HashEncodingType,
    HashOptionsInterface,
} from '@nexus/source/encoding/hashing/Hash';
import { Hash, runWithHash } from '@nexus/source/encoding/hashing/Hash';
import { HashNativeAdapter } from '@nexus/source/encoding/hashing/hash/HashNativeAdapter';
import { HashWebCryptoAdapter } from '@nexus/source/encoding/hashing/hash/HashWebCryptoAdapter';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import {
    builtinImportsReachedFrom,
    builtinImportText,
    reasonsByPath,
} from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { Test } from '@nexus/source/testing/Test';

// The house's algorithms Web Crypto doesn't make, each by the name its refusal says.
const unmadeAlgorithmRows: readonly { readonly name: string; readonly algorithm: HashAlgorithmType }[] = [
    { name: 'SHA-224', algorithm: 'Sha224' },
    { name: 'MD5', algorithm: 'Md5' },
    { name: 'RIPEMD-160', algorithm: 'Ripemd160' },
];

/*
 * The hashes of "abc" and of nothing are the examples their standards publish: `FIPS 180-4`'s for SHA-256, SHA-224,
 * SHA-384, SHA-1 and SHA-512 (`NIST`'s "SHA256.pdf", "SHA224.pdf", "SHA384.pdf", "SHA1.pdf", "SHA512.pdf" examples),
 * RFC 1321's test suite for MD5, and `RIPEMD-160`'s authors' table for `RIPEMD-160`.
 */
interface KnownHashRowInterface {
    readonly name: string;
    readonly algorithm: HashAlgorithmType;
    readonly text: string;
    readonly hex: string;
}

Test.table<KnownHashRowInterface>(
    'a hash matches its standard',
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
        {
            name: 'SHA-384 of abc',
            algorithm: 'Sha384',
            text: 'abc',
            hex: 'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
        },
        {
            name: 'SHA-224 of abc',
            algorithm: 'Sha224',
            text: 'abc',
            hex: '23097d223405d8228642a477bda255b32aadbce4bda0b3f7e36c9da7',
        },
    ],
    async function(testContext, row) {
        Assert.equal(Hash.digest(row.text, { algorithm: row.algorithm }), row.hex);
        // Text is its UTF-8 bytes, so the bytes hash the same.
        Assert.equal(Hash.digest(utf8ToBytes(row.text), { algorithm: row.algorithm }), row.hex);
        Assert.equal(await Hash.digestAsynchronously(row.text, { algorithm: row.algorithm }), row.hex);
        // Web Crypto makes only some, and the case under Web Crypto below holds it to refusing the rest by name.
        const webCryptoMakes = !unmadeAlgorithmRows.some(function(unmade) {
            return unmade.algorithm === row.algorithm;
        });
        if(webCryptoMakes) {
            const answered = await runWithHash(HashWebCryptoAdapter, function() {
                return Hash.digestAsynchronously(row.text, { algorithm: row.algorithm });
            });
            Assert.equal(answered, row.hex);
        }
    },
);

Test.case('a hash is SHA-256 in lowercase hex unless asked otherwise', function() {
    Assert.equal(Hash.digest('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

Test.case('a hash is spelled in hex, base64 or unpadded base64url, and cut to the characters asked', function() {
    Assert.equal(Hash.digest('abc', { encoding: 'Base64' }), 'ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=');
    Assert.equal(Hash.digest('abc', { encoding: 'Base64Url' }), 'ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0');
    Assert.equal(Hash.digest('abc', { lengthInCharacters: 12 }), 'ba7816bf8f01');
    Assert.equal(Hash.digest('abc', { encoding: 'Base64Url', lengthInCharacters: 8 }), 'ungWv48B');
    // The whole length is a length like any other.
    Assert.count(Hash.digest('abc', { algorithm: 'Sha512', lengthInCharacters: 128 }), 128);
});

interface RefusedLengthRowInterface {
    readonly name: string;
    readonly encoding: HashEncodingType;
    readonly lengthInCharacters: number;
}

Test.table<RefusedLengthRowInterface>(
    'a length the hash cannot be cut to is refused as a bug',
    [
        { name: 'zero', encoding: 'Hex', lengthInCharacters: 0 },
        { name: 'past the 64 hex characters SHA-256 has', encoding: 'Hex', lengthInCharacters: 65 },
        { name: 'past the 43 base64url characters SHA-256 has', encoding: 'Base64Url', lengthInCharacters: 44 },
        { name: 'a fraction', encoding: 'Hex', lengthInCharacters: 1.5 },
        { name: 'not a number', encoding: 'Base64', lengthInCharacters: Number.NaN },
    ],
    function(testContext, row) {
        const options = { encoding: row.encoding, lengthInCharacters: row.lengthInCharacters };
        Assert.throws(() => Hash.digest('abc', options), { name: 'RangeError', message: /lengthInCharacters/ });
        Assert.throws(() => Hash.start().finish(options), { name: 'RangeError', message: /lengthInCharacters/ });
    },
);

Test.case('Hash.digestBytes answers the hash itself, as plain bytes of their own', function() {
    const bytes = Hash.digestBytes('abc', { algorithm: 'Sha1' });
    Assert.equal(bytes.length, 20);
    Assert.equal(bytes[0], 0xa9);
    Assert.true(bytes.buffer.byteLength === 20, 'the bytes are not a view into a larger pool');
    Assert.equal(Hash.digestBytes('').length, 32);
});

Test.case('a hash started and given pieces answers as the whole would', function() {
    const whole = utf8ToBytes('the quick brown fox jumps over the lazy dog');
    const pieced = Hash.start({ algorithm: 'Sha512' });
    pieced.add(whole.subarray(0, 3));
    pieced.add('');
    pieced.add(whole.subarray(3, 20));
    pieced.add(whole.subarray(20));
    Assert.equal(
        pieced.finish({ encoding: 'Base64' }),
        Hash.digest(whole, { algorithm: 'Sha512', encoding: 'Base64' }),
    );

    const asBytes = Hash.start();
    asBytes.add('abc');
    Assert.equal(asBytes.finishBytes(), Hash.digestBytes('abc'));
});

Test.case('a snapshot reads the hash so far and lets more pieces follow', function() {
    const inProgress = Hash.start({ algorithm: 'Sha1' });
    inProgress.add('ab');
    Assert.equal(inProgress.snapshot(), Hash.digest('ab', { algorithm: 'Sha1' }));
    inProgress.add('c');
    Assert.equal(
        inProgress.snapshot({ encoding: 'Base64' }),
        Hash.digest('abc', { algorithm: 'Sha1', encoding: 'Base64' }),
    );
    Assert.equal(inProgress.finish(), Hash.digest('abc', { algorithm: 'Sha1' }));
    Assert.throws(() => inProgress.snapshot(), { name: 'BugError', message: /after it finished/ });
});

Test.case('a finish refused for its length leaves the hash open for one that asks rightly', function() {
    const inProgress = Hash.start();
    inProgress.add('abc');
    Assert.throws(() => inProgress.finish({ lengthInCharacters: 65 }), { name: 'RangeError' });
    Assert.equal(inProgress.finish({ lengthInCharacters: 64 }), Hash.digest('abc'));
});

Test.case('a started hash used after it finished is refused as a bug', function() {
    const finished = Hash.start();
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
 * The framing is each field's length in bytes, eight bytes big-endian, then its bytes. The expected hash is
 * SHA-256 over exactly 00 00 00 00 00 00 00 01 61 00 00 00 00 00 00 00 01 62, worked out apart from this module.
 */
Test.case('fields are hashed with each one framed by its length', function() {
    Assert.equal(Hash.digestFields(['a', 'b']), '3c9d591045bc8876f9d0399bbfb05c6a412096e906f73278f98406cd5dca86df');
    // Text is its UTF-8 bytes, so a field given as either hashes the same.
    Assert.equal(Hash.digestFields([utf8ToBytes('a'), 'b']), Hash.digestFields(['a', 'b']));
    // No fields is nothing at all; one empty field is its length, zero.
    Assert.equal(Hash.digestFields([]), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    Assert.equal(Hash.digestFields(['']), 'af5570f5a1810b7af78caf4bc70a660f0df51e42baf91d4de5b2328de0e83dfc');
    Assert.equal(
        Hash.digestFields(['a', 'b'], { algorithm: 'Md5', encoding: 'Base64Url', lengthInCharacters: 10 }),
        Hash.digest(
            concatenateBytes([
                new Uint8Array([0, 0, 0, 0, 0, 0, 0, 1, 0x61]),
                new Uint8Array([0, 0, 0, 0, 0, 0, 0, 1, 0x62]),
            ]),
            { algorithm: 'Md5', encoding: 'Base64Url', lengthInCharacters: 10 },
        ),
    );
});

Test.case('fields with the same joined text can have different hashes', function() {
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
    const hashes = new Set(fieldLists.map((fields) => Hash.digestFields(fields)));
    Assert.count(hashes, fieldLists.length);
});

Test.case('preserves the published JSON hash of integer-keyed objects at every depth', function() {
    Assert.equal(
        Hash.digestJson({ a: { '11': 'eleven', '2': 'two' }, '10': 1, '9': 2 }),
        '86044fff9728e0e0c0912924981edd91e6b637effce0af7b64d297bf5e95a906',
    );
});

Test.case('a JSON value hashes the same whatever order its keys were written in', function() {
    const written = { b: [2, 3], a: 1, c: { e: 'f', d: null } };
    const reordered = { c: { d: null, e: 'f' }, a: 1, b: [2, 3] };
    // SHA-256 of {"a":1,"b":[2,3],"c":{"d":null,"e":"f"}}, worked out apart from this module.
    Assert.equal(Hash.digestJson(written), '13faf4d602f3db6a6c63e5f8b7cc5ddec988efd0dc7523e5b909f26b3a55ef93');
    Assert.equal(Hash.digestJson(reordered), Hash.digestJson(written));
    // An array's order is its meaning, so it is kept.
    Assert.notEqual(Hash.digestJson({ b: [3, 2], a: 1, c: { d: null, e: 'f' } }), Hash.digestJson(written));
    // A member that is undefined is no member, as JSON reads it.
    Assert.equal(Hash.digestJson({ a: 1, gone: undefined }), Hash.digestJson({ a: 1 }));
    Assert.equal(
        Hash.digestJson('abc', { algorithm: 'Sha1', lengthInCharacters: 6 }),
        Hash.digest('"abc"', { algorithm: 'Sha1', lengthInCharacters: 6 }),
    );
});

interface RefusedJsonRowInterface {
    readonly name: string;
    readonly value: unknown;
    readonly message: RegExp;
}

const cycle: { self?: unknown } = {};
cycle.self = cycle;

// An array with a hole at index 1, which JSON writes as null: only the slots on either side are ever assigned.
const holed: number[] = [];
holed[0] = 1;
holed[2] = 3;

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
        { name: 'a hole in an array', value: holed, message: /\[1\] is undefined/ },
        { name: 'undefined itself', value: undefined, message: /the value is undefined/ },
        { name: 'a bigint, which JSON cannot write', value: { a: 1n }, message: /\.a is a bigint/ },
        { name: 'a function', value: { toJSON: () => 'x' }, message: /\.toJSON is a function/ },
        { name: 'a value inside itself', value: cycle, message: /\.self holds itself/ },
    ],
    function(testContext, row) {
        Assert.throws(() => Hash.digestJson(row.value), { name: 'TypeError', message: row.message });
    },
);

Test.case('a value that appears twice but never inside itself is hashed', function() {
    const shared = { a: 1 };
    Assert.equal(
        Hash.digestJson({ first: shared, second: shared }),
        Hash.digestJson({ first: { a: 1 }, second: { a: 1 } }),
    );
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
        Assert.equal(Hash.digest(message, { algorithm: 'Ripemd160' }), expected, message.slice(0, 40));
    }
});

interface AdapterRowInterface {
    readonly name: string;
    readonly adapter: HashAdapterInterface;
}

// The engines a hash is made with: node:crypto's, Node's, and Web Crypto's, a Worker's and a page's, which Node has too.
const adapterRows: readonly AdapterRowInterface[] = [
    { name: 'node:crypto', adapter: HashNativeAdapter },
    { name: 'Web Crypto', adapter: HashWebCryptoAdapter },
];

// Bytes no text spells, the same on every run: each byte a step of 31 from the one before.
const steppedBytes = Uint8Array.from({ length: 1_000 }, function(unused, index) {
    return (index * 31 + 7) % 256;
});

// The algorithms, spellings and lengths each asynchronous twin is held to, the algorithms all ones Web Crypto makes.
const twinOptions: readonly HashOptionsInterface[] = [
    {},
    { algorithm: 'Sha256', encoding: 'Base64' },
    { algorithm: 'Sha256', encoding: 'Base64Url', lengthInCharacters: 16 },
    { algorithm: 'Sha512', encoding: 'Base64Url' },
    { algorithm: 'Sha384', encoding: 'Base64', lengthInCharacters: 40 },
    { algorithm: 'Sha1', encoding: 'Hex', lengthInCharacters: 12 },
];

Test.table(
    'the asynchronous twins answer as the synchronous calls do, in every spelling and length',
    adapterRows,
    async function(testContext, row) {
        const value = { b: [2, 3], a: 'the house hashes alike', c: { d: null } };
        const answered = await runWithHash(row.adapter, function() {
            return Promise.all(
                twinOptions.map(function(options) {
                    return Promise.all([
                        Hash.digestAsynchronously(steppedBytes, options),
                        Hash.digestAsynchronously('the house hashes alike', options),
                        Hash.digestBytesAsynchronously(steppedBytes, options),
                        Hash.digestFieldsAsynchronously(['a', steppedBytes, ''], options),
                        Hash.digestJsonAsynchronously(value, options),
                    ]);
                }),
            );
        });
        Assert.equal(
            answered,
            twinOptions.map(function(options) {
                return [
                    Hash.digest(steppedBytes, options),
                    Hash.digest('the house hashes alike', options),
                    Hash.digestBytes(steppedBytes, options),
                    Hash.digestFields(['a', steppedBytes, ''], options),
                    Hash.digestJson(value, options),
                ];
            }),
        );
    },
);

Test.table(
    'an asynchronous hash of bytes reads the view, never the whole buffer, nor a shared buffer Web Crypto refuses',
    adapterRows,
    async function(testContext, row) {
        const view = steppedBytes.subarray(100, 300);
        const shared = new Uint8Array(new SharedArrayBuffer(steppedBytes.length));
        shared.set(steppedBytes);
        const answered = await runWithHash(row.adapter, async function() {
            return [await Hash.digestAsynchronously(view), await Hash.digestAsynchronously(shared)];
        });
        Assert.equal(answered, [Hash.digest(Uint8Array.from(view)), Hash.digest(steppedBytes)]);
    },
);

Test.table(
    'an asynchronous hash in bytes answers plain bytes of their own',
    adapterRows,
    async function(testContext, row) {
        const bytes = await runWithHash(row.adapter, function() {
            return Hash.digestBytesAsynchronously('abc', { algorithm: 'Sha1' });
        });
        Assert.equal(bytes.length, 20);
        Assert.equal(bytes[0], 0xa9);
        Assert.true(bytes.buffer.byteLength === 20, 'the bytes are not a view into a larger pool');
    },
);

Test.table(
    'an asynchronous twin rejects as a bug what its synchronous call throws for',
    adapterRows,
    async function(testContext, row) {
        await runWithHash(row.adapter, async function() {
            await Assert.rejects(Hash.digestAsynchronously('abc', { lengthInCharacters: 65 }), {
                name: 'RangeError',
                message: /^Hash\.digestAsynchronously takes a lengthInCharacters/u,
            });
            await Assert.rejects(Hash.digestFieldsAsynchronously(['abc'], { lengthInCharacters: 0 }), {
                name: 'RangeError',
                message: /^Hash\.digestFieldsAsynchronously takes a lengthInCharacters/u,
            });
            await Assert.rejects(Hash.digestJsonAsynchronously({ at: new Date(0) }), {
                name: 'TypeError',
                message: /^Hash\.digestJsonAsynchronously takes JSON, and \.at is \[object Date\]/u,
            });
        });
    },
);

Test.group('under Web Crypto', function() {
    Test.case('refuses each synchronous call as a bug, naming the asynchronous twins', function() {
        runWithHash(HashWebCryptoAdapter, function() {
            const calls: readonly (readonly [string, () => unknown])[] = [
                ['Hash.digestAsynchronously', () => Hash.digest('abc')],
                ['Hash.digestBytesAsynchronously', () => Hash.digestBytes('abc')],
                ['Hash.digestFieldsAsynchronously', () => Hash.digestFields(['abc'])],
                ['Hash.digestJsonAsynchronously', () => Hash.digestJson({ a: 1 })],
            ];
            for(const [twin, call] of calls) {
                Assert.throws(
                    call,
                    { name: 'BugError', message: new RegExp(`answers only asynchronously; .*${twin}`, 'u') },
                    twin,
                );
            }
        });
    });

    Test.case('refuses a hash made from pieces, naming the asynchronous hash to call instead', function() {
        runWithHash(HashWebCryptoAdapter, function() {
            Assert.throws(() => Hash.start(), {
                name: 'BugError',
                message: /^Hash\.start hashes pieces as they arrive, .*Hash\.digestAsynchronously/u,
            });
        });
    });

    Test.table(
        'refuses an algorithm Web Crypto does not make by name, in either form',
        unmadeAlgorithmRows,
        async function(testContext, row) {
            const refusal = { name: 'BugError', message: new RegExp(`^${row.name} isn't made by Web Crypto`, 'u') };
            await runWithHash(HashWebCryptoAdapter, async function() {
                Assert.throws(() => Hash.digest('abc', { algorithm: row.algorithm }), refusal);
                Assert.throws(() => Hash.start({ algorithm: row.algorithm }), refusal);
                await Assert.rejects(Hash.digestAsynchronously('abc', { algorithm: row.algorithm }), refusal);
            });
        },
    );
});

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..', '..');

Test.table(
    'loads no module built into Node beyond what the environment allows, so a Worker lacking Node compatibility loads it',
    [
        { name: 'Hash', module: 'source/encoding/hashing/Hash.ts' },
        { name: 'its Web Crypto adapter', module: 'source/encoding/hashing/hash/HashWebCryptoAdapter.ts' },
    ],
    function(testContext, row) {
        const environmentNodeImports = File.readText(
            Path.join(nexusRoot, 'source', 'environment', 'tests', 'EnvironmentNodeImports.json'),
        );
        Assert.succeeded(environmentNodeImports);
        const allowed = reasonsByPath(environmentNodeImports.text, 'environment/tests/EnvironmentNodeImports.json');

        Assert.empty(
            builtinImportsReachedFrom(nexusRoot, row.module)
                .filter(function(builtinImport) {
                    return !allowed.has(builtinImport.module);
                })
                .map(builtinImportText),
            `${row.module} hashes in a Worker and a page, so nothing it loads may load a module built into Node`,
        );
    },
);
