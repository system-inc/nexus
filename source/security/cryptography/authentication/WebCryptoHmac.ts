/*
 * WebCryptoHmac - Hmac.ts's HMAC for where Node isn't: a Cloudflare Worker without Node's compatibility, a page. It
 * signs and verifies through Web Crypto (`crypto.subtle`), so it is asynchronous, and it imports nothing built into
 * Node, so it loads where Hmac.ts can't. A webhook's signature is checked here: Stripe's, in hex, over SHA-256.
 *
 * Same options, same answers: a key or input given as text is its UTF-8 bytes, SHA-256 in lowercase hex unless asked
 * otherwise, spelled and cut as HashOptions.ts spells and cuts every hash, so a value here equals Hmac.ts's hmac of
 * it, which a test holds. Web Crypto makes HMAC over SHA-1, SHA-256 and SHA-512 among the house's algorithms.
 *
 * verifyHmacAsynchronously compares through Web Crypto's own verify, which compares in constant time, so a signature
 * is never checked by comparing text, whose time tells an attacker how much of a forgery was right.
 */

// Dependencies - Nexus
import { hexToBytes } from '@nexus/source/encoding/ByteEncoding';
import { checkHashTextOptions, encodeHash, type HashInputType } from '@nexus/source/encoding/hashing/HashOptions';
import {
    webCryptoBytes,
    type WebCryptoHashAlgorithmOptionsInterface,
    WebCryptoHashNames,
    type WebCryptoHashOptionsInterface,
} from '@nexus/source/encoding/hashing/WebCryptoHash';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';

// A key for HMAC over the algorithm, able to sign and verify, kept inside Web Crypto.
function importKey(
    key: HashInputType,
    options: WebCryptoHashAlgorithmOptionsInterface | undefined,
): Promise<CryptoKey> {
    return crypto.subtle.importKey(
        'raw',
        webCryptoBytes(key),
        { name: 'HMAC', hash: { name: WebCryptoHashNames[options?.algorithm ?? 'Sha256'] } },
        false,
        ['sign', 'verify'],
    );
}

/**
 * The HMAC of text or bytes under a key, as bytes of their own, as a chained derivation takes them: AWS's Signature
 * Version 4 signs each step's output with the next.
 *
 * @example
 * const dateKey = await hmacBytesAsynchronously(`AWS4${secret}`, date);
 * const regionKey = await hmacBytesAsynchronously(dateKey, region);
 */
export async function hmacBytesAsynchronously(
    key: HashInputType,
    input: HashInputType,
    options?: WebCryptoHashAlgorithmOptionsInterface,
): Promise<Uint8Array<ArrayBuffer>> {
    const signature = await crypto.subtle.sign('HMAC', await importKey(key, options), webCryptoBytes(input));
    return new Uint8Array(signature);
}

/**
 * The HMAC of text or bytes under a key, RFC 2104, over SHA-256 in lowercase hex unless the options say otherwise,
 * equal to Hmac.ts's hmac of the same. A lengthInCharacters the HMAC can't be cut to is the caller's defect, and
 * rejects with a RangeError.
 *
 * @example
 * await hmacAsynchronously(signingSecret, `${timestamp}.${body}`) // Stripe's v1 signature, to send or log
 */
export async function hmacAsynchronously(
    key: HashInputType,
    input: HashInputType,
    options?: WebCryptoHashOptionsInterface,
): Promise<string> {
    checkHashTextOptions('hmacAsynchronously', options?.algorithm ?? 'Sha256', options);
    return encodeHash(await hmacBytesAsynchronously(key, input, options), options);
}

// Hex as a signature header spells it: pairs of hexadecimal digits, either case.
const hexPattern = /^(?:[0-9a-f]{2})*$/iu;

/**
 * Whether signature is the whole HMAC of input under key, compared in constant time by Web Crypto. A signature is
 * bytes, or text read as hex, as Stripe's v1 is. It arrives from whoever sent the request, so anything that isn't the
 * signature answers false rather than throwing: the wrong length, or text that isn't hex.
 *
 * @example
 * if(!(await verifyHmacAsynchronously(signingSecret, `${header.t}.${body}`, header.v1))) return refuse();
 */
export async function verifyHmacAsynchronously(
    key: HashInputType,
    input: HashInputType,
    signature: Uint8Array | string,
    options?: WebCryptoHashAlgorithmOptionsInterface,
): Promise<boolean> {
    if(typeof signature === 'string' && !hexPattern.test(signature)) {
        return false;
    }
    const signatureBytes = typeof signature === 'string' ? hexToBytes(signature) : webCryptoBytes(signature);
    return crypto.subtle.verify('HMAC', await importKey(key, options), signatureBytes, webCryptoBytes(input));
}

/**
 * Whether presented is the same text or bytes as expected, compared so its time tells neither where they differ nor
 * whether their lengths do: for a token a request presents against its secret. Each is signed under a key drawn
 * fresh for the call, and the two signatures compared by Web Crypto's verify in constant time, so a request learns
 * nothing from how long the answer took. The key is drawn from the platform's cryptographic source whatever random is
 * in effect, since a predictable key would let a request forge the comparison.
 *
 * @example
 * if(!(await equalInConstantTimeAsynchronously(request.headers.get('X-Webhook-Token') ?? '', webhookToken))) {
 *     return refuse();
 * }
 */
export async function equalInConstantTimeAsynchronously(
    presented: HashInputType,
    expected: HashInputType,
): Promise<boolean> {
    const key = new Uint8Array(32);
    RandomNativeAdapter.fillBytes(key);
    return verifyHmacAsynchronously(key, presented, await hmacBytesAsynchronously(key, expected));
}
