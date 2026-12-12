/*
 * Web Crypto's engine for hashing, `crypto.subtle.digest`, which a Cloudflare Worker's environment and a page's hash
 * with: they have no node:crypto, and this imports nothing built into Node, which Hash.test.ts holds it to.
 *
 * Web Crypto answers only with a promise, so the synchronous members refuse as the bug a call to them is there, each
 * naming the asynchronous twin that answers instead, as a page's file system refuses its synchronous calls
 * (FileSystemWebBrowserAdapter.ts). Hash.start refuses too, since Web Crypto hashes only whole input, never a stream
 * piece by piece. Of the house's algorithms Web Crypto makes SHA-1, SHA-256, SHA-384 and SHA-512, and SHA-224, MD5 and
 * `RIPEMD-160` are refused by name in either form, so a caller learns the algorithm, not the form, is what this world
 * lacks.
 */

// Dependencies - Nexus
import type { HashAdapterInterface, HashAlgorithmType } from '@nexus/source/encoding/hashing/Hash';
import { BugError } from '@nexus/source/errors/Bug';

// Each algorithm's name as Web Crypto knows it, or undefined for one Web Crypto doesn't make, with the name the house's
// documents give it, which a refusal says.
const webCryptoAlgorithms: Readonly<
    Record<HashAlgorithmType, { readonly webCryptoName: string | undefined; readonly spokenName: string }>
> = {
    Sha256: { webCryptoName: 'SHA-256', spokenName: 'SHA-256' },
    Sha384: { webCryptoName: 'SHA-384', spokenName: 'SHA-384' },
    Sha512: { webCryptoName: 'SHA-512', spokenName: 'SHA-512' },
    Sha224: { webCryptoName: undefined, spokenName: 'SHA-224' },
    Sha1: { webCryptoName: 'SHA-1', spokenName: 'SHA-1' },
    Md5: { webCryptoName: undefined, spokenName: 'MD5' },
    Ripemd160: { webCryptoName: undefined, spokenName: 'RIPEMD-160' },
};

// What a Worker and a page lack, said by every synchronous refusal of this adapter's and HmacWebCryptoAdapter.ts's.
export const WebCryptoAsynchronousOnlyWords =
    'Web Crypto, which a Cloudflare Worker and a page hash with, answers only asynchronously';

/*
 * The algorithm's name as Web Crypto knows it. One Web Crypto doesn't make is refused as the bug asking for it in a
 * Worker or a page is, by the name its documents give it. Exported for HmacWebCryptoAdapter.ts, whose HMAC is made
 * over the same hashes.
 */
export function webCryptoHashName(algorithm: HashAlgorithmType): string {
    const named = webCryptoAlgorithms[algorithm];
    if(named.webCryptoName === undefined) {
        throw new BugError(
            `${named.spokenName} isn't made by Web Crypto, which a Cloudflare Worker and a page hash with: it makes ` +
                'SHA-1, SHA-256, SHA-384 and SHA-512 alone',
        );
    }
    return named.webCryptoName;
}

/*
 * The bytes Web Crypto reads: a view over their own ArrayBuffer, made without a copy, so a large upload isn't held
 * twice. Bytes over a SharedArrayBuffer, which Web Crypto refuses, are copied. Exported for HmacWebCryptoAdapter.ts,
 * which hands Web Crypto its key and input the same way.
 */
export function webCryptoBytes(input: Uint8Array): Uint8Array<ArrayBuffer> {
    if(input.buffer instanceof ArrayBuffer) {
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    return Uint8Array.from(input);
}

export const HashWebCryptoAdapter: HashAdapterInterface = {
    digestBytes: function(algorithm) {
        webCryptoHashName(algorithm);
        throw new BugError(
            'Hash.digest, Hash.digestBytes, Hash.digestFields and Hash.digestJson are synchronous, and ' +
                `${WebCryptoAsynchronousOnlyWords}; their twins answer it there: Hash.digestAsynchronously, ` +
                'Hash.digestBytesAsynchronously, Hash.digestFieldsAsynchronously and Hash.digestJsonAsynchronously',
        );
    },
    digestBytesAsynchronously: async function(algorithm, input) {
        const hashBuffer = await crypto.subtle.digest(webCryptoHashName(algorithm), webCryptoBytes(input));
        return new Uint8Array(hashBuffer);
    },
    start: function(algorithm) {
        webCryptoHashName(algorithm);
        throw new BugError(
            `Hash.start hashes pieces as they arrive, and ${WebCryptoAsynchronousOnlyWords}, and only whole input; ` +
                'join the pieces and call Hash.digestAsynchronously or Hash.digestBytesAsynchronously',
        );
    },
};
