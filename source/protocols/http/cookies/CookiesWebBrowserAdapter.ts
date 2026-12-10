/*
 * A page's cookie jar, as the WebBrowser environment hands it to the Cookies capability: document.cookie, which reads
 * as every cookie the browser holds for the page, in a `Cookie` header's grammar, and takes one `Set-Cookie` line each
 * time it is written. It is the only place in nexus that touches document.cookie; code asks Cookies in
 * protocols/http/Cookies.ts instead, which reads and writes it in CookieHeaders' grammar.
 *
 * A worker, a SharedWorker among them, runs in the WebBrowser environment with no document, so the jar there refuses,
 * saying the page holds it.
 */

// Dependencies - Nexus
import type { CookiesAdapterInterface } from '@nexus/source/protocols/http/Cookies';

// The part of a page's document the jar is: its cookie, read as text and written a line at a time.
export interface CookiesWebBrowserDocumentInterface {
    cookie: string;
}

/**
 * A jar over the document pageDocument answers, asked each time the jar is read or written. The page's own is
 * CookiesWebBrowserAdapter; this makes one over another document, as a test's.
 *
 * @example
 * const cookies = cookiesWebBrowserAdapterOver(function() {
 *     return fakeDocument;
 * });
 */
export function cookiesWebBrowserAdapterOver(
    pageDocument: () => CookiesWebBrowserDocumentInterface,
): CookiesAdapterInterface {
    return {
        text: function() {
            return pageDocument().cookie;
        },
        store: function(setCookieLine) {
            pageDocument().cookie = setCookieLine;
        },
    };
}

// The page this runs in, with what the jar reads from it typed here, since nexus compiles without the DOM library.
const webBrowser = globalThis as typeof globalThis & { readonly document?: CookiesWebBrowserDocumentInterface };

// The page's own document, or a refusal in a worker, which has none.
function webBrowserDocument(): CookiesWebBrowserDocumentInterface {
    if(webBrowser.document === undefined) {
        throw new Error(
            "Cookies isn't in a web browser's worker, which has no document.cookie; the page that started the worker " +
                'holds the cookie jar',
        );
    }
    return webBrowser.document;
}

// The page's cookie jar, document.cookie.
export const CookiesWebBrowserAdapter: CookiesAdapterInterface = cookiesWebBrowserAdapterOver(webBrowserDocument);
