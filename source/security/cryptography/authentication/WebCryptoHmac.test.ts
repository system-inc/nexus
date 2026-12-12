// Dependencies - Nexus
import { bytesToHex, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { HashEncodingType } from '@nexus/source/encoding/hashing/HashOptions';
import type { WebCryptoHashAlgorithmType } from '@nexus/source/encoding/hashing/WebCryptoHash';
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { builtinImportsReachedFrom, builtinImportText } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { hmac, hmacBytes } from '@nexus/source/security/cryptography/authentication/Hmac';
import {
    equalInConstantTimeAsynchronously,
    hmacAsynchronously,
    hmacBytesAsynchronously,
    verifyHmacAsynchronously,
} from '@nexus/source/security/cryptography/authentication/WebCryptoHmac';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..', '..', '..');

// The key and data of RFC 4231's and RFC 2202's test case 2, which Hmac.test.ts holds Hmac.ts to.
const key = 'Jefe';
const data = 'what do ya want for nothing?';

// What a webhook signs, to check a signature the way a webhook's receiver does.
const signedPayload = '1765484297.{"id":"evt_1","type":"invoice.paid"}';

Test.case('an HMAC matches its RFC', async function() {
    Assert.equal(
        await hmacAsynchronously(key, data),
        '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
    Assert.equal(
        await hmacAsynchronously(utf8ToBytes(key), utf8ToBytes(data), { algorithm: 'Sha1' }),
        'effcdf6ae5eb2fa2d27416d5f184df9c259a7c79',
    );
});

interface SameAsHmacRowInterface {
    readonly name: string;
    readonly algorithm: WebCryptoHashAlgorithmType;
    readonly encoding: HashEncodingType;
    readonly lengthInCharacters?: number;
}

Test.table<SameAsHmacRowInterface>(
    'an HMAC equals the one Hmac.ts makes of the same, in every spelling and length',
    [
        { name: 'SHA-256 in hex', algorithm: 'Sha256', encoding: 'Hex' },
        { name: 'SHA-256 in base64', algorithm: 'Sha256', encoding: 'Base64' },
        { name: 'SHA-512 in base64url, cut to 20', algorithm: 'Sha512', encoding: 'Base64Url', lengthInCharacters: 20 },
        { name: 'SHA-1 in hex', algorithm: 'Sha1', encoding: 'Hex' },
    ],
    async function(testContext, row) {
        const options = {
            algorithm: row.algorithm,
            encoding: row.encoding,
            lengthInCharacters: row.lengthInCharacters,
        };
        Assert.equal(
            await hmacAsynchronously('whsec_test', signedPayload, options),
            hmac('whsec_test', signedPayload, options),
        );
    },
);

Test.case('hmacBytesAsynchronously chains as AWS Signature Version 4 does, equal to Hmac.ts', async function() {
    const dateKey = await hmacBytesAsynchronously('AWS4secret', '20261212');
    const regionKey = await hmacBytesAsynchronously(dateKey, 'auto');
    Assert.equal(regionKey, hmacBytes(hmacBytes('AWS4secret', '20261212'), 'auto'));
    Assert.true(regionKey.buffer.byteLength === 32, 'the bytes are not a view into a larger pool');
});

Test.case('a length the HMAC cannot be cut to rejects as a bug', async function() {
    await Assert.rejects(hmacAsynchronously(key, data, { lengthInCharacters: 65 }), {
        name: 'RangeError',
        message: /hmacAsynchronously takes a lengthInCharacters/,
    });
});

Test.group('verifyHmacAsynchronously', function() {
    Test.case('takes the signature as bytes or as hex text in either case', async function() {
        const signature = hmacBytes('whsec_test', signedPayload);
        Assert.true(await verifyHmacAsynchronously('whsec_test', signedPayload, signature));
        Assert.true(await verifyHmacAsynchronously('whsec_test', signedPayload, bytesToHex(signature)));
        Assert.true(await verifyHmacAsynchronously('whsec_test', signedPayload, bytesToHex(signature).toUpperCase()));
    });

    Test.case('refuses a forgery, another key, another body, or a signature cut short', async function() {
        const signature = hmacBytes('whsec_test', signedPayload);
        const forged = Uint8Array.from(signature);
        forged[31] = (forged[31] ?? 0) ^ 1;

        Assert.false(await verifyHmacAsynchronously('whsec_test', signedPayload, forged));
        Assert.false(await verifyHmacAsynchronously('whsec_other', signedPayload, signature));
        Assert.false(await verifyHmacAsynchronously('whsec_test', `${signedPayload} `, signature));
        Assert.false(await verifyHmacAsynchronously('whsec_test', signedPayload, signature.subarray(0, 16)));
    });

    Test.case(
        'answers false for signature text that is not hex, never throwing on what a request sent',
        async function() {
            const texts = ['zz', 'abc', ' 5bdc', 'v1=5bdc', ''];
            const verified = await Promise.all(
                texts.map(function(text) {
                    return verifyHmacAsynchronously('whsec_test', signedPayload, text);
                }),
            );
            Assert.equal(verified, [false, false, false, false, false]);
        },
    );

    Test.case('verifies over the algorithm asked', async function() {
        const signature = hmacBytes('whsec_test', signedPayload, { algorithm: 'Sha512' });
        Assert.true(await verifyHmacAsynchronously('whsec_test', signedPayload, signature, { algorithm: 'Sha512' }));
        Assert.false(await verifyHmacAsynchronously('whsec_test', signedPayload, signature));
    });
});

Test.case('equalInConstantTimeAsynchronously answers whether two texts or byte strings are the same', async function() {
    const answers = await Promise.all([
        equalInConstantTimeAsynchronously('whsec_token', 'whsec_token'),
        equalInConstantTimeAsynchronously(utf8ToBytes('whsec_token'), 'whsec_token'),
        equalInConstantTimeAsynchronously('', ''),
        equalInConstantTimeAsynchronously('whsec_tokem', 'whsec_token'),
        equalInConstantTimeAsynchronously('whsec_toke', 'whsec_token'),
        equalInConstantTimeAsynchronously('whsec_token ', 'whsec_token'),
        equalInConstantTimeAsynchronously('', 'whsec_token'),
    ]);
    Assert.equal(answers, [true, true, true, false, false, false, false]);
});

Test.case('loads no module built into Node, so a Worker lacking Node compatibility loads it', function() {
    Assert.empty(
        builtinImportsReachedFrom(nexusRoot, 'source/security/cryptography/authentication/WebCryptoHmac.ts').map(
            builtinImportText,
        ),
        'WebCryptoHmac.ts is the HMAC for where Node is not, so nothing it loads may load a module built into Node',
    );
});
