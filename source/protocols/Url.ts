/*
 * Reading a URL, and a component of one, as an answer rather than a throw. `new URL(text)` throws a TypeError for text
 * that isn't a URL and `decodeURIComponent` throws a URIError for a malformed escape, both ordinary failures of input,
 * so a caller asking either wrapped it in a catch that took every other error too. These answer a result in Adamic's
 * host shape, `{ outcome: 'Success', ... }` or `{ outcome: 'Failure', failure, message }`, which Assert.succeeded reads.
 *
 * A failure's message never repeats the text it was given: a URL often carries a token or a key, and a message travels
 * further than the text did. The caller holds the text and can name it where that is safe.
 */

// Why a URL, or a component of one, couldn't be read.
export type UrlFailureKindType = 'Invalid' | 'Malformed';

// What parseUrl answers: the URL, or why the text isn't one.
export type UrlParseResultType =
    | { readonly outcome: 'Success'; readonly url: URL }
    | { readonly outcome: 'Failure'; readonly failure: 'Invalid'; readonly message: string };

// What decodeUrlComponent answers: the decoded text, or why it couldn't be decoded.
export type UrlComponentDecodeResultType =
    | { readonly outcome: 'Success'; readonly text: string }
    | { readonly outcome: 'Failure'; readonly failure: 'Malformed'; readonly message: string };

/**
 * The URL the text names, resolved against `base` when one is given, as `new URL(text, base)` reads it, or Invalid when
 * the text, or the base, isn't a URL.
 *
 * @example
 * const parsed = parseUrl(argument);
 * if(parsed.outcome === 'Failure') return Process.exitWithError(`--url ${parsed.message}`);
 * parsed.url.hostname;
 */
export function parseUrl(text: string, base?: string | URL): UrlParseResultType {
    /*
     * The constructor rather than URL.parse, which answers null without a throw but is missing from browsers this runs
     * in (Safari before 18). The constructor throws a TypeError for text or a base that isn't a URL and nothing else, so
     * only that is taken.
     */
    try {
        return { outcome: 'Success', url: base === undefined ? new URL(text) : new URL(text, base) };
    }
    catch(error) {
        if(!(error instanceof TypeError)) {
            throw error;
        }
        return {
            outcome: 'Failure',
            failure: 'Invalid',
            message: base === undefined ? 'is not a valid URL' : 'is not a valid URL against its base',
        };
    }
}

/**
 * The text a URL component encodes, as `decodeURIComponent` decodes it, or Malformed when a percent sign isn't followed
 * by two hexadecimal digits or the escaped bytes aren't UTF-8.
 *
 * @example
 * const decoded = decodeUrlComponent(segment);
 * const name = decoded.outcome === 'Success' ? decoded.text : segment;
 */
export function decodeUrlComponent(text: string): UrlComponentDecodeResultType {
    try {
        return { outcome: 'Success', text: decodeURIComponent(text) };
    }
    catch(error) {
        // decodeURIComponent throws a URIError for a malformed escape and nothing else; anything else is a defect.
        if(!(error instanceof URIError)) {
            throw error;
        }
        return {
            outcome: 'Failure',
            failure: 'Malformed',
            message: 'has a percent escape that is malformed or not UTF-8',
        };
    }
}
