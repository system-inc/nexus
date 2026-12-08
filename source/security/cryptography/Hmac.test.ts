// Dependencies - Nexus
import { bytesToHex, hexToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { HashEncodingType } from '@nexus/source/encoding/hashing/Hash';
import { Assert } from '@nexus/source/errors/Assert';
import { hmac, hmacBytes, hmacSha512, pbkdf2HmacSha512 } from '@nexus/source/security/cryptography/Hmac';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import rfc4231 from './tests/Rfc4231HmacSha512.json' with { type: 'json' };

/*
 * The HMAC cases are RFC 4231's test case 2 for HMAC-SHA256 and RFC 2202's test case 2 for HMAC-SHA1, whose key is
 * "Jefe" and whose data is "what do ya want for nothing?".
 */
Test.case('an HMAC matches its RFC, in any spelling a digest takes', function() {
    const data = 'what do ya want for nothing?';
    Assert.equal(hmac('Jefe', data), '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
    Assert.equal(
        hmac(utf8ToBytes('Jefe'), utf8ToBytes(data), { algorithm: 'Sha1' }),
        'effcdf6ae5eb2fa2d27416d5f184df9c259a7c79',
    );
    Assert.equal(hmac('Jefe', data, { algorithm: 'Sha1', encoding: 'Base64' }), '7/zfauXrL6LSdBbV8YTfnCWafHk=');
    Assert.equal(hmac('Jefe', data, { lengthInCharacters: 8 }), '5bdcc146');
    const bytes = hmacBytes('Jefe', data);
    Assert.equal(bytes.length, 32);
    Assert.equal(bytes[0], 0x5b);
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
        Assert.throws(() => hmac('key', 'abc', options), { name: 'RangeError', message: /lengthInCharacters/ });
    },
);

Test.case('HMAC-SHA512 matches every RFC 4231 case', function() {
    for(const testCase of rfc4231.cases) {
        const result = bytesToHex(hmacSha512(hexToBytes(testCase.key), hexToBytes(testCase.data)));
        Assert.equal(result.slice(0, testCase.hmacSha512.length), testCase.hmacSha512, `case ${testCase.case}`);
    }
});

/*
 * `BIP-39`'s own vector: the mnemonic "abandon" eleven times then "about", with the passphrase "TREZOR", stretched
 * from the salt "mnemonic" and the passphrase over 2048 rounds to the 64-byte seed its test vectors publish.
 */
Test.case('PBKDF2 over HMAC-SHA512 gives the seed BIP-39 publishes', function() {
    const mnemonic = [...Array.from({ length: 11 }, () => 'abandon'), 'about'].join(' ');
    const seed = pbkdf2HmacSha512(utf8ToBytes(mnemonic), utf8ToBytes('mnemonicTREZOR'), 2048, 64);
    Assert.equal(
        bytesToHex(seed),
        'c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04',
    );
    Assert.true(seed.buffer.byteLength === 64, 'the seed is not a view into a larger pool');
});
