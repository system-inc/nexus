// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import type { SetCookieOptions } from '@nexus/source/protocols/http/SetCookie';
import { decryptData } from '@nexus/source/security/cryptography/Decryption';
import type { AuthenticatedDataType } from '@nexus/source/security/cryptography/EncryptionOperations';
import type { EncryptionKeyProvider } from '@nexus/source/security/secrets/EncryptionKeyProvider';

export namespace Cookies {
    export type GetCookieParserType<T> = (cookieValue: string) => T | undefined;

    export function normalizeDomain(domain?: string): string | undefined {
        if(!domain) {
            return undefined;
        }
        const trimmedDomain = domain.trim();
        if(!trimmedDomain.startsWith('.')) {
            return `.${trimmedDomain}`;
        }
        return trimmedDomain;
    }

    export function getCookie<T>(
        cookies: DictionaryType<string> | undefined,
        name: string,
        parser: GetCookieParserType<T>,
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

        // Try to parse the cookie. A parser answers undefined for a value it can't read; one that throws is reported
        // and the cookie treated as absent, and a bug in it goes on up.
        try {
            return parser(cookie);
        }
        catch(error) {
            rethrowIfBug(error);
            console.error(`Error parsing cookie ${name}: `, error);
            return undefined;
        }
    }

    export async function getEncryptedCookie<T>(
        cookies: DictionaryType<string> | undefined,
        name: string,
        parser: GetCookieParserType<T>,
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
            // below logs as an error instead.
            rethrowIfBug(error);
            console.warn(`Error decrypting ${name} cookie: `, error);
        }

        if(!cookie) {
            return undefined;
        }

        // Try to parse the cookie. A parser answers undefined for a value it can't read; one that throws is reported
        // and the cookie treated as absent, and a bug in it goes on up.
        try {
            return parser(cookie);
        }
        catch(error) {
            rethrowIfBug(error);
            console.error(`Error parsing cookie ${name}: `, error);
            return undefined;
        }
    }

    export function secureCookieOptions(
        options: Pick<SetCookieOptions, 'name' | 'value' | 'maximumAge' | 'domain' | 'partitioned'>,
    ): SetCookieOptions {
        const sameSite: SetCookieOptions['sameSite'] = 'None';
        const secure = true;
        const domain = normalizeDomain(options.domain);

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
}
