/*
 * JSON Web Token signer
 * Hand-rolled, zero-dependency JWT signing. Supports ES256 (ECDSA P-256 with
 * SHA-256) used by APNs and Sign in with Apple, and RS256 (RSA PKCS#1 v1.5
 * with SHA-256) used by Google service-account domain-wide-delegation flows.
 *
 * Wire format (RFC 7519): `base64url(header).base64url(payload).base64url(signature)`.
 * For ES256, `signature` is the raw `r || s` concatenation (64 bytes) per RFC
 * 7518 section 3.4, rather than the DER encoding that many crypto libraries
 * default to. WebCrypto's ECDSA emits raw `r || s` natively, so no encoding
 * flag is needed here (Node's older `createSign` path required
 * `dsaEncoding: 'ieee-p1363'` to get the same bytes). For RS256,
 * `RSASSA-PKCS1-v1_5` is exactly what JWS expects, again with no extra conversion.
 *
 * This file deliberately uses the WebCrypto API (`crypto.subtle`) instead of
 * `node:crypto`. Nexus is the shared floor imported by both the Node tooling in
 * this repo and by Base, which runs on Cloudflare Workers and Edge runtimes
 * where `node:crypto` is absent. A `node:crypto` import here would compile fine
 * and then fail at runtime the first time a Worker touched it. WebCrypto is
 * available in Node 16+, browsers, Workers, Deno, and Bun.
 */

export type JsonWebTokenAlgorithmType = 'ES256' | 'RS256';

export interface JsonWebTokenHeaderInterface {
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
     * contain) or as the raw PKCS#8 DER bytes. `Buffer` is intentionally absent
     * from this union because it is a Node-only type and nexus has to stay
     * runtime-neutral; a `Buffer` is a `Uint8Array` at runtime, so existing Node
     * callers still type-check and still work.
     */
    privateKey: string | ArrayBuffer | Uint8Array;
    // Optional fields merged into the header before encoding.
    header?: Partial<JsonWebTokenHeaderInterface>;
}

// WebCrypto import parameters per algorithm. ES256 is ECDSA over P-256; RS256
// is `RSASSA-PKCS1-v1_5`. Both hash with SHA-256, per RFC 7518 section 3.1.
const algorithmImportParameters: Record<JsonWebTokenAlgorithmType, EcKeyImportParams | RsaHashedImportParams> = {
    ES256: { name: 'ECDSA', namedCurve: 'P-256' },
    RS256: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
};

// WebCrypto sign parameters per algorithm. ECDSA needs the digest named at sign
// time (it is not baked into the key), while `RSASSA-PKCS1-v1_5` carries its
// hash on the imported key and takes only the algorithm name.
const algorithmSignParameters: Record<JsonWebTokenAlgorithmType, EcdsaParams | AlgorithmIdentifier> = {
    ES256: { name: 'ECDSA', hash: 'SHA-256' },
    RS256: { name: 'RSASSA-PKCS1-v1_5' },
};

// Base64 alphabets differ between PEM (standard, RFC 4648 section 4) and JWS
// (URL-safe and unpadded, RFC 4648 section 5), so the two directions are kept
// as separate helpers rather than one leaky shared one.
function base64UrlEncodeBytes(bytes: Uint8Array): string {
    let binary = '';
    for(let index = 0; index < bytes.length; index++) {
        binary += String.fromCharCode(bytes[index]!);
    }
    // `btoa` is the runtime-neutral encoder, present in Node 16+, browsers, and Workers.
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlEncodeText(text: string): string {
    return base64UrlEncodeBytes(new TextEncoder().encode(text));
}

function bytesFromBase64(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for(let index = 0; index < binary.length; index++) {
        bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
}

/*
 * Matches the PKCS#8 armor. Only `PRIVATE KEY` is accepted: `RSA PRIVATE KEY`
 * is PKCS#1 and `EC PRIVATE KEY` is SEC1, and WebCrypto's `importKey` has no
 * format for either, so silently feeding those bytes to a 'pkcs8' import would
 * fail deep inside the crypto layer with an opaque message. Better to name the
 * problem here. Converting PKCS#1 or SEC1 to PKCS#8 requires wrapping the key in
 * an `ASN.1` `PrivateKeyInfo` structure, which is a DER writer this file does
 * not have; callers holding those forms should convert once with
 * `openssl pkcs8 -topk8 -nocrypt`.
 */
const pkcs8PemPattern = /-----BEGIN PRIVATE KEY-----([\s\S]*?)-----END PRIVATE KEY-----/;
const unsupportedPemPattern = /-----BEGIN ([A-Z0-9 ]*?)PRIVATE KEY-----/;

// Turn whatever the caller handed us into the PKCS#8 DER bytes that
// `crypto.subtle.importKey` requires. Unlike `node:crypto`, WebCrypto has no
// PEM reader of its own, so stripping the armor is our job.
function pkcs8DerBytesFromPrivateKey(privateKey: string | ArrayBuffer | Uint8Array): Uint8Array {
    if(typeof privateKey !== 'string') {
        return privateKey instanceof Uint8Array ? privateKey : new Uint8Array(privateKey);
    }

    const pkcs8Match = privateKey.match(pkcs8PemPattern);
    if(pkcs8Match) {
        // Strip all whitespace: PEM bodies are hard-wrapped at 64 columns, and
        // keys that have traveled through JSON often carry literal newlines.
        return bytesFromBase64(pkcs8Match[1]!.replace(/\s+/g, ''));
    }

    const unsupportedMatch = privateKey.match(unsupportedPemPattern);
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

    const header: JsonWebTokenHeaderInterface = {
        alg: options.algorithm,
        typ: 'JWT',
        ...options.header,
    };

    const encodedHeader = base64UrlEncodeText(JSON.stringify(header));
    const encodedPayload = base64UrlEncodeText(JSON.stringify(payload));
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
        await crypto.subtle.sign(
            algorithmSignParameters[options.algorithm],
            cryptoKey,
            new TextEncoder().encode(signingInput),
        ),
    );

    return `${signingInput}.${base64UrlEncodeBytes(signature)}`;
}
