/*
 * JSON Web Token signing and verifying
 * Hand-rolled, zero-dependency JWT signing, decoding and verifying. Supports ES256, Elliptic Curve Digital Signature Algorithm (ECDSA) P-256 with
 * SHA-256, used by APNs and Sign in with Apple, and RS256 (RSA PKCS#1 v1.5
 * with SHA-256) used by Google service-account domain-wide-delegation flows.
 *
 * Wire format (RFC 7519): `base64url(header).base64url(payload).base64url(signature)`.
 * For ES256, `signature` is the raw `r || s` concatenation (64 bytes) per RFC
 * 7518 section 3.4, rather than the Distinguished Encoding Rules (DER) encoding that many crypto libraries
 * default to. WebCrypto's ECDSA emits raw `r || s` natively, so no encoding
 * flag is needed here (Node's older `createSign` path required
 * `dsaEncoding: 'ieee-p1363'` to get the same bytes). For RS256,
 * `RSASSA-PKCS1-v1_5` is exactly what JWS expects, again with no extra conversion.
 *
 * This file deliberately uses the WebCrypto API (`crypto.subtle`) instead of
 * `node:crypto`. Nexus is shared by both the Node tooling in
 * this repo and by Base, which runs on Cloudflare Workers and Edge runtimes
 * where `node:crypto` is absent. A `node:crypto` import here would compile fine
 * and then fail at runtime the first time a Worker touched it. WebCrypto is
 * available in Node 16+, browsers, Workers, Deno, and Bun.
 *
 * Verifying takes the algorithm and the key from the caller and never from the token. A token's header is written by
 * whoever sent it, so a verifier that let the header choose would accept `alg: none` with no signature at all, or an
 * HS256 header whose HMAC key is the RSA public key everyone can read (the algorithm-confusion attack). Here a header
 * naming any algorithm but the pinned one is refused before a signature is checked, and a key that isn't a public key
 * for that algorithm is the caller's defect and throws. Headers that point at a key (`jwk`, `jku`, `x5u`, `x5c`) are
 * never followed. The signature is checked by Web Crypto's verify, so no comparison here stops at the first byte that
 * differs and tells an attacker by its timing how much of a forgery was right. Then `exp` and `nbf` are read against
 * the clock in effect.
 */

// Dependencies - Nexus
import {
    base64ToBytes,
    bytesToBase64Url,
    bytesToUtf8,
    canonicalBase64UrlToBytes,
    utf8ToBytes,
} from '@nexus/source/encoding/ByteEncoding';
import type { SignatureAlgorithmType } from '@nexus/source/security/cryptography/WebCryptographyTypes';
import { decodeJson, encodeJson } from '@nexus/source/serialization/Json';
import { Clock } from '@nexus/source/time/Clock';
import { isObjectRecord, isString } from '@nexus/source/validation/Guard';

/*
 * Base64 alphabets differ between PEM (standard, RFC 4648 section 4) and JWS
 * (URL-safe and unpadded, RFC 4648 section 5), which is why the two directions
 * reach for different helpers rather than one leaky shared one.
 */
function base64UrlFromText(text: string): string {
    return bytesToBase64Url(utf8ToBytes(text));
}

export type JsonWebTokenAlgorithmType = 'ES256' | 'RS256';

// The token's header, whose parameter names RFC 7515 decides and the token carries as-is
export interface JsonWebTokenHeaderExternalInterface {
    alg: JsonWebTokenAlgorithmType;
    kid?: string; // key id (APNs, and most OIDC providers, require this)
    typ?: string; // optional, defaults to 'JWT' when omitted
    [customField: string]: string | undefined;
}

export interface JsonWebTokenSignOptionsInterface {
    algorithm: JsonWebTokenAlgorithmType;
    /*
     * The signing key, as an unencrypted PKCS#8 private key. Accepted as PEM
     * text (the `-----BEGIN PRIVATE KEY-----` armored form, which is what APNs
     * `.p8` files and Google service-account JSON `private_key` fields both
     * contain) or as the raw PKCS#8 Distinguished Encoding Rules (DER) bytes. `Buffer` is intentionally absent
     * from this union because it is a Node-only type and nexus has to stay
     * runtime-neutral; a `Buffer` is a `Uint8Array` at runtime, so existing Node
     * callers still type-check and still work.
     */
    privateKey: string | ArrayBuffer | Uint8Array;
    // Optional fields merged into the header before encoding.
    header?: Partial<JsonWebTokenHeaderExternalInterface>;
}

// What WebCrypto's importKey takes to read a signing key: an elliptic curve key
// names its curve, and an RSA key the hash it signs through.
type SigningKeyImportParametersType =
    { readonly name: string; readonly namedCurve: string } | { readonly name: string; readonly hash: string };

// WebCrypto import parameters per algorithm. ES256 is Elliptic Curve Digital Signature Algorithm (ECDSA) over P-256; RS256
// is `RSASSA-PKCS1-v1_5`. Both hash with SHA-256, per RFC 7518 section 3.1.
const algorithmImportParameters: Record<JsonWebTokenAlgorithmType, SigningKeyImportParametersType> = {
    ES256: { name: 'ECDSA', namedCurve: 'P-256' },
    RS256: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
};

// WebCrypto sign parameters per algorithm. Elliptic Curve Digital Signature Algorithm (ECDSA) needs the digest named at sign
// time (it is not baked into the key), while `RSASSA-PKCS1-v1_5` carries its
// hash on the imported key and takes only the algorithm name.
const algorithmSignParameters: Record<JsonWebTokenAlgorithmType, SignatureAlgorithmType> = {
    ES256: { name: 'ECDSA', hash: 'SHA-256' },
    RS256: { name: 'RSASSA-PKCS1-v1_5' },
};

/*
 * Matches the PKCS#8 armor. Only `PRIVATE KEY` is accepted: `RSA PRIVATE KEY`
 * is PKCS#1 and `EC PRIVATE KEY` is SEC1, and WebCrypto's `importKey` has no
 * format for either, so silently feeding those bytes to a 'pkcs8' import would
 * fail deep inside the crypto layer with an opaque message. Better to name the
 * problem here. Converting PKCS#1 or SEC1 to PKCS#8 requires wrapping the key in
 * an `ASN.1` `PrivateKeyInfo` structure, which is a Distinguished Encoding Rules (DER) writer this file does
 * not have; callers holding those forms should convert once with
 * `openssl pkcs8 -topk8 -nocrypt`.
 */
const pkcs8PemPattern = /-----BEGIN PRIVATE KEY-----([\s\S]*?)-----END PRIVATE KEY-----/;
const unsupportedPemPattern = /-----BEGIN ([A-Z0-9 ]*?)PRIVATE KEY-----/;

// Turn whatever the caller handed us into the PKCS#8 Distinguished Encoding Rules (DER) bytes that
// `crypto.subtle.importKey` requires. Unlike `node:crypto`, WebCrypto has no
// PEM reader of its own, so stripping the armor is our job.
function pkcs8DerBytesFromPrivateKey(privateKey: string | ArrayBuffer | Uint8Array): Uint8Array {
    if(typeof privateKey !== 'string') {
        return privateKey instanceof Uint8Array ? privateKey : new Uint8Array(privateKey);
    }

    // The armored body between the PEM header and footer, or nothing if this is not a PKCS#8 key
    const [, pkcs8Body] = pkcs8PemPattern.exec(privateKey) ?? [];
    if(pkcs8Body !== undefined) {
        // Strip all whitespace: PEM bodies are hard-wrapped at 64 columns, and
        // keys that have traveled through JSON often carry literal newlines.
        return base64ToBytes(pkcs8Body.replace(/\s+/g, ''));
    }

    const unsupportedMatch = unsupportedPemPattern.exec(privateKey);
    if(unsupportedMatch) {
        throw new Error(
            `signJsonWebToken: '${unsupportedMatch[0]}' is not a PKCS#8 key. WebCrypto imports only PKCS#8. ` +
                'Convert it first with: openssl pkcs8 -topk8 -nocrypt -in key.pem -out key.pkcs8.pem',
        );
    }

    throw new Error(
        'signJsonWebToken: privateKey string did not contain a PKCS#8 PEM block (-----BEGIN PRIVATE KEY-----).',
    );
}

// Sign a JSON Web Token with the given algorithm and claims. Async because
// `crypto.subtle` is promise-based, unlike the synchronous `node:crypto` API
// this replaced.
export async function signJsonWebToken(
    payload: Record<string, unknown>,
    options: JsonWebTokenSignOptionsInterface,
): Promise<string> {
    if(options.algorithm !== 'ES256' && options.algorithm !== 'RS256') {
        throw new Error(`signJsonWebToken: unsupported algorithm '${options.algorithm}'. Supported: ES256, RS256.`);
    }

    const header: JsonWebTokenHeaderExternalInterface = {
        alg: options.algorithm,
        typ: 'JWT',
        ...options.header,
    };

    const encodedHeader = base64UrlFromText(encodeJson(header));
    const encodedPayload = base64UrlFromText(encodeJson(payload));
    const signingInput = `${encodedHeader}.${encodedPayload}`;

    const cryptoKey = await crypto.subtle.importKey(
        'pkcs8',
        // `.slice()` hands `importKey` a standalone ArrayBuffer. A Uint8Array
        // can be a view into a larger pooled buffer (Node's Buffer allocator
        // does exactly this), and passing the view's backing buffer whole would
        // present the wrong bytes.
        pkcs8DerBytesFromPrivateKey(options.privateKey).slice().buffer,
        algorithmImportParameters[options.algorithm],
        false, // not extractable: nothing here ever needs to export the key back out
        ['sign'],
    );

    const signature = new Uint8Array(
        await crypto.subtle.sign(algorithmSignParameters[options.algorithm], cryptoKey, utf8ToBytes(signingInput)),
    );

    return `${signingInput}.${bytesToBase64Url(signature)}`;
}

/*
 * A decoded token's header, as whoever sent the token wrote it. Only `alg` is sure to be there, as text; nothing in it
 * is trusted until the token verifies, and even then its algorithm is the one the caller pinned.
 */
export interface JsonWebTokenDecodedHeaderExternalInterface {
    readonly alg: string;
    readonly [parameter: string]: unknown;
}

// A token taken apart and read, but not verified.
export interface JsonWebTokenDecodedInterface {
    readonly header: JsonWebTokenDecodedHeaderExternalInterface;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly signature: Uint8Array<ArrayBuffer>;
    // The header and payload segments as the token spelled them, joined by a dot: the text the signature signs.
    readonly signingInput: string;
}

export type JsonWebTokenDecodeResultType =
    | { readonly outcome: 'Success'; readonly token: JsonWebTokenDecodedInterface }
    | { readonly outcome: 'Failure'; readonly failure: 'Malformed'; readonly message: string };

/*
 * Why a token was refused: it isn't a token, it asks for a header extension this verifier doesn't understand (`crit`),
 * its header names another algorithm than the pinned one, its signature isn't the key's over its header and payload,
 * or the clock in effect is past its `exp` or before its `nbf`, with the leeway.
 */
export type JsonWebTokenVerifyFailureType =
    'Malformed' | 'Unsupported' | 'AlgorithmMismatch' | 'SignatureInvalid' | 'Expired' | 'NotYetValid';

export type JsonWebTokenVerifyResultType =
    | {
          readonly outcome: 'Success';
          readonly header: JsonWebTokenDecodedHeaderExternalInterface;
          readonly payload: Readonly<Record<string, unknown>>;
      }
    | { readonly outcome: 'Failure'; readonly failure: JsonWebTokenVerifyFailureType; readonly message: string };

export interface JsonWebTokenVerifyOptionsInterface {
    // The one algorithm the token may be signed with. The token's own header must name it, and is never followed.
    algorithm: JsonWebTokenAlgorithmType;
    /*
     * The public key the token must be signed by: a CryptoKey for the algorithm, or a Subject Public Key Info (SPKI)
     * public key, as PEM text
     * (`-----BEGIN PUBLIC KEY-----`) or its Distinguished Encoding Rules (DER) bytes. A token whose key arrives in its
     * own header, as Apple's do in `x5c`, is verified under that key only after the caller has verified the
     * certificate chain to a root it trusts; this file reads no certificate.
     */
    publicKey: CryptoKey | string | ArrayBuffer | Uint8Array;
    // How far the clock may disagree with the token's issuer, in seconds, allowed on each of `exp` and `nbf`. Absent is 0.
    leewayInSeconds?: number;
}

type MalformedFailureType = { readonly outcome: 'Failure'; readonly failure: 'Malformed'; readonly message: string };

// The failure for text that isn't a token, saying which part of it isn't.
function malformed(message: string): MalformedFailureType {
    return { outcome: 'Failure', failure: 'Malformed', message: `the token is malformed: ${message}` };
}

/*
 * A header or payload segment read as a JSON object. The segment must be the one canonical base64url spelling of its
 * bytes and the bytes must be UTF-8, so a token has one spelling and a signed token can't be respelled into another
 * that still verifies.
 */
function jsonObjectFromSegment(
    segment: string,
    name: string,
): { readonly outcome: 'Success'; readonly value: Record<string, unknown> } | MalformedFailureType {
    const bytes = canonicalBase64UrlToBytes(segment);
    if(bytes === null) {
        return malformed(`its ${name} is not base64url`);
    }
    const text = bytesToUtf8(bytes, { invalidBytes: 'Refuse', byteOrderMark: 'Keep' });
    if(text === undefined) {
        return malformed(`its ${name} is not UTF-8`);
    }
    const decoded = decodeJson(text, `its ${name}`, isObjectRecord);
    if(decoded.outcome === 'Invalid') {
        return malformed(`its ${name} is not a JSON object`);
    }
    return { outcome: 'Success', value: decoded.value };
}

/**
 * Takes a token apart, header, payload and signature, without verifying it. The text comes from outside, so anything
 * that isn't a JSON Web Signature in compact form, three base64url segments whose first two are JSON objects and whose
 * header names its `alg`, answers a Malformed failure rather than throwing. What it answers is unverified: read the
 * header to find which key to verify with, and trust nothing in it until verifyJsonWebToken says so.
 *
 * @example
 * const decoded = decodeJsonWebToken(signedPayload);
 * if(decoded.outcome === 'Failure') return refuse(decoded.message);
 * const certificateChain = decoded.token.header.x5c; // verified by the caller before its key is used
 */
export function decodeJsonWebToken(token: string): JsonWebTokenDecodeResultType {
    const segments = token.split('.');
    const [encodedHeader, encodedPayload, encodedSignature] = segments;
    if(
        segments.length !== 3 ||
        encodedHeader === undefined ||
        encodedPayload === undefined ||
        encodedSignature === undefined
    ) {
        return malformed(`it has ${segments.length} segments where a signed token has 3`);
    }

    const header = jsonObjectFromSegment(encodedHeader, 'header');
    if(header.outcome === 'Failure') {
        return header;
    }
    const algorithm = header.value.alg;
    if(!isString(algorithm)) {
        return malformed('its header names no algorithm');
    }
    const payload = jsonObjectFromSegment(encodedPayload, 'payload');
    if(payload.outcome === 'Failure') {
        return payload;
    }
    const signature = canonicalBase64UrlToBytes(encodedSignature);
    if(signature === null) {
        return malformed('its signature is not base64url');
    }

    return {
        outcome: 'Success',
        token: {
            header: { ...header.value, alg: algorithm },
            payload: payload.value,
            signature,
            signingInput: `${encodedHeader}.${encodedPayload}`,
        },
    };
}

/*
 * Matches the Subject Public Key Info (SPKI) armor. Only `PUBLIC KEY` is accepted: `RSA PUBLIC KEY` is PKCS#1, which Web Crypto can't import,
 * and a `CERTIFICATE` holds a key but is not one; the caller takes the key out of a certificate it has verified.
 */
const spkiPemPattern = /-----BEGIN PUBLIC KEY-----([\s\S]*?)-----END PUBLIC KEY-----/;
const otherPemPattern = /-----BEGIN ([A-Z0-9 ]+)-----/;

// The Subject Public Key Info (SPKI) Distinguished Encoding Rules (DER) bytes of a public key given as PEM text or as
// those bytes already.
function spkiDerBytesFromPublicKey(publicKey: string | ArrayBuffer | Uint8Array): Uint8Array {
    if(typeof publicKey !== 'string') {
        return publicKey instanceof Uint8Array ? publicKey : new Uint8Array(publicKey);
    }

    const [, spkiBody] = spkiPemPattern.exec(publicKey) ?? [];
    if(spkiBody !== undefined) {
        return base64ToBytes(spkiBody.replace(/\s+/g, ''));
    }

    const otherMatch = otherPemPattern.exec(publicKey);
    if(otherMatch) {
        throw new Error(
            `verifyJsonWebToken: '${otherMatch[0]}' is not an SPKI public key (-----BEGIN PUBLIC KEY-----), ` +
                'the one form of public key WebCrypto imports.',
        );
    }

    throw new Error('verifyJsonWebToken: publicKey string did not contain a PEM block (-----BEGIN PUBLIC KEY-----).');
}

/*
 * Holds a CryptoKey the caller handed in to the pinned algorithm: a public key, able to verify, of the algorithm's kind
 * (an ECDSA key on P-256 for ES256, an RSASSA-PKCS1-v1_5 key hashing with SHA-256 for RS256). Any other key, an HMAC
 * secret above all, is the caller's defect, and throws rather than verifying under a key the algorithm never meant.
 */
function checkVerifyingKey(key: CryptoKey, algorithm: JsonWebTokenAlgorithmType): void {
    const expected = algorithmImportParameters[algorithm];
    const keyAlgorithm = key.algorithm;
    const kindMatches =
        'namedCurve' in expected
            ? 'namedCurve' in keyAlgorithm && keyAlgorithm.namedCurve === expected.namedCurve
            : 'hash' in keyAlgorithm && isObjectRecord(keyAlgorithm.hash) && keyAlgorithm.hash.name === expected.hash;
    if(key.type !== 'public' || !key.usages.includes('verify') || keyAlgorithm.name !== expected.name || !kindMatches) {
        throw new TypeError(
            `verifyJsonWebToken: the publicKey is a ${key.type} ${keyAlgorithm.name} key, where ${algorithm} ` +
                `verifies only under a public ${expected.name} key that can verify.`,
        );
    }
}

/*
 * The key to verify under, as a CryptoKey for the pinned algorithm: the caller's own, checked, or imported from Subject
 * Public Key Info (SPKI). A key that is the caller's defect throws here, which verifyJsonWebToken's promise rejects with.
 */
function verifyingKey(
    publicKey: CryptoKey | string | ArrayBuffer | Uint8Array,
    algorithm: JsonWebTokenAlgorithmType,
): Promise<CryptoKey> {
    if(typeof publicKey === 'string' || publicKey instanceof ArrayBuffer || publicKey instanceof Uint8Array) {
        return crypto.subtle.importKey(
            'spki',
            // A standalone copy, for the reason signJsonWebToken gives.
            spkiDerBytesFromPublicKey(publicKey).slice().buffer,
            algorithmImportParameters[algorithm],
            false,
            ['verify'],
        );
    }
    checkVerifyingKey(publicKey, algorithm);
    return Promise.resolve(publicKey);
}

// The length of an ES256 signature: `r` and `s`, 32 bytes each, side by side (RFC 7518 section 3.4).
const es256SignatureLengthInBytes = 64;

/*
 * A time claim, `exp` or `nbf`, as RFC 7519 section 2's NumericDate: seconds since the Unix epoch, possibly fractional.
 * Absent answers undefined; present as anything but a finite number answers null, which the caller refuses.
 */
function numericDateClaim(payload: Readonly<Record<string, unknown>>, claim: 'exp' | 'nbf'): number | null | undefined {
    if(!Object.hasOwn(payload, claim)) {
        return undefined;
    }
    const value = payload[claim];
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Verifies a token: decodes it, refuses it unless its header names the pinned algorithm and asks for no extension
 * (`crit`), checks its signature under the caller's public key with Web Crypto, then refuses it when the clock in
 * effect, with the leeway, is at or past its `exp` or before its `nbf`. Each refusal is a failure with its kind, never
 * a throw, since the token comes from outside; the signature is checked before the time claims, so a forged token is
 * never told whether its times would have passed. An algorithm the caller pins outside ES256 and RS256, a negative
 * leeway, or a key that isn't a public key for the algorithm is the caller's defect, and throws.
 *
 * A token that carries no `exp` verifies however old it is, as Apple's signed transactions do; a caller that needs one
 * checks the payload for it. Every other claim, `iss`, `aud`, `sub` and the rest, is the caller's to check.
 *
 * Apple signs its App Store payloads with ES256 under the leaf certificate of the `x5c` chain in the header. That chain
 * is the caller's to verify to Apple's root, its dates and its Apple extensions, before handing the leaf's public key
 * here with ES256: read it from decodeJsonWebToken's header, verify it, then verify the token.
 *
 * @example
 * const verified = await verifyJsonWebToken(token, { algorithm: 'ES256', publicKey: leafPublicKey, leewayInSeconds: 60 });
 * if(verified.outcome === 'Failure') return refuse(verified.failure);
 * return verified.payload;
 */
export async function verifyJsonWebToken(
    token: string,
    options: JsonWebTokenVerifyOptionsInterface,
): Promise<JsonWebTokenVerifyResultType> {
    if(options.algorithm !== 'ES256' && options.algorithm !== 'RS256') {
        throw new Error(`verifyJsonWebToken: unsupported algorithm '${options.algorithm}'. Supported: ES256, RS256.`);
    }
    const leewayInSeconds = options.leewayInSeconds ?? 0;
    if(!Number.isFinite(leewayInSeconds) || leewayInSeconds < 0) {
        throw new RangeError(
            `verifyJsonWebToken: leewayInSeconds is a finite number of seconds, 0 or more, not ${leewayInSeconds}.`,
        );
    }
    // The key is made before the token is read, so a key that is the caller's defect throws for every token.
    const key = await verifyingKey(options.publicKey, options.algorithm);

    const decoded = decodeJsonWebToken(token);
    if(decoded.outcome === 'Failure') {
        return decoded;
    }

    if(decoded.token.header.alg !== options.algorithm) {
        return {
            outcome: 'Failure',
            failure: 'AlgorithmMismatch',
            message: `the token's header names another algorithm than ${options.algorithm}, the one it must be signed with`,
        };
    }
    if(Object.hasOwn(decoded.token.header, 'crit')) {
        return {
            outcome: 'Failure',
            failure: 'Unsupported',
            message: "the token's header marks extensions critical (crit), and this verifier understands none",
        };
    }

    // An ES256 signature is raw `r || s`; any other length, one in Distinguished Encoding Rules (DER) included, is
    // no ES256 signature.
    const signatureFits =
        options.algorithm !== 'ES256' || decoded.token.signature.length === es256SignatureLengthInBytes;
    const signatureVerifies =
        signatureFits &&
        (await crypto.subtle.verify(
            algorithmSignParameters[options.algorithm],
            key,
            decoded.token.signature,
            utf8ToBytes(decoded.token.signingInput),
        ));
    if(!signatureVerifies) {
        return {
            outcome: 'Failure',
            failure: 'SignatureInvalid',
            message: `the token's signature is not the key's ${options.algorithm} signature over its header and payload`,
        };
    }

    const expiresAtInSeconds = numericDateClaim(decoded.token.payload, 'exp');
    const notBeforeInSeconds = numericDateClaim(decoded.token.payload, 'nbf');
    if(expiresAtInSeconds === null || notBeforeInSeconds === null) {
        return malformed('its exp or nbf is not a number of seconds since the Unix epoch');
    }
    const nowInSeconds = Clock.nowInMilliseconds() / 1000;
    if(expiresAtInSeconds !== undefined && nowInSeconds >= expiresAtInSeconds + leewayInSeconds) {
        return {
            outcome: 'Failure',
            failure: 'Expired',
            message: `the token expired at ${expiresAtInSeconds} seconds since the Unix epoch, with a leeway of ${leewayInSeconds}`,
        };
    }
    if(notBeforeInSeconds !== undefined && nowInSeconds < notBeforeInSeconds - leewayInSeconds) {
        return {
            outcome: 'Failure',
            failure: 'NotYetValid',
            message: `the token is not valid before ${notBeforeInSeconds} seconds since the Unix epoch, with a leeway of ${leewayInSeconds}`,
        };
    }

    return { outcome: 'Success', header: decoded.token.header, payload: decoded.token.payload };
}
