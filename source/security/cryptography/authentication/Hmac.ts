/*
 * Hmac - a hash under a key, RFC 2104: text or bytes signed under a key, over SHA-256 in lowercase hex unless asked
 * otherwise, spelled and cut as Hash.ts spells and cuts every hash, and a signature verified against the one made, in
 * constant time. It lives in security/cryptography, apart from Hash, since a key is a secret it guards.
 *
 * Keyed hashing is a capability, and Hmac is how code reaches it: each call signs through currentHmac(), the HMAC
 * runWithHmac handed the work, or the entered environment's (see environment/Environment.ts). Worlds differ only in the
 * engine: Node's, the test's and a simulated one sign with node:crypto (hmac/HmacNativeAdapter.ts), and a Cloudflare
 * Worker's and a page's with Web Crypto (hmac/HmacWebCryptoAdapter.ts). What is the same in every world, the options,
 * the spelling, reading a signature sent as hex, and comparing two values through a key drawn for the call, lives here.
 *
 * Every call has an asynchronous twin, Hmac.signAsynchronously beside Hmac.sign and so on, since Web Crypto answers
 * only with a promise: code that may run where Node isn't calls the twins. A signature is never compared as text,
 * whose time tells an attacker how much of a forgery was right: node:crypto's timingSafeEqual compares in Node, and Web
 * Crypto's own verify compares in a Worker and a page, each in constant time.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { hexToBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import {
    checkHashTextOptions,
    encodeHash,
    type HashAlgorithmOptionsInterface,
    type HashAlgorithmType,
    type HashInputType,
    type HashOptionsInterface,
} from '@nexus/source/encoding/hashing/Hash';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';

/*
 * A world's engine for keyed hashing: node:crypto's in Node (HmacNativeAdapter.ts), Web Crypto's in a Worker and a
 * page (HmacWebCryptoAdapter.ts). It signs bytes under a key and verifies a signature in constant time, at once or
 * asynchronously; text, options and spelling are Hmac's. Every signature is bytes over their own ArrayBuffer.
 */
export interface HmacAdapterInterface {
    // The HMAC of input under key, over algorithm.
    readonly signBytes: (algorithm: HashAlgorithmType, key: Uint8Array, input: Uint8Array) => Uint8Array<ArrayBuffer>;
    // The HMAC of input under key, over algorithm, answered asynchronously, as Web Crypto answers.
    readonly signBytesAsynchronously: (
        algorithm: HashAlgorithmType,
        key: Uint8Array,
        input: Uint8Array,
    ) => Promise<Uint8Array<ArrayBuffer>>;
    // Whether signature is the whole HMAC of input under key, compared in constant time.
    readonly verify: (
        algorithm: HashAlgorithmType,
        key: Uint8Array,
        input: Uint8Array,
        signature: Uint8Array,
    ) => boolean;
    // Whether signature is the whole HMAC of input under key, compared in constant time, answered asynchronously.
    readonly verifyAsynchronously: (
        algorithm: HashAlgorithmType,
        key: Uint8Array,
        input: Uint8Array,
        signature: Uint8Array,
    ) => Promise<boolean>;
}

const hmacs = defineCapability<HmacAdapterInterface>('Hmac', function(environment) {
    return environment.hmac;
});

// The HMAC this work was handed, the innermost when runs nest, or the entered environment's outside every run.
export function currentHmac(): HmacAdapterInterface {
    return hmacs.currentAdapter();
}

// Runs work, and everything it awaits or schedules, signing through hmac, answering what work answers.
export function runWithHmac<Result>(hmac: HmacAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ hmac }, work);
}

// Text as its UTF-8 bytes, bytes as they are.
function inputBytes(input: HashInputType): Uint8Array {
    return typeof input === 'string' ? utf8ToBytes(input) : input;
}

// Hex as a signature header spells it: pairs of hexadecimal digits, either case.
const hexPattern = /^(?:[0-9a-f]{2})*$/iu;

// A signature as bytes, read from hex when it is text, or undefined for text that isn't hex, which no HMAC is.
function signatureBytes(signature: Uint8Array | string): Uint8Array | undefined {
    if(typeof signature !== 'string') {
        return signature;
    }
    return hexPattern.test(signature) ? hexToBytes(signature) : undefined;
}

/**
 * The HMAC of text or bytes under a key as bytes of their own, as a key derivation that chains HMACs takes them. A
 * key given as text is its UTF-8 bytes.
 *
 * @example
 * Hmac.signBytes(chainCode, data, { algorithm: 'Sha512' }) // `BIP-32`'s child derivation
 */
function signBytes(
    key: HashInputType,
    input: HashInputType,
    options?: HashAlgorithmOptionsInterface,
): Uint8Array<ArrayBuffer> {
    return currentHmac().signBytes(options?.algorithm ?? 'Sha256', inputBytes(key), inputBytes(input));
}

/**
 * Hmac.signBytes's twin, answered asynchronously, for code that may run where Node isn't.
 *
 * @example
 * const dateKey = await Hmac.signBytesAsynchronously(`AWS4${secret}`, date);
 * const regionKey = await Hmac.signBytesAsynchronously(dateKey, region);
 */
function signBytesAsynchronously(
    key: HashInputType,
    input: HashInputType,
    options?: HashAlgorithmOptionsInterface,
): Promise<Uint8Array<ArrayBuffer>> {
    return currentHmac().signBytesAsynchronously(options?.algorithm ?? 'Sha256', inputBytes(key), inputBytes(input));
}

/**
 * The HMAC of text or bytes under a key, RFC 2104, over SHA-256 in lowercase hex unless the options say otherwise.
 * A key given as text is its UTF-8 bytes.
 *
 * @example
 * Hmac.sign(signingSecret, body) // A webhook's signature, to send
 */
function sign(key: HashInputType, input: HashInputType, options?: HashOptionsInterface): string {
    checkHashTextOptions('Hmac.sign', options?.algorithm ?? 'Sha256', options);
    return encodeHash(signBytes(key, input, options), options);
}

/**
 * Hmac.sign's twin, answered asynchronously, for code that may run where Node isn't. A lengthInCharacters the HMAC
 * can't be cut to is the caller's defect, and rejects with a RangeError.
 *
 * @example
 * await Hmac.signAsynchronously(signingSecret, `${timestamp}.${body}`) // Stripe's v1 signature, to send or log
 */
async function signAsynchronously(
    key: HashInputType,
    input: HashInputType,
    options?: HashOptionsInterface,
): Promise<string> {
    checkHashTextOptions('Hmac.signAsynchronously', options?.algorithm ?? 'Sha256', options);
    return encodeHash(await signBytesAsynchronously(key, input, options), options);
}

/**
 * Whether signature is the whole HMAC of input under key, compared in constant time. A signature is bytes, or text
 * read as hex in either case, as Stripe's v1 is. It arrives from whoever sent the request, so anything that isn't the
 * signature answers false rather than throwing: the wrong length, or text that isn't hex.
 *
 * @example
 * if(!Hmac.verify(signingSecret, `${header.t}.${body}`, header.v1)) return refuse();
 */
function verify(
    key: HashInputType,
    input: HashInputType,
    signature: Uint8Array | string,
    options?: HashAlgorithmOptionsInterface,
): boolean {
    const presented = signatureBytes(signature);
    if(presented === undefined) {
        return false;
    }
    return currentHmac().verify(options?.algorithm ?? 'Sha256', inputBytes(key), inputBytes(input), presented);
}

/**
 * Hmac.verify's twin, answered asynchronously, for code that may run where Node isn't.
 *
 * @example
 * if(!(await Hmac.verifyAsynchronously(signingSecret, `${header.t}.${body}`, header.v1))) return refuse();
 */
function verifyAsynchronously(
    key: HashInputType,
    input: HashInputType,
    signature: Uint8Array | string,
    options?: HashAlgorithmOptionsInterface,
): Promise<boolean> {
    const presented = signatureBytes(signature);
    if(presented === undefined) {
        return Promise.resolve(false);
    }
    return currentHmac().verifyAsynchronously(
        options?.algorithm ?? 'Sha256',
        inputBytes(key),
        inputBytes(input),
        presented,
    );
}

/*
 * A key drawn fresh for one comparison, from the platform's cryptographic source whatever random is in effect, since
 * a key a request could predict would let it forge the comparison.
 */
function comparisonKey(): Uint8Array<ArrayBuffer> {
    const key = new Uint8Array(32);
    RandomNativeAdapter.fillBytes(key);
    return key;
}

/**
 * Whether presented is the same text or bytes as expected, compared so its time tells neither where they differ nor
 * whether their lengths do: for a token a request presents against its secret. Each is signed under a key drawn
 * fresh for the call, and the two signatures compared in constant time, so a request learns nothing from how long the
 * answer took.
 *
 * @example
 * if(!Hmac.equalInConstantTime(request.headers.get('X-Webhook-Token') ?? '', webhookToken)) return refuse();
 */
function equalInConstantTime(presented: HashInputType, expected: HashInputType): boolean {
    const key = comparisonKey();
    return verify(key, presented, signBytes(key, expected));
}

/**
 * Hmac.equalInConstantTime's twin, answered asynchronously, for code that may run where Node isn't.
 *
 * @example
 * if(!(await Hmac.equalInConstantTimeAsynchronously(request.headers.get('X-Webhook-Token') ?? '', webhookToken))) {
 *     return refuse();
 * }
 */
async function equalInConstantTimeAsynchronously(presented: HashInputType, expected: HashInputType): Promise<boolean> {
    const key = comparisonKey();
    return verifyAsynchronously(key, presented, await signBytesAsynchronously(key, expected));
}

// Hmac as callers reach it: each call at once, and its asynchronous twin.
export interface HmacInterface {
    readonly sign: typeof sign;
    readonly signBytes: typeof signBytes;
    readonly verify: typeof verify;
    readonly equalInConstantTime: typeof equalInConstantTime;
    readonly signAsynchronously: typeof signAsynchronously;
    readonly signBytesAsynchronously: typeof signBytesAsynchronously;
    readonly verifyAsynchronously: typeof verifyAsynchronously;
    readonly equalInConstantTimeAsynchronously: typeof equalInConstantTimeAsynchronously;
}

/**
 * The Hmac capability: Hmac.sign, Hmac.signBytes, Hmac.verify and Hmac.equalInConstantTime, and the asynchronous
 * twins, each signing through the HMAC in effect.
 *
 * @example
 * const signature = Hmac.sign(signingSecret, body);
 * const verified = await Hmac.verifyAsynchronously(signingSecret, body, header.v1);
 */
export const Hmac: HmacInterface = {
    sign,
    signBytes,
    verify,
    equalInConstantTime,
    signAsynchronously,
    signBytesAsynchronously,
    verifyAsynchronously,
    equalInConstantTimeAsynchronously,
};
