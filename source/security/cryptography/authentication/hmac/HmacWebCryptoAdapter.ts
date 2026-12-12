/*
 * Web Crypto's engine for keyed hashing, `crypto.subtle`'s sign and verify, which a Cloudflare Worker's environment and
 * a page's sign with: they have no node:crypto, and this imports nothing built into Node, which Hmac.test.ts holds it
 * to. A signature is verified by Web Crypto's own verify, which compares in constant time.
 *
 * Web Crypto answers only with a promise, so the synchronous members refuse as the bug a call to them is there, each
 * naming the asynchronous twins that answer instead, as HashWebCryptoAdapter.ts's do. SHA-224, MD5 and `RIPEMD-160`,
 * which Web Crypto doesn't make, are refused by name in either form.
 */

// Dependencies - Nexus
import type { HashAlgorithmType } from '@nexus/source/encoding/hashing/Hash';
import {
    WebCryptoAsynchronousOnlyWords,
    webCryptoBytes,
    webCryptoHashName,
} from '@nexus/source/encoding/hashing/hash/HashWebCryptoAdapter';
import { BugError } from '@nexus/source/errors/Bug';
import type { HmacAdapterInterface } from '@nexus/source/security/cryptography/authentication/Hmac';

// A key for HMAC over the algorithm, able to sign and verify, kept inside Web Crypto.
function importKey(algorithm: HashAlgorithmType, key: Uint8Array): Promise<CryptoKey> {
    return crypto.subtle.importKey(
        'raw',
        webCryptoBytes(key),
        { name: 'HMAC', hash: { name: webCryptoHashName(algorithm) } },
        false,
        ['sign', 'verify'],
    );
}

// Refuses a synchronous call, after refusing an algorithm Web Crypto doesn't make, which no twin would make either.
function refuseSynchronous(algorithm: HashAlgorithmType): never {
    webCryptoHashName(algorithm);
    throw new BugError(
        `Hmac.sign, Hmac.signBytes, Hmac.verify and Hmac.equalInConstantTime are synchronous, and ` +
            `${WebCryptoAsynchronousOnlyWords}; their twins answer it there: Hmac.signAsynchronously, ` +
            'Hmac.signBytesAsynchronously, Hmac.verifyAsynchronously and Hmac.equalInConstantTimeAsynchronously',
    );
}

export const HmacWebCryptoAdapter: HmacAdapterInterface = {
    signBytes: refuseSynchronous,
    signBytesAsynchronously: async function(algorithm, key, input) {
        const signature = await crypto.subtle.sign('HMAC', await importKey(algorithm, key), webCryptoBytes(input));
        return new Uint8Array(signature);
    },
    verify: refuseSynchronous,
    verifyAsynchronously: async function(algorithm, key, input, signature) {
        return crypto.subtle.verify(
            'HMAC',
            await importKey(algorithm, key),
            webCryptoBytes(signature),
            webCryptoBytes(input),
        );
    },
};
