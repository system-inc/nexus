/*
 * Everything about cookies, in three parts, in this order.
 *
 * Reading: a cookie from the Cookie header a request carries, found by name in the request's cookies, decrypted with
 * the caller's key provider when it was set encrypted, and read by the caller's parser. A cookie that is absent, won't
 * decrypt or won't parse answers undefined, and the last two are reported to the console, so a request goes on as if it
 * had sent none.
 *
 * Options: the plain computations of what a cookie is set with, a domain written to reach every subdomain and the
 * options of a secure cookie.
 *
 * Setting: SetCookie, the value of the Set-Cookie header a response carries, with the options it is built from.
 */

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { decryptData } from '@nexus/source/security/cryptography/Decryption';
import type { AuthenticatedDataType } from '@nexus/source/security/cryptography/EncryptionOperations';
import type { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';

// Reading

// Reads a cookie's value, answering undefined for a value it can't read.
export type CookieParserType<T> = (cookieValue: string) => T | undefined;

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
        console.error(`Error parsing cookie ${name}: `, error);
        return undefined;
    }
}

export function getCookie<T>(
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
}

export async function getEncryptedCookie<T>(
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
        // A cookie that will not decrypt is expected after an encryption key rotation or when a client sends a stale
        // or tampered value, so it is treated as absent and warned about, and a bug in the decryption goes on up. A
        // cookie that decrypts but will not parse is our own bad data, which is why the parse failure logs as an
        // error instead.
        rethrowIfBug(error);
        console.warn(`Error decrypting ${name} cookie: `, error);
    }

    if(!cookie) {
        return undefined;
    }

    return parsedCookie(name, cookie, parser);
}

// Options

// A cookie domain with its leading dot, so the cookie reaches every subdomain, or undefined when there is no domain.
export function normalizeCookieDomain(domain?: string): string | undefined {
    if(!domain) {
        return undefined;
    }
    const trimmedDomain = domain.trim();
    if(!trimmedDomain.startsWith('.')) {
        return `.${trimmedDomain}`;
    }
    return trimmedDomain;
}

// The options of a cookie only the server reads, sent over HTTPS alone and across sites, for the whole site.
export function secureCookieOptions(
    options: Pick<SetCookieOptions, 'name' | 'value' | 'maximumAge' | 'domain' | 'partitioned'>,
): SetCookieOptions {
    const sameSite: SetCookieOptions['sameSite'] = 'None';
    const secure = true;
    const domain = normalizeCookieDomain(options.domain);

    return {
        name: options.name,
        value: options.value,
        maximumAge: options.maximumAge,
        secure,
        sameSite,
        httpOnly: true,
        partitioned: options.partitioned,
        domain,
        path: '/',
    };
}

// Setting

export type SameSiteType = 'Strict' | 'Lax' | 'None';

export interface SetCookieOptions {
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

/**
 * Represents a cookie that can be set in a HTTP response.
 *
 * See `https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie`
 * for complete documentation on how Set-Cookie headers work.
 */
export class SetCookie {
    readonly name: string;
    readonly value: string;

    readonly domain: string | undefined;
    readonly expires: Date | undefined;
    readonly httpOnly: boolean | undefined;
    readonly maximumAge: number | undefined;
    readonly partitioned: boolean | undefined;
    readonly path: string | undefined;
    readonly secure: boolean | undefined;
    readonly sameSite: SameSiteType | undefined;

    constructor({
        name,
        value,
        domain,
        expires,
        httpOnly,
        maximumAge,
        partitioned,
        path,
        secure,
        sameSite,
    }: SetCookieOptions) {
        this.name = name;
        this.value = value;
        this.domain = domain;
        this.expires = expires;
        this.httpOnly = httpOnly;
        this.maximumAge = maximumAge;
        this.partitioned = partitioned;
        this.path = path;
        this.secure = secure;
        this.sameSite = sameSite;
    }

    /**
     * Returns the cookie as a string so it can be set in the response header 'Set-Cookie'.
     *
     * e.g.
     * Set-Cookie: <cookie-name>=<cookie-value>; Domain=<domain-value>; Secure; HttpOnly
     */
    toString(): string {
        let cookie = `${this.name}=${this.value}`;
        if(this.domain) {
            cookie += `; Domain=${this.domain}`;
        }
        if(this.expires) {
            cookie += `; Expires=${this.expires.toUTCString()}`;
        }
        if(this.maximumAge !== undefined) {
            // Max-Age=0 is the idiomatic "delete immediately" value; a truthy
            // check would drop it and leave the cookie undeleted.
            cookie += `; Max-Age=${this.maximumAge}`;
        }
        if(this.path) {
            cookie += `; Path=${this.path}`;
        }
        if(this.sameSite) {
            cookie += `; SameSite=${this.sameSite}`;
        }
        if(this.partitioned) {
            cookie += '; Partitioned';
        }
        if(this.secure) {
            cookie += '; Secure';
        }
        if(this.httpOnly) {
            cookie += '; HttpOnly';
        }
        return cookie;
    }
}
