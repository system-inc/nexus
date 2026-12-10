/*
 * A cookie jar of a test's own: a dictionary held in memory, handed in with runWithCookies, so code that reads or
 * writes cookies is tested against the cookies the test chose, and a simulation sets a page's cookies. It takes each
 * `Set-Cookie` line as a browser's jar takes one, storing the cookie by name, or dropping it when the line has it
 * expire: a `Max-Age` of zero or less, or, with no `Max-Age`, an `Expires` at or before the clock's now (RFC 6265 5.2.1
 * and 5.2.2, where `Max-Age` wins). It keeps one cookie per name, whatever its domain or path, as a page on one path
 * sees them.
 */

// Dependencies - Nexus
import type { DictionaryType } from '@nexus/source/collections/Dictionary';
import { CookieHeaders } from '@nexus/source/protocols/http/CookieHeaders';
import type { CookiesAdapterInterface } from '@nexus/source/protocols/http/Cookies';
import { Clock } from '@nexus/source/time/Clock';

// Whether a `Set-Cookie` line's attributes, everything after its `name=value`, have the cookie expire at once.
function expiresAtOnce(attributes: readonly string[]): boolean {
    let maximumAge: number | undefined;
    let expires: number | undefined;
    for(const attribute of attributes) {
        const separatorIndex = attribute.indexOf('=');
        const attributeName = (separatorIndex === -1 ? attribute : attribute.slice(0, separatorIndex)).trim();
        const attributeValue = separatorIndex === -1 ? '' : attribute.slice(separatorIndex + 1).trim();
        if(attributeName.toLowerCase() === 'max-age') {
            maximumAge = Number(attributeValue);
        }
        else if(attributeName.toLowerCase() === 'expires') {
            expires = Date.parse(attributeValue);
        }
    }
    if(maximumAge !== undefined) {
        return maximumAge <= 0;
    }
    return expires !== undefined && expires <= Clock.nowInMilliseconds();
}

/**
 * A jar of a test's own, starting with cookies, name to value, which are copied, so writing one leaves cookies as it
 * was.
 *
 * @example
 * const localeCode = runWithCookies(cookiesTestAdapter({ localeCode: 'fr' }), function() {
 *     return Cookies.read('localeCode');
 * });
 */
export function cookiesTestAdapter(cookies: DictionaryType<string> = {}): CookiesAdapterInterface {
    // Each cookie's `name=value` pair as the jar sends it, by name.
    const pairs = new Map<string, string>();
    for(const [name, value] of Object.entries(cookies)) {
        pairs.set(name, CookieHeaders.encode({ name, value }));
    }
    return {
        text: function() {
            return [...pairs.values()].join('; ');
        },
        store: function(setCookieLine) {
            const [pair = '', ...attributes] = setCookieLine.split(';');
            const separatorIndex = pair.indexOf('=');
            const name = separatorIndex === -1 ? '' : pair.slice(0, separatorIndex).trim();
            // A line with no `=` or no name names no cookie, and a browser ignores it.
            if(name === '') {
                return;
            }
            if(expiresAtOnce(attributes)) {
                pairs.delete(name);
            }
            else {
                pairs.set(name, pair.trim());
            }
        },
    };
}
