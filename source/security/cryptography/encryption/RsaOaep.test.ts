// Dependencies - Node
import * as NodeCrypto from 'node:crypto';

// Dependencies - Nexus
import { bytesToBase64Url, bytesToHex, hexToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import {
    type RsaJsonWebKeyInterface,
    rsaOaepEncrypt,
    type RsaOaepHashType,
    rsaPublicKeyFromJsonWebKey,
} from '@nexus/source/security/cryptography/encryption/RsaOaep';
import { Test } from '@nexus/source/testing/Test';

// Dependencies - Local Components
import oaepVectors from './tests/RsaOaepSha1TestVectors.json' with { type: 'json' };

/*
 * RsaOaepSha1TestVectors.json is RSA Laboratories' oaep-vect.txt: ten keys from 1024 to 2048 bits, five of them
 * 1025 to 1031 bits so the modulus's top byte is small, each with six messages encrypted under a given seed. Handed
 * that seed, the encryption must come out byte for byte. The other hashes and a label have no published vectors with
 * a seed, so they are proven by node:crypto, an independent implementation, decrypting with a private key the test
 * generates.
 */

// A JSON Web Key's n and e from hex, as the vectors print a key.
function jsonWebKeyFromHex(modulusHex: string, publicExponentHex: string): RsaJsonWebKeyInterface {
    return {
        kty: 'RSA',
        n: bytesToBase64Url(hexToBytes(modulusHex)),
        e: bytesToBase64Url(hexToBytes(publicExponentHex)),
    };
}

Test.case('every published RSA-OAEP vector encrypts to its published bytes under its seed', function() {
    for(const key of oaepVectors.keys) {
        const publicKey = requireSuccessOutcome(
            rsaPublicKeyFromJsonWebKey(jsonWebKeyFromHex(key.modulus, key.publicExponent)),
        ).publicKey;
        Assert.equal(publicKey.lengthInBytes, key.modulus.length / 2, `example ${String(key.example)}`);
        for(const vector of key.encryptions) {
            const encrypted = rsaOaepEncrypt(
                hexToBytes(vector.message),
                publicKey,
                { hashAlgorithm: 'Sha1' },
                function(bytes) {
                    bytes.set(hexToBytes(vector.seed));
                },
            );
            Assert.equal(
                encrypted.outcome === 'Success' ? bytesToHex(encrypted.ciphertext) : encrypted.message,
                vector.encryption,
                `example ${vector.example}`,
            );
        }
    }
});

interface RoundTripRowInterface {
    readonly name: string;
    readonly hashAlgorithm: RsaOaepHashType;
    readonly nodeHashName: string;
    readonly label?: Uint8Array;
}

// One key for every round trip, since making a 2048-bit key takes a noticeable fraction of a second.
const generated = NodeCrypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const generatedJsonWebKey = generated.publicKey.export({ format: 'jwk' });

Test.table<RoundTripRowInterface>(
    'node:crypto decrypts what RSA-OAEP encrypts, over each hash and with a label',
    [
        { name: 'SHA-1', hashAlgorithm: 'Sha1', nodeHashName: 'sha1' },
        { name: 'SHA-256', hashAlgorithm: 'Sha256', nodeHashName: 'sha256' },
        { name: 'SHA-512', hashAlgorithm: 'Sha512', nodeHashName: 'sha512' },
        {
            name: 'SHA-256 with a label',
            hashAlgorithm: 'Sha256',
            nodeHashName: 'sha256',
            label: utf8ToBytes('a label'),
        },
    ],
    function(testContext, row) {
        const publicKey = requireSuccessOutcome(
            rsaPublicKeyFromJsonWebKey({ kty: 'RSA', n: generatedJsonWebKey.n ?? '', e: generatedJsonWebKey.e ?? '' }),
        ).publicKey;
        const message = utf8ToBytes('a sixteen-byte key, or anything that fits');
        const options =
            row.label === undefined
                ? { hashAlgorithm: row.hashAlgorithm }
                : { hashAlgorithm: row.hashAlgorithm, label: row.label };
        const encrypted = requireSuccessOutcome(rsaOaepEncrypt(message, publicKey, options));
        Assert.equal(encrypted.ciphertext.length, 256);
        const decrypted = NodeCrypto.privateDecrypt(
            {
                key: generated.privateKey,
                padding: NodeCrypto.constants.RSA_PKCS1_OAEP_PADDING,
                oaepHash: row.nodeHashName,
                ...(row.label === undefined ? {} : { oaepLabel: row.label }),
            },
            encrypted.ciphertext,
        );
        Assert.equal(bytesToHex(decrypted), bytesToHex(message));
    },
);

Test.case('each encryption draws a fresh seed, so the same message encrypts differently', function() {
    const publicKey = requireSuccessOutcome(
        rsaPublicKeyFromJsonWebKey({ n: generatedJsonWebKey.n ?? '', e: generatedJsonWebKey.e ?? '' }),
    ).publicKey;
    const message = utf8ToBytes('the same');
    const first = requireSuccessOutcome(rsaOaepEncrypt(message, publicKey, { hashAlgorithm: 'Sha1' })).ciphertext;
    const second = requireSuccessOutcome(rsaOaepEncrypt(message, publicKey, { hashAlgorithm: 'Sha1' })).ciphertext;
    Assert.notEqual(bytesToHex(first), bytesToHex(second));
});

Test.case('a message longer than the key less twice the hash and two is refused as MessageTooLong', function() {
    const publicKey = requireSuccessOutcome(
        rsaPublicKeyFromJsonWebKey({ n: generatedJsonWebKey.n ?? '', e: generatedJsonWebKey.e ?? '' }),
    ).publicKey;
    // 256 - 2 * 20 - 2 is 214 for SHA-1; 256 - 2 * 64 - 2 is 126 for SHA-512.
    Assert.equal(rsaOaepEncrypt(new Uint8Array(214), publicKey, { hashAlgorithm: 'Sha1' }).outcome, 'Success');
    const tooLong = rsaOaepEncrypt(new Uint8Array(215), publicKey, { hashAlgorithm: 'Sha1' });
    Assert.true(tooLong.outcome === 'Failure' && tooLong.failure === 'MessageTooLong', tooLong.outcome);
    Assert.equal(rsaOaepEncrypt(new Uint8Array(126), publicKey, { hashAlgorithm: 'Sha512' }).outcome, 'Success');
    Assert.equal(rsaOaepEncrypt(new Uint8Array(127), publicKey, { hashAlgorithm: 'Sha512' }).outcome, 'Failure');
});

interface InvalidKeyRowInterface {
    readonly name: string;
    readonly jsonWebKey: RsaJsonWebKeyInterface;
}

// The first published key's modulus, which each row below spoils one way.
const firstModulusHex = oaepVectors.keys[0]?.modulus ?? '';

Test.table<InvalidKeyRowInterface>(
    'a JSON Web Key that is no RSA public key is refused as InvalidKey',
    [
        { name: 'a kty other than RSA', jsonWebKey: { ...jsonWebKeyFromHex(firstModulusHex, '010001'), kty: 'EC' } },
        { name: 'a modulus with padding', jsonWebKey: { n: `${bytesToBase64Url(hexToBytes('c5'))}==`, e: 'AQAB' } },
        { name: 'a modulus outside base64url', jsonWebKey: { n: 'not+base64url/', e: 'AQAB' } },
        { name: 'an even modulus', jsonWebKey: jsonWebKeyFromHex(`${firstModulusHex.slice(0, -2)}fa`, '010001') },
        { name: 'a modulus of one', jsonWebKey: jsonWebKeyFromHex('01', '03') },
        { name: 'an exponent of one', jsonWebKey: jsonWebKeyFromHex(firstModulusHex, '01') },
        { name: 'an even exponent', jsonWebKey: jsonWebKeyFromHex(firstModulusHex, '010000') },
        { name: 'an exponent past the modulus', jsonWebKey: jsonWebKeyFromHex('0b', '0d') },
    ],
    function(testContext, row) {
        const imported = rsaPublicKeyFromJsonWebKey(row.jsonWebKey);
        Assert.true(imported.outcome === 'Failure' && imported.failure === 'InvalidKey', imported.outcome);
    },
);
