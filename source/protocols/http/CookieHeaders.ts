/*
 * CookieHeaders, the vocabulary of the two headers that carry cookies: the one `Cookie` header a request carries, every
 * cookie the browser holds for the request's URL as `name=value` pairs joined by `; `, and the `Set-Cookie` headers a
 * response sets, one per cookie, each naming one cookie's value and attributes. In four parts, in this order.
 *
 * Grammar: a `Cookie` header's text read into its cookies, name to value (parse), and one cookie written as one
 * `Set-Cookie` line (encode), as RFC 6265 has them. One parser and one serializer serve the server, which reads a
 * request's header and writes a response's, and the browser's cookie jar (Cookies.ts), whose document.cookie reads in
 * the same grammar and is written a `Set-Cookie` line at a time.
 *
 * Reading: a cookie from the cookies a request carries, found by name, decrypted with the caller's key provider when it
 * was set encrypted, and read by the caller's parser. A cookie that is absent, won't decrypt or won't parse answers
 * undefined, and the last two are reported to the console, so a request goes on as if it had sent none.
 *
 * Setting: one `Set-Cookie` header appended to a response's headers per cookie, as the protocol has it. A cookie is safe
 * by default, read only by the server, sent over HTTPS alone, kept from cross-site requests other than top-level
 * navigation, and for the whole site; a field the caller gives wins over its default.
 *
 * Clearing: a cookie set empty and expired at once, with the same safe defaults.
 */

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { Log } from '@nexus/source/log/Log';
import { decodeUrlComponent } from '@nexus/source/protocols/Url';
import { HttpHeaderSetCookie } from '@nexus/source/protocols/http/HttpHeaders';
import type { AuthenticatedDataType } from '@nexus/source/security/cryptography/AesGcm';
import { decryptData } from '@nexus/source/security/cryptography/Decryption';
import { encryptData } from '@nexus/source/security/cryptography/Encryption';
import type { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';

// Reads a cookie's value, answering undefined for a value it can't read.
export type CookieParserType<T> = (cookieValue: string) => T | undefined;

export type SameSiteType = 'Strict' | 'Lax' | 'None';

/*
 * One cookie's fields, as a response sets it. See `https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie`
 * for what each one means to a browser.
 */
export interface CookieInterface {
    name: string;
    value: string;
    domain?: string;
    expires?: Date;
    httpOnly?: boolean;
    maximumAge?: number;
    partitioned?: boolean;
    path?: string;
    secure?: boolean;
    sameSite?: SameSiteType;
}

/*
 * Where a cookie is set: anything a header can be appended to. A web Headers fits, as do Next's and Base's response
 * headers, and a test's recording fake.
 */
interface AppendableHeadersInterface {
    append: (name: string, value: string) => void;
}

/*
 * The characters a cookie's value can't carry as they are, every one outside RFC 6265's cookie-octet (control
 * characters, whitespace, `"`, `,`, `;`, `\` and everything beyond ASCII), and `%`, which starts an escape, so that
 * reading a value back gives exactly the value written.
 */
const unsafeCookieValueCharacters = /[^\x21\x23\x24\x26-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]+/gu;

/*
 * A value as a `Set-Cookie` line carries it: each character a cookie value can't carry percent-encoded as UTF-8, and
 * every other character as it is, so a value that is already a valid cookie value, as an encrypted one in base64 is,
 * is written byte for byte.
 */
function encodeCookieValue(value: string): string {
    return value.replace(unsafeCookieValueCharacters, function(characters) {
        return encodeURIComponent(characters);
    });
}

// A value as a `Cookie` header carries it, with its percent escapes decoded, or as it is when an escape is malformed.
function decodeCookieValue(value: string): string {
    const decoded = decodeUrlComponent(value);
    return decoded.outcome === 'Success' ? decoded.text : value;
}

/*
 * The value read by the parser. A parser answers undefined for a value it can't read; one that throws is reported and
 * the cookie treated as absent, and a bug in it goes on up.
 */
function parsedCookie<T>(name: string, cookie: string, parser: CookieParserType<T>): T | undefined {
    try {
        return parser(cookie);
    }
    catch(error) {
        rethrowIfBug(error);
        Log.error(`Error parsing cookie ${name}: `, error);
        return undefined;
    }
}

export const CookieHeaders = {
    // Grammar

    /*
     * The cookies a `Cookie` header's text carries, name to value, as a request's header or document.cookie has them:
     * `name=value; other=value`. Each pair is trimmed of the spaces around it, and its value's percent escapes decoded,
     * as encode writes them. A pair with no `=` or no name names no cookie, since a cookie's name is a token, and is
     * left out. A name carried twice answers its first value, which a browser sends for the cookie with the longest
     * path, the one most particular to the request. An absent header answers no cookies.
     */
    parse: function(cookieHeaderText: string | null | undefined): DictionaryType<string> {
        const cookies = new Map<string, string>();
        for(const pair of (cookieHeaderText ?? '').split(';')) {
            const separatorIndex = pair.indexOf('=');
            const name = separatorIndex === -1 ? '' : pair.slice(0, separatorIndex).trim();
            if(name !== '' && !cookies.has(name)) {
                cookies.set(name, decodeCookieValue(pair.slice(separatorIndex + 1).trim()));
            }
        }
        return Object.fromEntries(cookies);
    },

    /*
     * One cookie's `Set-Cookie` line, `<name>=<value>; Domain=<domain>; Secure; HttpOnly`, with only the fields it
     * gives. The value is percent-encoded where RFC 6265 forbids a character in it, as parse decodes it.
     */
    encode: function(cookie: CookieInterface): string {
        let text = `${cookie.name}=${encodeCookieValue(cookie.value)}`;
        if(cookie.domain) {
            text += `; Domain=${cookie.domain}`;
        }
        if(cookie.expires) {
            text += `; Expires=${cookie.expires.toUTCString()}`;
        }
        if(cookie.maximumAge !== undefined) {
            // Max-Age=0 is the idiomatic "delete immediately" value; a truthy check would drop it and leave the cookie
            // undeleted.
            text += `; Max-Age=${String(cookie.maximumAge)}`;
        }
        if(cookie.path) {
            text += `; Path=${cookie.path}`;
        }
        if(cookie.sameSite) {
            text += `; SameSite=${cookie.sameSite}`;
        }
        if(cookie.partitioned) {
            text += '; Partitioned';
        }
        if(cookie.secure) {
            text += '; Secure';
        }
        if(cookie.httpOnly) {
            text += '; HttpOnly';
        }
        return text;
    },

    // Reading

    get: function<T>(
        cookies: DictionaryType<string> | undefined,
        name: string,
        parser: CookieParserType<T>,
    ): T | undefined {
        // Make sure we have cookies
        if(!cookies) {
            return undefined;
        }

        // Try to get the cookie from the cookie jar
        const cookie = cookies[name];
        if(!cookie) {
            return undefined;
        }

        return parsedCookie(name, cookie, parser);
    },

    getEncrypted: async function<T>(
        cookies: DictionaryType<string> | undefined,
        name: string,
        parser: CookieParserType<T>,
        encryptionKeyProvider: EncryptionKeyProvider,
        authenticatedData?: AuthenticatedDataType,
    ): Promise<T | undefined> {
        // Make sure we have cookies
        if(!cookies) {
            return undefined;
        }

        // Get the encrypted cookie from the request cookies
        const encryptedCookie = cookies[name];
        if(!encryptedCookie) {
            return undefined;
        }

        // Try to decrypt the cookie
        let cookie;
        try {
            const decryptedDeviceCookie = await decryptData(encryptedCookie, encryptionKeyProvider, authenticatedData);
            if(typeof decryptedDeviceCookie !== 'string') {
                throw new Error(`Invalid ${name} cookie: decrypted value was not a string`);
            }
            cookie = decryptedDeviceCookie;
        }
        catch(error) {
            // A cookie that will not decrypt is expected after an encryption key rotation or when a client sends a
            // stale or tampered value, so it is treated as absent and warned about, and a bug in the decryption goes
            // on up. A cookie that decrypts but will not parse is our own bad data, which is why the parse failure
            // logs as an error instead.
            rethrowIfBug(error);
            Log.warning(`Error decrypting ${name} cookie: `, error);
        }

        if(!cookie) {
            return undefined;
        }

        return parsedCookie(name, cookie, parser);
    },

    // Setting

    /*
     * Appends one Set-Cookie header. Unless the cookie says otherwise it is `HttpOnly`, `Secure`, `SameSite=Lax` and
     * `Path=/`; a field it gives wins, so `httpOnly: false` lets scripts read it, on purpose. The domain is written as
     * given: a browser ignores a leading dot, and a cookie with a domain reaches its subdomains either way.
     */
    set: function(headers: AppendableHeadersInterface, cookie: CookieInterface): void {
        headers.append(
            HttpHeaderSetCookie,
            CookieHeaders.encode({
                ...cookie,
                httpOnly: cookie.httpOnly ?? true,
                secure: cookie.secure ?? true,
                sameSite: cookie.sameSite ?? 'Lax',
                path: cookie.path ?? '/',
            }),
        );
    },

    // Seals the value with the preferred key of the provider, so getEncrypted opens it, then sets it as set does.
    setEncrypted: async function(
        headers: AppendableHeadersInterface,
        cookie: CookieInterface,
        encryptionKeyProvider: EncryptionKeyProvider,
        authenticatedData?: AuthenticatedDataType,
    ): Promise<void> {
        CookieHeaders.set(headers, {
            ...cookie,
            value: await encryptData(cookie.value, encryptionKeyProvider, authenticatedData),
        });
    },

    // Clearing

    /*
     * Sets the cookie empty with `Max-Age=0` and set's safe defaults, so the browser drops it at once. A cookie only
     * clears when its domain and path match how it was set, so give the same ones it was set with.
     */
    remove: function(
        headers: AppendableHeadersInterface,
        name: string,
        options: { domain?: string; path?: string } = {},
    ): void {
        CookieHeaders.set(headers, { name, value: '', maximumAge: 0, domain: options.domain, path: options.path });
    },
};
