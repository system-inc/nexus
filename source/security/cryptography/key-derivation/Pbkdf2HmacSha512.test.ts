// Dependencies - Nexus
import { bytesToHex, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { pbkdf2HmacSha512 } from '@nexus/source/security/cryptography/key-derivation/Pbkdf2HmacSha512';
import { Test } from '@nexus/source/testing/Test';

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
