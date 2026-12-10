/*
 * The browser's cookie jar: the cookies a web browser holds for the site, shared by every tab, changed by a server's
 * `Set-Cookie` as well as by the page, and outliving the page. The jar is state of the world, so it is a capability,
 * and Cookies is how code reaches it: Cookies.read(name), Cookies.write(name, value, options) and Cookies.remove(name,
 * options) ask currentCookies(), the jar runWithCookies handed the work, or the entered environment's (see
 * environment/Environment.ts) outside every run. Each world provides what it has, in cookies/:
 * - A page's, CookiesWebBrowserAdapter.ts: document.cookie.
 * - A test's own, CookiesTestAdapter.ts: a dictionary, as a browser's jar takes the lines written to it, handed in with
 *   runWithCookies, so a test or a simulation sets a page's cookies.
 *
 * A server has no jar. A cookie there is input to one request, as its URL and headers are: read from the request's
 * `Cookie` header with CookieHeaders.parse and answered with CookieHeaders.set (CookieHeaders.ts). So Node, a
 * Cloudflare Worker and the test environment carry none, and Cookies asked there refuses, saying so.
 *
 * An adapter is the jar as a browser shows it to a script, its cookies as one `Cookie` header's text and a cookie taken
 * as one `Set-Cookie` line, and the grammar of both is CookieHeaders', the same one the server reads and writes in. It
 * lives here, in the capability's object, rather than in each adapter, so the WebBrowser environment carries only
 * document.cookie, and the grammar enters a bundle only when the bundle asks for Cookies.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import type { CookieInterface } from '@nexus/source/protocols/http/CookieHeaders';
import { CookieHeaders } from '@nexus/source/protocols/http/CookieHeaders';

// The jar as a world provides it.
export interface CookiesAdapterInterface {
    // Every cookie the jar holds for this page, as one `Cookie` header's text: `name=value; other=value`.
    readonly text: () => string;
    /*
     * Takes one cookie as one `Set-Cookie` line, as a browser takes a line written to document.cookie: stores it, or
     * drops the cookie when the line has it expire.
     */
    readonly store: (setCookieLine: string) => void;
}

/*
 * How a cookie the page writes is kept: the fields of a `Set-Cookie` line but its name and value, and but `HttpOnly`,
 * since a script can't write a cookie scripts can't read, and a browser drops the line that asks it to.
 */
export type CookiesWriteOptionsType = Omit<CookieInterface, 'name' | 'value' | 'httpOnly'>;

// Where the cookie to remove was written, which must match for the browser to drop it.
export type CookiesRemoveOptionsType = Pick<CookieInterface, 'domain' | 'path'>;

// The jar as callers reach it.
export interface CookiesInterface {
    // One cookie's value, or undefined when the jar holds no cookie by that name.
    readonly read: (name: string) => string | undefined;
    // Stores one cookie, for the whole site and kept from cross-site requests unless options say otherwise.
    readonly write: (name: string, value: string, options?: CookiesWriteOptionsType) => void;
    // Drops one cookie, written at the domain and path options name, the whole site unless they say otherwise.
    readonly remove: (name: string, options?: CookiesRemoveOptionsType) => void;
}

const cookiesCapability = defineCapability<CookiesAdapterInterface>('Cookies', function(environment) {
    return environment.cookies;
});

// The jar this work was handed, the innermost when runs nest, or the entered environment's outside every run.
export function currentCookies(): CookiesAdapterInterface {
    return cookiesCapability.currentAdapter();
}

// Runs work, and everything it awaits or schedules, with cookies as its jar, answering what work answers.
export function runWithCookies<Result>(cookies: CookiesAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ cookies }, work);
}

/**
 * The Cookies capability: the browser's cookie jar, read and written in CookieHeaders' grammar. A cookie the page
 * writes is for the whole site (`Path=/`), where a browser would keep it for the page's own directory and leave it
 * unread on the site's other pages, and is `SameSite=Lax`, which a browser assumes when told nothing but not every
 * browser does, so a field given wins over either. `Secure` is the caller's to give, since a page served over plain
 * http, as in development, can't store a cookie that asks for it.
 *
 * @example
 * Cookies.write('localeCode', 'fr', { maximumAge: 60 * 60 * 24 * 365 });
 * const localeCode = Cookies.read('localeCode');
 */
export const Cookies: CookiesInterface = {
    read: function(name) {
        const cookies = CookieHeaders.parse(currentCookies().text());
        // Only a cookie's own name, so a name every object inherits, as `toString`, reads as no cookie.
        return Object.hasOwn(cookies, name) ? cookies[name] : undefined;
    },
    write: function(name, value, options = {}) {
        currentCookies().store(
            CookieHeaders.encode({
                ...options,
                name,
                value,
                path: options.path ?? '/',
                sameSite: options.sameSite ?? 'Lax',
            }),
        );
    },
    remove: function(name, options = {}) {
        currentCookies().store(
            CookieHeaders.encode({
                name,
                value: '',
                maximumAge: 0,
                domain: options.domain,
                path: options.path ?? '/',
            }),
        );
    },
};
