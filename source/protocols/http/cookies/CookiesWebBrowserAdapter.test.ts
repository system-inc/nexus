// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Cookies, runWithCookies } from '@nexus/source/protocols/http/Cookies';
import type { CookiesWebBrowserDocumentInterface } from '@nexus/source/protocols/http/cookies/CookiesWebBrowserAdapter';
import {
    CookiesWebBrowserAdapter,
    cookiesWebBrowserAdapterOver,
} from '@nexus/source/protocols/http/cookies/CookiesWebBrowserAdapter';
import { Test } from '@nexus/source/testing/Test';

// A document whose cookie reads as text and records each line written to it, as a page's document.cookie is read and
// written.
function fakeDocument(text: string): CookiesWebBrowserDocumentInterface & { readonly written: string[] } {
    const written: string[] = [];
    return {
        written,
        get cookie() {
            return text;
        },
        set cookie(setCookieLine: string) {
            written.push(setCookieLine);
        },
    };
}

Test.group('CookiesWebBrowserAdapter', function() {
    Test.case("reads the document's cookie as the jar's text", function() {
        const page = fakeDocument('theme=dark; localeCode=fr');
        const jar = cookiesWebBrowserAdapterOver(function() {
            return page;
        });
        Assert.equal(jar.text(), 'theme=dark; localeCode=fr');
    });

    Test.case("writes each Set-Cookie line to the document's cookie, one at a time", function() {
        const page = fakeDocument('');
        const jar = cookiesWebBrowserAdapterOver(function() {
            return page;
        });
        jar.store('theme=dark; Path=/; SameSite=Lax');
        jar.store('theme=; Max-Age=0; Path=/');
        Assert.equal(page.written, ['theme=dark; Path=/; SameSite=Lax', 'theme=; Max-Age=0; Path=/']);
    });

    Test.case("is read and written through Cookies in CookieHeaders' grammar", function() {
        const page = fakeDocument('timeZone=America%2FDenver; session=x');
        const jar = cookiesWebBrowserAdapterOver(function() {
            return page;
        });
        runWithCookies(jar, function() {
            Assert.equal(Cookies.read('timeZone'), 'America/Denver');
            Cookies.write('timeZone', 'Asia/Kolkata', { maximumAge: 31536000 });
        });
        Assert.equal(page.written, ['timeZone=Asia/Kolkata; Max-Age=31536000; Path=/; SameSite=Lax']);
    });

    Test.case('refuses where there is no document, as in a worker, saying the page holds the jar', function() {
        const refusal = {
            message:
                "Cookies isn't in a web browser's worker, which has no document.cookie; the page that started the " +
                'worker holds the cookie jar',
        };
        Assert.throws(function() {
            CookiesWebBrowserAdapter.text();
        }, refusal);
        Assert.throws(function() {
            CookiesWebBrowserAdapter.store('theme=dark');
        }, refusal);
    });
});
