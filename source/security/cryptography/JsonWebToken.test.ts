// Dependencies - Nexus
import { base64UrlToBytes, bytesToBase64, bytesToBase64Url, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import {
    builtinImportsReachedFrom,
    builtinImportText,
    reasonsByPath,
} from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import {
    decodeJsonWebToken,
    type JsonWebTokenVerifyFailureType,
    type JsonWebTokenVerifyOptionsInterface,
    signJsonWebToken,
    verifyJsonWebToken,
} from '@nexus/source/security/cryptography/JsonWebToken';
import type { CryptographyKeyPairInterface } from '@nexus/source/security/cryptography/WebCryptographyTypes';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..', '..');

// A fixed moment for the time claims, 2026-12-12T00:00:00Z, in the seconds a token counts in.
const issuedAtInSeconds = 1_796_947_200;

// A key pair made for the test as it runs, its private key as PKCS#8 PEM to sign with and its public key as Subject
// Public Key Info (SPKI).
interface TestKeysInterface {
    readonly pair: CryptographyKeyPairInterface;
    readonly privateKeyPem: string;
    readonly publicKeyPem: string;
    readonly publicKeyDer: Uint8Array<ArrayBuffer>;
}

// The base64 body of a PEM block, wrapped at 64 columns as PEM is.
function pem(label: string, bytes: ArrayBuffer): string {
    const lines = bytesToBase64(bytes).match(/.{1,64}/g) ?? [];
    return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

// A key pair generated for the algorithm, with its keys exported as signing and verifying take them.
async function generateTestKeys(
    algorithm:
        | { readonly name: string; readonly namedCurve: string }
        | {
              readonly name: string;
              readonly modulusLength: number;
              readonly publicExponent: Uint8Array<ArrayBuffer>;
              readonly hash: string;
          },
): Promise<TestKeysInterface> {
    const pair = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
    const publicKeyDer = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
    return {
        pair,
        privateKeyPem: pem('PRIVATE KEY', await crypto.subtle.exportKey('pkcs8', pair.privateKey)),
        publicKeyPem: pem('PUBLIC KEY', publicKeyDer.buffer),
        publicKeyDer,
    };
}

// Each key pair is made once, at its first use, as an RSA key takes a moment to make.
const keysByAlgorithm = new Map<string, Promise<TestKeysInterface>>();

function ellipticCurveKeys(name = 'First'): Promise<TestKeysInterface> {
    const keys = keysByAlgorithm.get(`ES256 ${name}`) ?? generateTestKeys({ name: 'ECDSA', namedCurve: 'P-256' });
    keysByAlgorithm.set(`ES256 ${name}`, keys);
    return keys;
}

function rsaKeys(): Promise<TestKeysInterface> {
    const keys =
        keysByAlgorithm.get('RS256') ??
        generateTestKeys({
            name: 'RSASSA-PKCS1-v1_5',
            modulusLength: 2048,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: 'SHA-256',
        });
    keysByAlgorithm.set('RS256', keys);
    return keys;
}

// A token's segment for a header or payload written as given, so a test can write one no signer would.
function segment(value: unknown): string {
    return bytesToBase64Url(utf8ToBytes(encodeJson(value)));
}

// A token's three segments, to put back together with one of them changed.
function segments(token: string): [string, string, string] {
    const [header = '', payload = '', signature = ''] = token.split('.');
    return [header, payload, signature];
}

// What verifying each token answers, all at once: 'Success', or the kind of failure it was refused with.
function verifiedKinds(
    tokens: readonly string[],
    options: JsonWebTokenVerifyOptionsInterface,
): Promise<('Success' | JsonWebTokenVerifyFailureType)[]> {
    return Promise.all(
        tokens.map(async function(token) {
            const verified = await verifyJsonWebToken(token, options);
            return verified.outcome === 'Success' ? verified.outcome : verified.failure;
        }),
    );
}

Test.group('signJsonWebToken and verifyJsonWebToken', function() {
    Test.case('verify an ES256 token under the public key as a CryptoKey, PEM text or DER bytes', async function() {
        const keys = await ellipticCurveKeys();
        const token = await signJsonWebToken(
            { sub: 'person_1' },
            { algorithm: 'ES256', privateKey: keys.privateKeyPem, header: { kid: 'key_1' } },
        );

        const publicKeys = [keys.pair.publicKey, keys.publicKeyPem, keys.publicKeyDer, keys.publicKeyDer.buffer];
        const verifiedUnderEach = await Promise.all(
            publicKeys.map(function(publicKey) {
                return verifyJsonWebToken(token, { algorithm: 'ES256', publicKey });
            }),
        );
        for(const verified of verifiedUnderEach) {
            Assert.succeeded(verified);
            Assert.has(verified.header, { alg: 'ES256', kid: 'key_1' });
            Assert.equal(verified.payload, { sub: 'person_1' });
        }
    });

    Test.case('verify an RS256 token', async function() {
        const keys = await rsaKeys();
        const token = await signJsonWebToken({ scope: 'mail' }, { algorithm: 'RS256', privateKey: keys.privateKeyPem });

        const verified = await verifyJsonWebToken(token, { algorithm: 'RS256', publicKey: keys.publicKeyPem });
        Assert.succeeded(verified);
        Assert.equal(verified.payload, { scope: 'mail' });
    });
});

Test.group('verifyJsonWebToken refuses the attacks', function() {
    Test.case('refuses a token whose header says alg none, with or without a signature', async function() {
        const keys = await ellipticCurveKeys();
        const unsigned = `${segment({ alg: 'none' })}.${segment({ sub: 'admin' })}.`;
        const signed = await signJsonWebToken({ sub: 'admin' }, { algorithm: 'ES256', privateKey: keys.privateKeyPem });
        const [, , signature] = segments(signed);
        const noneOverRealSignature = `${segment({ alg: 'none' })}.${segment({ sub: 'admin' })}.${signature}`;

        Assert.equal(
            await verifiedKinds([unsigned, noneOverRealSignature], {
                algorithm: 'ES256',
                publicKey: keys.publicKeyPem,
            }),
            ['AlgorithmMismatch', 'AlgorithmMismatch'],
        );
    });

    Test.case('refuses an HS256 token whose HMAC key is the RS256 public key itself', async function() {
        const keys = await rsaKeys();
        const signingInput = `${segment({ alg: 'HS256' })}.${segment({ sub: 'admin' })}`;
        // The attack: the public key is no secret, so anyone can HMAC with its PEM text as the key.
        const hmacKey = await crypto.subtle.importKey(
            'raw',
            utf8ToBytes(keys.publicKeyPem),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['sign'],
        );
        const hmac = await crypto.subtle.sign('HMAC', hmacKey, utf8ToBytes(signingInput));
        const forged = `${signingInput}.${bytesToBase64Url(hmac)}`;

        const verified = await verifyJsonWebToken(forged, { algorithm: 'RS256', publicKey: keys.publicKeyPem });
        Assert.failed(verified);
        Assert.equal(verified.failure, 'AlgorithmMismatch');
    });

    Test.case('refuses a token signed with one algorithm when another is pinned', async function() {
        const ellipticCurve = await ellipticCurveKeys();
        const rsa = await rsaKeys();
        const es256Token = await signJsonWebToken({}, { algorithm: 'ES256', privateKey: ellipticCurve.privateKeyPem });
        const rs256Token = await signJsonWebToken({}, { algorithm: 'RS256', privateKey: rsa.privateKeyPem });

        const pinnedRs256 = await verifyJsonWebToken(es256Token, { algorithm: 'RS256', publicKey: rsa.publicKeyPem });
        const pinnedEs256 = await verifyJsonWebToken(rs256Token, {
            algorithm: 'ES256',
            publicKey: ellipticCurve.publicKeyPem,
        });
        Assert.failed(pinnedRs256);
        Assert.equal(pinnedRs256.failure, 'AlgorithmMismatch');
        Assert.failed(pinnedEs256);
        Assert.equal(pinnedEs256.failure, 'AlgorithmMismatch');
    });

    Test.case('refuses a tampered payload, a tampered header and a signature by another key', async function() {
        const keys = await ellipticCurveKeys();
        const otherKeys = await ellipticCurveKeys('Second');
        const token = await signJsonWebToken(
            { sub: 'person_1', role: 'reader' },
            { algorithm: 'ES256', privateKey: keys.privateKeyPem },
        );
        const [header, , signature] = segments(token);
        const otherToken = await signJsonWebToken(
            { sub: 'person_1', role: 'reader' },
            { algorithm: 'ES256', privateKey: otherKeys.privateKeyPem },
        );

        const tampered = [
            `${header}.${segment({ sub: 'person_1', role: 'admin' })}.${signature}`,
            `${segment({ alg: 'ES256', kid: 'other' })}.${segments(token)[1]}.${signature}`,
            otherToken,
        ];
        Assert.equal(await verifiedKinds(tampered, { algorithm: 'ES256', publicKey: keys.publicKeyPem }), [
            'SignatureInvalid',
            'SignatureInvalid',
            'SignatureInvalid',
        ]);
    });

    Test.case(
        'refuses an ES256 signature of zeros, one flipped bit, or the wrong length, never throwing',
        async function() {
            const keys = await ellipticCurveKeys();
            const token = await signJsonWebToken(
                { sub: 'person_1' },
                {
                    algorithm: 'ES256',
                    privateKey: keys.privateKeyPem,
                },
            );
            const [header, payload, signature] = segments(token);
            const signatureBytes = base64UrlToBytes(signature);
            const flipped = Uint8Array.from(signatureBytes);
            flipped[10] = (flipped[10] ?? 0) ^ 1;

            const forgedSignatures = [
                new Uint8Array(64), // r and s both zero, the signature some verifiers once accepted for any message
                flipped,
                signatureBytes.subarray(0, 63),
                new Uint8Array(72), // a signature's length in Distinguished Encoding Rules, which JWS never uses
                new Uint8Array(0),
            ];
            const forgedTokens = forgedSignatures.map(function(forgedSignature) {
                return `${header}.${payload}.${bytesToBase64Url(forgedSignature)}`;
            });
            Assert.equal(
                await verifiedKinds(forgedTokens, { algorithm: 'ES256', publicKey: keys.publicKeyPem }),
                forgedTokens.map(function() {
                    return 'SignatureInvalid';
                }),
            );
        },
    );

    Test.case('refuses an RS256 signature of the wrong length, never throwing', async function() {
        const keys = await rsaKeys();
        const token = await signJsonWebToken({}, { algorithm: 'RS256', privateKey: keys.privateKeyPem });
        const [header, payload] = segments(token);

        const forgedTokens = [0, 255, 257, 512].map(function(length) {
            return `${header}.${payload}.${bytesToBase64Url(new Uint8Array(length))}`;
        });
        Assert.equal(await verifiedKinds(forgedTokens, { algorithm: 'RS256', publicKey: keys.publicKeyPem }), [
            'SignatureInvalid',
            'SignatureInvalid',
            'SignatureInvalid',
            'SignatureInvalid',
        ]);
    });

    Test.case('refuses a header that marks an extension critical', async function() {
        const keys = await ellipticCurveKeys();
        const token = await signJsonWebToken(
            { sub: 'person_1' },
            { algorithm: 'ES256', privateKey: keys.privateKeyPem, header: { crit: 'b64' } },
        );

        const verified = await verifyJsonWebToken(token, { algorithm: 'ES256', publicKey: keys.publicKeyPem });
        Assert.failed(verified);
        Assert.equal(verified.failure, 'Unsupported');
    });

    Test.case('refuses a signature respelled with the same bytes, as a token has one spelling', async function() {
        const keys = await ellipticCurveKeys();
        const token = await signJsonWebToken({}, { algorithm: 'ES256', privateKey: keys.privateKeyPem });

        // 64 bytes are 86 characters whose last carries 4 unused bits; setting one spells the same bytes again.
        const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
        const last = token.charAt(token.length - 1);
        const respelled = `${token.slice(0, -1)}${alphabet.charAt(alphabet.indexOf(last) | 1)}`;

        const padded = await verifyJsonWebToken(`${token}==`, { algorithm: 'ES256', publicKey: keys.publicKeyPem });
        const verified = await verifyJsonWebToken(respelled, { algorithm: 'ES256', publicKey: keys.publicKeyPem });
        Assert.failed(padded);
        Assert.equal(padded.failure, 'Malformed');
        Assert.failed(verified);
        Assert.equal(verified.failure, 'Malformed');
    });

    Test.case('checks the signature before the time claims, so a forged expired token is a forgery', async function() {
        const keys = await ellipticCurveKeys();
        const forged = `${segment({ alg: 'ES256' })}.${segment({ exp: 1 })}.${bytesToBase64Url(new Uint8Array(64))}`;

        const verified = await verifyJsonWebToken(forged, { algorithm: 'ES256', publicKey: keys.publicKeyPem });
        Assert.failed(verified);
        Assert.equal(verified.failure, 'SignatureInvalid');
    });
});

interface TimeClaimRowInterface {
    readonly name: string;
    readonly claims: Record<string, unknown>;
    // Where the clock stands, in seconds from issuedAtInSeconds.
    readonly nowFromIssuedInSeconds: number;
    readonly leewayInSeconds?: number;
    readonly failure?: JsonWebTokenVerifyFailureType;
}

Test.table<TimeClaimRowInterface>(
    'reads exp and nbf from the clock in effect, with the leeway',
    { manualClock: true },
    [
        { name: 'a second before exp', claims: { exp: issuedAtInSeconds + 600 }, nowFromIssuedInSeconds: 599 },
        {
            name: 'at exp',
            claims: { exp: issuedAtInSeconds + 600 },
            nowFromIssuedInSeconds: 600,
            failure: 'Expired',
        },
        {
            name: 'past exp within the leeway',
            claims: { exp: issuedAtInSeconds + 600 },
            nowFromIssuedInSeconds: 659,
            leewayInSeconds: 60,
        },
        {
            name: 'past exp by the leeway',
            claims: { exp: issuedAtInSeconds + 600 },
            nowFromIssuedInSeconds: 660,
            leewayInSeconds: 60,
            failure: 'Expired',
        },
        {
            name: 'a second before nbf',
            claims: { nbf: issuedAtInSeconds + 600 },
            nowFromIssuedInSeconds: 599,
            failure: 'NotYetValid',
        },
        { name: 'at nbf', claims: { nbf: issuedAtInSeconds + 600 }, nowFromIssuedInSeconds: 600 },
        {
            name: 'before nbf within the leeway',
            claims: { nbf: issuedAtInSeconds + 600 },
            nowFromIssuedInSeconds: 540,
            leewayInSeconds: 60,
        },
        {
            name: 'before nbf by more than the leeway',
            claims: { nbf: issuedAtInSeconds + 600 },
            nowFromIssuedInSeconds: 539,
            leewayInSeconds: 60,
            failure: 'NotYetValid',
        },
        { name: 'no time claim at all', claims: {}, nowFromIssuedInSeconds: 1_000_000_000 },
        {
            name: 'an exp that is text',
            claims: { exp: String(issuedAtInSeconds + 600) },
            nowFromIssuedInSeconds: 0,
            failure: 'Malformed',
        },
        { name: 'an nbf that is null', claims: { nbf: null }, nowFromIssuedInSeconds: 0, failure: 'Malformed' },
    ],
    async function(testContext, row) {
        const keys = await ellipticCurveKeys();
        const token = await signJsonWebToken(row.claims, { algorithm: 'ES256', privateKey: keys.privateKeyPem });
        testContext.clock.startAt((issuedAtInSeconds + row.nowFromIssuedInSeconds) * 1000);

        const verified = await verifyJsonWebToken(token, {
            algorithm: 'ES256',
            publicKey: keys.publicKeyPem,
            leewayInSeconds: row.leewayInSeconds,
        });
        if(row.failure === undefined) {
            Assert.succeeded(verified);
        }
        else {
            Assert.failed(verified);
            Assert.equal(verified.failure, row.failure);
        }
    },
);

interface MalformedRowInterface {
    readonly name: string;
    readonly token: string;
    readonly message: RegExp;
}

Test.table<MalformedRowInterface>(
    'decodeJsonWebToken answers Malformed for what is not a token, never throwing',
    [
        { name: 'empty text', token: '', message: /1 segments/ },
        { name: 'one segment', token: 'eyJhbGciOiJFUzI1NiJ9', message: /1 segments/ },
        { name: 'two segments', token: `${segment({ alg: 'ES256' })}.${segment({})}`, message: /2 segments/ },
        { name: 'an encrypted token of five segments', token: 'a.b.c.d.e', message: /5 segments/ },
        {
            name: 'a header outside the alphabet',
            token: `${segment({ alg: 'ES256' })}*.${segment({})}.`,
            message: /header is not base64url/,
        },
        {
            name: 'a padded header',
            token: `${segment({ alg: 'ES256' })}=.${segment({})}.`,
            message: /header is not base64url/,
        },
        {
            name: 'a header that is not JSON',
            token: `${bytesToBase64Url(utf8ToBytes('{alg'))}.${segment({})}.`,
            message: /header is not a JSON object/,
        },
        {
            name: 'a header that is an array',
            token: `${segment(['ES256'])}.${segment({})}.`,
            message: /header is not a JSON object/,
        },
        {
            name: 'a header with no alg',
            token: `${segment({ kid: 'key_1' })}.${segment({})}.`,
            message: /names no algorithm/,
        },
        {
            name: 'a header whose alg is a number',
            token: `${segment({ alg: 256 })}.${segment({})}.`,
            message: /names no algorithm/,
        },
        {
            name: 'a header that is not UTF-8',
            token: `${bytesToBase64Url(new Uint8Array([0x7b, 0xff, 0x7d]))}.${segment({})}.`,
            message: /header is not UTF-8/,
        },
        {
            name: 'a payload that is a string',
            token: `${segment({ alg: 'ES256' })}.${segment('claims')}.`,
            message: /payload is not a JSON object/,
        },
        {
            name: 'a signature outside the alphabet',
            token: `${segment({ alg: 'ES256' })}.${segment({})}.a+b/`,
            message: /signature is not base64url/,
        },
    ],
    async function(testContext, row) {
        const decoded = decodeJsonWebToken(row.token);
        Assert.failed(decoded, { message: row.message });
        Assert.equal(decoded.failure, 'Malformed');

        const keys = await ellipticCurveKeys();
        const verified = await verifyJsonWebToken(row.token, { algorithm: 'ES256', publicKey: keys.publicKeyPem });
        Assert.failed(verified, { message: row.message });
        Assert.equal(verified.failure, 'Malformed');
    },
);

Test.case('decodeJsonWebToken reads the header and payload of a token without verifying it', async function() {
    const keys = await ellipticCurveKeys();
    const token = await signJsonWebToken(
        { bundleId: 'land.phi.example' },
        { algorithm: 'ES256', privateKey: keys.privateKeyPem, header: { x5c: 'leaf' } },
    );

    const decoded = decodeJsonWebToken(token);
    Assert.succeeded(decoded);
    Assert.has(decoded.token.header, { alg: 'ES256', x5c: 'leaf' });
    Assert.equal(decoded.token.payload, { bundleId: 'land.phi.example' });
    Assert.equal(decoded.token.signature.length, 64);
    Assert.equal(decoded.token.signingInput, token.slice(0, token.lastIndexOf('.')));
});

Test.group('verifyJsonWebToken throws for the caller defects', function() {
    Test.case('a key that is not a public key for the pinned algorithm', async function() {
        const ellipticCurve = await ellipticCurveKeys();
        const rsa = await rsaKeys();
        const token = await signJsonWebToken({}, { algorithm: 'RS256', privateKey: rsa.privateKeyPem });
        const hmacKey = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);

        await Promise.all(
            [hmacKey, rsa.pair.privateKey, ellipticCurve.pair.publicKey].map(function(publicKey) {
                return Assert.rejects(verifyJsonWebToken(token, { algorithm: 'RS256', publicKey }), {
                    name: 'TypeError',
                    message: /verifies only under a public RSASSA-PKCS1-v1_5 key/,
                });
            }),
        );
    });

    Test.case('a PEM block that is not an SPKI public key', async function() {
        const keys = await ellipticCurveKeys();
        const token = await signJsonWebToken({}, { algorithm: 'ES256', privateKey: keys.privateKeyPem });

        await Assert.rejects(verifyJsonWebToken(token, { algorithm: 'ES256', publicKey: keys.privateKeyPem }), {
            message: /'-----BEGIN PRIVATE KEY-----' is not an SPKI public key/,
        });
        await Assert.rejects(
            verifyJsonWebToken(token, { algorithm: 'ES256', publicKey: '-----BEGIN CERTIFICATE-----\nMIIB\n' }),
            { message: /'-----BEGIN CERTIFICATE-----' is not an SPKI public key/ },
        );
    });

    Test.case('a negative leeway', async function() {
        const keys = await ellipticCurveKeys();
        await Assert.rejects(
            verifyJsonWebToken('a.b.c', { algorithm: 'ES256', publicKey: keys.publicKeyPem, leewayInSeconds: -1 }),
            { name: 'RangeError', message: /leewayInSeconds is a finite number of seconds/ },
        );
    });
});

Test.case('loads no module built into Node, so a Worker lacking Node compatibility loads it', function() {
    // A module that asks the host for one only where the host has it loads nothing in a Worker; the environment's list
    // says which, and why.
    const environmentNodeImports = File.readText(
        Path.join(nexusRoot, 'source', 'environment', 'tests', 'EnvironmentNodeImports.json'),
    );
    Assert.succeeded(environmentNodeImports);
    const allowed = reasonsByPath(environmentNodeImports.text, 'environment/tests/EnvironmentNodeImports.json');

    Assert.empty(
        builtinImportsReachedFrom(nexusRoot, 'source/security/cryptography/JsonWebToken.ts')
            .filter(function(builtinImport) {
                return !allowed.has(builtinImport.module);
            })
            .map(builtinImportText),
        'JsonWebToken.ts verifies tokens in a Worker, so nothing it loads may load a module built into Node',
    );
});
