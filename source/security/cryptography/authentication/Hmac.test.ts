// Dependencies - Nexus
import { bytesToHex, hexToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type {
    HashAlgorithmOptionsInterface,
    HashAlgorithmType,
    HashEncodingType,
    HashInputType,
    HashOptionsInterface,
} from '@nexus/source/encoding/hashing/Hash';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import {
    builtinImportsReachedFrom,
    builtinImportText,
    reasonsByPath,
} from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import type { HmacAdapterInterface } from '@nexus/source/security/cryptography/authentication/Hmac';
import { Hmac, runWithHmac } from '@nexus/source/security/cryptography/authentication/Hmac';
import { HmacNativeAdapter } from '@nexus/source/security/cryptography/authentication/hmac/HmacNativeAdapter';
import { HmacWebCryptoAdapter } from '@nexus/source/security/cryptography/authentication/hmac/HmacWebCryptoAdapter';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import rfc4231 from './tests/Rfc4231HmacSha512.json' with { type: 'json' };

/*
 * The key and data of RFC 4231's test case 2 for HMAC-SHA256 and RFC 2202's test case 2 for HMAC-SHA1, whose key is
 * "Jefe" and whose data is "what do ya want for nothing?".
 */
const key = 'Jefe';
const data = 'what do ya want for nothing?';

Test.case('an HMAC matches its RFC, in any spelling a hash takes', function() {
    Assert.equal(Hmac.sign('Jefe', data), '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
    Assert.equal(
        Hmac.sign(utf8ToBytes('Jefe'), utf8ToBytes(data), { algorithm: 'Sha1' }),
        'effcdf6ae5eb2fa2d27416d5f184df9c259a7c79',
    );
    Assert.equal(Hmac.sign('Jefe', data, { algorithm: 'Sha1', encoding: 'Base64' }), '7/zfauXrL6LSdBbV8YTfnCWafHk=');
    Assert.equal(Hmac.sign('Jefe', data, { lengthInCharacters: 8 }), '5bdcc146');
    const bytes = Hmac.signBytes('Jefe', data);
    Assert.equal(bytes.length, 32);
    Assert.equal(bytes[0], 0x5b);
});

// RFC 4231's test case 2 over SHA-384 and SHA-224, with the same key and data.
const rfc4231CaseTwoSha384 =
    'af45d2e376484031617f78d2b58a6b1b9c7ef464f5a01b47e42ec3736322445e8e2240ca5e69e2c78b3239ecfab21649';
const rfc4231CaseTwoSha224 = 'a30e01098bc6dbbf45690f3a7e9e6d0f8bbea2a39e6148008fd05e44';

Test.case('an HMAC over SHA-384 and SHA-224 matches RFC 4231', async function() {
    Assert.equal(Hmac.sign(key, data, { algorithm: 'Sha384' }), rfc4231CaseTwoSha384);
    Assert.equal(Hmac.sign(key, data, { algorithm: 'Sha224' }), rfc4231CaseTwoSha224);
    Assert.equal(await Hmac.signAsynchronously(key, data, { algorithm: 'Sha224' }), rfc4231CaseTwoSha224);
    // Web Crypto makes HMAC over SHA-384 and refuses SHA-224, as the case under Web Crypto below holds it to.
    const answered = await runWithHmac(HmacWebCryptoAdapter, function() {
        return Hmac.signAsynchronously(key, data, { algorithm: 'Sha384' });
    });
    Assert.equal(answered, rfc4231CaseTwoSha384);
});

interface RefusedLengthRowInterface {
    readonly name: string;
    readonly encoding: HashEncodingType;
    readonly lengthInCharacters: number;
}

Test.table<RefusedLengthRowInterface>(
    'a length the HMAC cannot be cut to is refused as a bug',
    [
        { name: 'zero', encoding: 'Hex', lengthInCharacters: 0 },
        { name: 'past the 64 hex characters HMAC-SHA256 has', encoding: 'Hex', lengthInCharacters: 65 },
        { name: 'past the 43 base64url characters HMAC-SHA256 has', encoding: 'Base64Url', lengthInCharacters: 44 },
        { name: 'a fraction', encoding: 'Hex', lengthInCharacters: 1.5 },
        { name: 'not a number', encoding: 'Base64', lengthInCharacters: Number.NaN },
    ],
    function(testContext, row) {
        const options = { encoding: row.encoding, lengthInCharacters: row.lengthInCharacters };
        Assert.throws(() => Hmac.sign('key', 'abc', options), { name: 'RangeError', message: /lengthInCharacters/ });
    },
);

interface AdapterRowInterface {
    readonly name: string;
    readonly adapter: HmacAdapterInterface;
}

// The engines an HMAC is made with: node:crypto's, Node's, and Web Crypto's, a Worker's and a page's, which Node has too.
const adapterRows: readonly AdapterRowInterface[] = [
    { name: 'node:crypto', adapter: HmacNativeAdapter },
    { name: 'Web Crypto', adapter: HmacWebCryptoAdapter },
];

Test.table('an asynchronous HMAC matches its RFC', adapterRows, async function(testContext, row) {
    const answered = await runWithHmac(row.adapter, async function() {
        return [
            await Hmac.signAsynchronously(key, data),
            await Hmac.signAsynchronously(utf8ToBytes(key), utf8ToBytes(data), { algorithm: 'Sha1' }),
        ];
    });
    Assert.equal(answered, [
        '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
        'effcdf6ae5eb2fa2d27416d5f184df9c259a7c79',
    ]);
});

Test.table('a length the HMAC cannot be cut to rejects as a bug', adapterRows, async function(testContext, row) {
    await runWithHmac(row.adapter, async function() {
        await Assert.rejects(Hmac.signAsynchronously(key, data, { lengthInCharacters: 65 }), {
            name: 'RangeError',
            message: /^Hmac\.signAsynchronously takes a lengthInCharacters/u,
        });
    });
});

Test.case('HMAC-SHA512 matches every RFC 4231 case', function() {
    for(const testCase of rfc4231.cases) {
        const result = bytesToHex(
            Hmac.signBytes(hexToBytes(testCase.key), hexToBytes(testCase.data), { algorithm: 'Sha512' }),
        );
        Assert.equal(result.slice(0, testCase.hmacSha512.length), testCase.hmacSha512, `case ${testCase.case}`);
    }
});

Test.table('an asynchronous HMAC-SHA512 matches every RFC 4231 case', adapterRows, async function(testContext, row) {
    const signatures = await runWithHmac(row.adapter, function() {
        return Promise.all(
            rfc4231.cases.map(function(testCase) {
                return Hmac.signBytesAsynchronously(hexToBytes(testCase.key), hexToBytes(testCase.data), {
                    algorithm: 'Sha512',
                });
            }),
        );
    });
    rfc4231.cases.forEach(function(testCase, index) {
        const result = bytesToHex(signatures[index] ?? new Uint8Array(0));
        Assert.equal(result.slice(0, testCase.hmacSha512.length), testCase.hmacSha512, `case ${testCase.case}`);
    });
});

// What a webhook signs, to check a signature the way a webhook's receiver does.
const signedPayload = '1765484297.{"id":"evt_1","type":"invoice.paid"}';

// The algorithms, spellings and lengths the asynchronous HMAC is held to, the algorithms all ones Web Crypto makes.
const twinOptions: readonly HashOptionsInterface[] = [
    {},
    { algorithm: 'Sha256', encoding: 'Base64' },
    { algorithm: 'Sha512', encoding: 'Base64Url', lengthInCharacters: 20 },
    { algorithm: 'Sha384', encoding: 'Hex' },
    { algorithm: 'Sha1', encoding: 'Hex' },
];

Test.table(
    'an asynchronous HMAC equals the synchronous one, in every spelling and length',
    adapterRows,
    async function(testContext, row) {
        const answered = await runWithHmac(row.adapter, function() {
            return Promise.all(
                twinOptions.map(function(options) {
                    return Hmac.signAsynchronously('whsec_test', signedPayload, options);
                }),
            );
        });
        Assert.equal(
            answered,
            twinOptions.map(function(options) {
                return Hmac.sign('whsec_test', signedPayload, options);
            }),
        );
    },
);

Test.table(
    'Hmac.signBytesAsynchronously chains as AWS Signature Version 4 does, equal to Hmac.signBytes',
    adapterRows,
    async function(testContext, row) {
        const regionKey = await runWithHmac(row.adapter, async function() {
            const dateKey = await Hmac.signBytesAsynchronously('AWS4secret', '20261212');
            return Hmac.signBytesAsynchronously(dateKey, 'auto');
        });
        Assert.equal(regionKey, Hmac.signBytes(Hmac.signBytes('AWS4secret', '20261212'), 'auto'));
        Assert.true(regionKey.buffer.byteLength === 32, 'the bytes are not a view into a larger pool');
    },
);

// A way to verify a signature: Hmac.verify itself, or its twin under an adapter, each answered as a promise.
interface VerifyRowInterface {
    readonly name: string;
    readonly verify: (
        signatureKey: string,
        input: string,
        signature: Uint8Array | string,
        options?: HashAlgorithmOptionsInterface,
    ) => Promise<boolean>;
    readonly equal: (presented: HashInputType, expected: HashInputType) => Promise<boolean>;
}

const verifyRows: readonly VerifyRowInterface[] = [
    {
        name: 'Hmac.verify',
        verify: async function(signatureKey, input, signature, options) {
            return Hmac.verify(signatureKey, input, signature, options);
        },
        equal: async function(presented, expected) {
            return Hmac.equalInConstantTime(presented, expected);
        },
    },
    ...adapterRows.map(function(adapterRow): VerifyRowInterface {
        return {
            name: `Hmac.verifyAsynchronously under ${adapterRow.name}`,
            verify: function(signatureKey, input, signature, options) {
                return runWithHmac(adapterRow.adapter, function() {
                    return Hmac.verifyAsynchronously(signatureKey, input, signature, options);
                });
            },
            equal: function(presented, expected) {
                return runWithHmac(adapterRow.adapter, function() {
                    return Hmac.equalInConstantTimeAsynchronously(presented, expected);
                });
            },
        };
    }),
];

Test.group('verifying a signature', function() {
    Test.table(
        'takes the signature as bytes or as hex text in either case',
        verifyRows,
        async function(testContext, row) {
            const signature = Hmac.signBytes('whsec_test', signedPayload);
            Assert.true(await row.verify('whsec_test', signedPayload, signature));
            Assert.true(await row.verify('whsec_test', signedPayload, bytesToHex(signature)));
            Assert.true(await row.verify('whsec_test', signedPayload, bytesToHex(signature).toUpperCase()));
        },
    );

    Test.table(
        'refuses a forgery, another key, another body, or a signature cut short',
        verifyRows,
        async function(testContext, row) {
            const signature = Hmac.signBytes('whsec_test', signedPayload);
            const forged = Uint8Array.from(signature);
            forged[31] = (forged[31] ?? 0) ^ 1;

            Assert.false(await row.verify('whsec_test', signedPayload, forged));
            Assert.false(await row.verify('whsec_other', signedPayload, signature));
            Assert.false(await row.verify('whsec_test', `${signedPayload} `, signature));
            Assert.false(await row.verify('whsec_test', signedPayload, signature.subarray(0, 16)));
        },
    );

    Test.table(
        'answers false for signature text that is not hex, never throwing on what a request sent',
        verifyRows,
        async function(testContext, row) {
            const texts = ['zz', 'abc', ' 5bdc', 'v1=5bdc', ''];
            const verified = await Promise.all(
                texts.map(function(text) {
                    return row.verify('whsec_test', signedPayload, text);
                }),
            );
            Assert.equal(verified, [false, false, false, false, false]);
        },
    );

    Test.table('verifies over the algorithm asked', verifyRows, async function(testContext, row) {
        const signature = Hmac.signBytes('whsec_test', signedPayload, { algorithm: 'Sha512' });
        Assert.true(await row.verify('whsec_test', signedPayload, signature, { algorithm: 'Sha512' }));
        Assert.false(await row.verify('whsec_test', signedPayload, signature));
    });
});

Test.table(
    'comparing in constant time answers whether two texts or byte strings are the same',
    verifyRows,
    async function(testContext, row) {
        const answers = await Promise.all([
            row.equal('whsec_token', 'whsec_token'),
            row.equal(utf8ToBytes('whsec_token'), 'whsec_token'),
            row.equal('', ''),
            row.equal('whsec_tokem', 'whsec_token'),
            row.equal('whsec_toke', 'whsec_token'),
            row.equal('whsec_token ', 'whsec_token'),
            row.equal('', 'whsec_token'),
        ]);
        Assert.equal(answers, [true, true, true, false, false, false, false]);
    },
);

Test.group('under Web Crypto', function() {
    Test.case('refuses each synchronous call as a bug, naming the asynchronous twins', function() {
        runWithHmac(HmacWebCryptoAdapter, function() {
            const calls: readonly (readonly [string, () => unknown])[] = [
                ['Hmac.signAsynchronously', () => Hmac.sign(key, data)],
                ['Hmac.signBytesAsynchronously', () => Hmac.signBytes(key, data)],
                ['Hmac.verifyAsynchronously', () => Hmac.verify(key, data, '5bdc')],
                ['Hmac.equalInConstantTimeAsynchronously', () => Hmac.equalInConstantTime('a', 'a')],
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

    Test.table(
        'refuses an algorithm Web Crypto does not make by name, in either form',
        [
            { name: 'SHA-224', algorithm: 'Sha224' },
            { name: 'MD5', algorithm: 'Md5' },
            { name: 'RIPEMD-160', algorithm: 'Ripemd160' },
        ] satisfies readonly { readonly name: string; readonly algorithm: HashAlgorithmType }[],
        async function(testContext, row) {
            const refusal = { name: 'BugError', message: new RegExp(`^${row.name} isn't made by Web Crypto`, 'u') };
            await runWithHmac(HmacWebCryptoAdapter, async function() {
                Assert.throws(() => Hmac.sign(key, data, { algorithm: row.algorithm }), refusal);
                await Assert.rejects(Hmac.signAsynchronously(key, data, { algorithm: row.algorithm }), refusal);
                await Assert.rejects(
                    Hmac.verifyAsynchronously(key, data, '5bdc', { algorithm: row.algorithm }),
                    refusal,
                );
            });
        },
    );
});

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..', '..', '..');

Test.table(
    'loads no module built into Node beyond what the environment allows, so a Worker lacking Node compatibility loads it',
    [
        { name: 'Hmac', module: 'source/security/cryptography/authentication/Hmac.ts' },
        {
            name: 'its Web Crypto adapter',
            module: 'source/security/cryptography/authentication/hmac/HmacWebCryptoAdapter.ts',
        },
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
            `${row.module} signs in a Worker and a page, so nothing it loads may load a module built into Node`,
        );
    },
);
