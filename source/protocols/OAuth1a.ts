/*
 * OAuth 1.0a request signing (RFC 5849): the `Authorization` header that proves a request comes from a consumer holding
 * its secret, and from the user whose token it carries, by an HMAC-SHA1 signature over the method, the URL and every
 * parameter the request sends. X's API and its Ads API still take it, as does any provider left on 1.0a.
 *
 * The signature is computed with Web Crypto, so a request signs the same in Node, a browser and a Cloudflare Worker.
 */

// Dependencies - Nexus
import { bytesToBase64, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { generateNonce } from '@nexus/source/security/NonceGeneration';
import type { Secret } from '@nexus/source/security/secrets/Secret';
import { Clock } from '@nexus/source/time/Clock';

/*
 * A request to sign. The secrets are wrapped in Secret so this object can be logged or serialized without leaking
 * them; they are revealed only to build the signing key.
 */
export interface OAuth1aOptionsInterface {
    // The HTTP method, in any case, signed in uppercase.
    method: string;
    // The URL the request goes to. Its query's parameters are signed with the rest, and the URL is signed without them.
    url: string;
    consumerKey: string;
    consumerSecret: Secret<string>;
    /*
     * The token and its secret: the user's access token, or the temporary token while trading a verifier for one.
     * Absent while asking for a temporary token, a request the consumer's credentials alone sign.
     */
    token?: string;
    tokenSecret?: Secret<string>;
    /*
     * OAuth's own parameters beyond the ones every request carries, as `oauth_callback` when asking for a temporary
     * token and `oauth_verifier` when trading it, signed and sent in the header. They can't replace the ones every
     * request carries.
     */
    protocolParameters?: Record<string, string>;
    // A form-encoded body's parameters, signed with the rest. A body of any other type, JSON among them, is not signed.
    bodyParameters?: Record<string, string>;
    /*
     * The nonce the request carries, a fresh one from the platform's cryptographic source unless one is given, as a
     * test reproducing a published example gives its own.
     */
    nonce?: string;
}

/*
 * Percent-encodes text the way OAuth requires (RFC 5849 section 3.6, after RFC 3986): every byte but letters, digits
 * and `-._~` is encoded, its hexadecimal in uppercase. encodeURIComponent leaves `!'()*` as they are, which would sign
 * a base string, and build a signing key, a provider can't reproduce.
 */
function percentEncode(text: string): string {
    return encodeURIComponent(text).replace(/[!'()*]/gu, function(character) {
        return `%${character.charCodeAt(0).toString(16).toUpperCase()}`;
    });
}

/*
 * Orders two texts by their code units. RFC 5849 section 3.4.1.3.2 sorts parameters by their bytes, and every text
 * compared here is already percent-encoded ASCII, where code units and bytes agree; a locale's collation would not.
 */
function compareByCodeUnits(left: string, right: string): number {
    if(left < right) {
        return -1;
    }
    return left > right ? 1 : 0;
}

// The HMAC-SHA1 of text under a key, both as their UTF-8 bytes, in Base64.
async function hmacSha1InBase64(key: string, text: string): Promise<string> {
    const cryptoKey = await crypto.subtle.importKey(
        'raw',
        utf8ToBytes(key),
        { name: 'HMAC', hash: { name: 'SHA-1' } },
        false,
        ['sign'],
    );
    return bytesToBase64(await crypto.subtle.sign('HMAC', cryptoKey, utf8ToBytes(text)));
}

/**
 * The value of the `Authorization` header that signs a request with OAuth 1.0a and HMAC-SHA1, at the time on the clock
 * in effect.
 *
 * The signature covers OAuth's parameters, the URL's query and a form-encoded body's parameters, each name and value
 * percent-encoded and the pairs sorted by name and then by value; the URL, signed without its query or fragment; and
 * the method (RFC 5849 section 3.4.1). Its key is the consumer's secret and the token's, percent-encoded and joined by
 * `&`, the second empty when no token is held.
 *
 * @example
 * await generateOAuth1aHeader({ method: 'POST', url, consumerKey, consumerSecret, token, tokenSecret })
 * // 'OAuth oauth_consumer_key="...",oauth_nonce="...",oauth_signature="...",...'
 */
export async function generateOAuth1aHeader(options: OAuth1aOptionsInterface): Promise<string> {
    const url = new URL(options.url);

    const protocolParameters: Record<string, string> = {
        ...options.protocolParameters,
        oauth_consumer_key: options.consumerKey,
        oauth_nonce: options.nonce ?? generateNonce(),
        oauth_signature_method: 'HMAC-SHA1',
        oauth_timestamp: String(Math.floor(Clock.nowInMilliseconds() / 1000)),
        oauth_version: '1.0',
        ...(options.token !== undefined ? { oauth_token: options.token } : {}),
    };

    // Every parameter the request sends, encoded, then sorted by name and, for a name sent twice, by value.
    const signedParameters = [
        ...Object.entries(protocolParameters),
        ...url.searchParams.entries(),
        ...Object.entries(options.bodyParameters ?? {}),
    ]
        .map(function([name, value]): [string, string] {
            return [percentEncode(name), percentEncode(value)];
        })
        .sort(function(left, right) {
            const byName = compareByCodeUnits(left[0], right[0]);
            return byName !== 0 ? byName : compareByCodeUnits(left[1], right[1]);
        });
    const parameterText = signedParameters
        .map(function([name, value]) {
            return `${name}=${value}`;
        })
        .join('&');

    // The URL as signed: its scheme and host in lowercase and a default port left out, as URL writes them, and no query.
    const signedUrl = `${url.protocol}//${url.host}${url.pathname}`;
    const baseText = [options.method.toUpperCase(), percentEncode(signedUrl), percentEncode(parameterText)].join('&');

    // The secrets are revealed here, at the signing key, and nowhere else.
    const signingKey = `${percentEncode(options.consumerSecret.reveal())}&${percentEncode(options.tokenSecret?.reveal() ?? '')}`;
    const signature = await hmacSha1InBase64(signingKey, baseText);

    const headerParameters = Object.entries({ ...protocolParameters, oauth_signature: signature })
        .sort(function(left, right) {
            return compareByCodeUnits(left[0], right[0]);
        })
        .map(function([name, value]) {
            return `${percentEncode(name)}="${percentEncode(value)}"`;
        });
    return `OAuth ${headerParameters.join(',')}`;
}
