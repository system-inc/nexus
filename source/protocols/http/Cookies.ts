// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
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
        domain = domain.trim();
        if(!domain.startsWith('.')) {
            return `.${domain}`;
        }
        return domain;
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

        // Try to parse the cookie
        try {
            return parser(cookie);
        }
        catch(error) {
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
        let cookie: string | undefined = undefined;
        try {
            const decryptedDeviceCookie = await decryptData(encryptedCookie, encryptionKeyProvider, authenticatedData);
            if(typeof decryptedDeviceCookie !== 'string') {
                throw new Error(`Invalid ${name} cookie: decrypted value was not a string`);
            }
            cookie = decryptedDeviceCookie;
        }
        catch(error) {
            // TODO decide if we want this log or anythign else here
            console.log(`Error decrypting ${name} cookie: `, error);
        }

        if(!cookie) {
            return undefined;
        }

        // Try to parse the cookie
        try {
            return parser(cookie);
        }
        catch(error) {
            console.error(`Error parsing cookie ${name}: `, error);
            return undefined;
        }
    }

    export function secureCookieOptions(
        options: Pick<SetCookieOptions, 'name' | 'value' | 'maximumAge' | 'domain' | 'partitioned'>,
    ): SetCookieOptions {
        const sameSite: SetCookieOptions['sameSite'] = 'None';
        const secure = true;
        const domain = Cookies.normalizeDomain(options.domain);

        return {
            name: options.name,
            value: options.value,
            maximumAge: options.maximumAge,
            secure: secure,
            sameSite: sameSite,
            httpOnly: true,
            partitioned: options.partitioned,
            domain: domain,
            path: '/',
        };
    }
}
