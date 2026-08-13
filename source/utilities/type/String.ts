/**
 * Converts a kebab-case identifier to PascalCase, mechanically.
 *
 * Deliberately not `titleCase` or `camelCase` below, which are display helpers carrying an acronym list
 * and small-word rules that are right for a heading and wrong for a filename.
 *
 * The distinction that matters here is reversibility. A filename derived from an identifier should map
 * back to it unambiguously, and an acronym list breaks that: it renders `api` as `API` while leaving
 * `do` (in `image-worker-do`) as `Do`, so a reader cannot tell which rule applied. Mechanical casing
 * has one rule, so a generated filename is predictable without consulting a word list.
 *
 * Consecutive, leading, and trailing dashes collapse rather than producing empty segments, so a
 * malformed identifier still yields a usable name.
 *
 * @example
 * kebabCaseToPascalCase('apple-app-store-webhook') // Returns "AppleAppStoreWebhook"
 * kebabCaseToPascalCase('--email--worker--') // Returns "EmailWorker"
 */
export function kebabCaseToPascalCase(string: string): string {
    return string
        .split('-')
        .filter((segment) => segment.length > 0)
        .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1).toLowerCase())
        .join('');
}

/**
 * Converts a string to title case for display, handling small words and acronyms.
 *
 * Unlike `kebabCaseToPascalCase`, this is a display helper and is intentionally lossy: small words
 * ("of", "the", "and") stay lowercase, known acronyms ("id", "api", "url", "ip") go fully uppercase,
 * and dashes become spaced separators. Reach for it on headings and labels, never on anything that
 * needs to map back to its input.
 *
 * CONSTANT_CASE and camelCase/PascalCase inputs are split on their own boundaries before casing, so all
 * three spellings of the same words converge on one label.
 *
 * @example
 * titleCase('ReadyForReview') // Returns "Ready For Review"
 * titleCase('ORDER_STATUS') // Returns "Order Status"
 * titleCase('king of the kingdom') // Returns "King of the Kingdom"
 * titleCase('api url') // Returns "API URL"
 */
export function titleCase(string: string): string {
    // Words to ignore while performing title casing
    const wordsToLowercase = ['of', 'the', 'and', 'or', 'a', 'an', 'for'];
    const wordsToUppercase = ['id', 'api', 'url', 'ip'];

    // Helper function to perform the title casing, ignoring specific words.
    const toTitleCase = function (string: string): string {
        return string.replace(/\w\S*/g, function (word) {
            const lowerWord = word.toLowerCase();
            if(wordsToLowercase.includes(lowerWord)) {
                return lowerWord;
            }
            if(wordsToUppercase.includes(lowerWord)) {
                return lowerWord.toUpperCase();
            }
            return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
        });
    };

    // Convert the input string to lowercase for uniformity
    string = string.toLowerCase();

    // Keep dashes as visible separators so "apple-app-store" reads as "Apple - App - Store"
    string = string.replaceAll('-', ' - ');

    // Check if the input is in CONSTANT_CASE
    if(isConstantCase(string)) {
        // Replace underscores with spaces
        string = string.replace(/_/g, ' ');
        return toTitleCase(string);
    }

    // Check if the input is in camelCase, or PascalCase: the test only needs one
    // lowercase→uppercase boundary, which both have
    if(isCamelCase(string)) {
        // Insert a space before all caps; trim so a PascalCase input's leading
        // capital doesn't leave a leading space ("ReadyForReview" → "Ready For Review")
        string = string.replace(/([A-Z])/g, ' $1').trim();
        return toTitleCase(string);
    }

    // Fallback to handle other cases
    return toTitleCase(string);
}

/**
 * Converts a string to camelCase by title casing it and closing the spaces.
 *
 * Inherits `titleCase`'s acronym handling, so `api` becomes `API` mid-word ("userAPIKey"). That is
 * right for a display-adjacent identifier and wrong for anything reversible.
 *
 * @example
 * camelCase('Ready For Review') // Returns "readyForReview"
 * camelCase('ORDER_STATUS') // Returns "orderStatus"
 */
export function camelCase(string: string): string {
    // Convert the input string to title case
    string = titleCase(string);

    // Replace spaces with empty string
    string = string.replace(/ /g, '');

    // Lowercase the first character
    string = string.charAt(0).toLowerCase() + string.slice(1);

    return string;
}

/**
 * Determines whether a string contains a camelCase boundary.
 *
 * The test is a single lowercase-to-uppercase transition, which PascalCase satisfies too. That is
 * deliberate: callers use this to decide whether to split on capitals, and both spellings want the same
 * split.
 *
 * @example
 * isCamelCase('ReadyForReview') // Returns true (PascalCase shares the boundary)
 * isCamelCase('ready for review') // Returns false
 */
export function isCamelCase(string: string): boolean {
    return /[a-z][A-Z]/.test(string);
}

/**
 * Determines whether a string is in CONSTANT_CASE: uppercase letters and underscores only.
 *
 * Digits and spaces both fail the test, so "ORDER_2" and "ORDER STATUS" are not CONSTANT_CASE.
 *
 * @example
 * isConstantCase('ORDER_STATUS') // Returns true
 * isConstantCase('OrderStatus') // Returns false
 */
export function isConstantCase(string: string): boolean {
    return /^[A-Z_]+$/.test(string);
}

/**
 * Creates a random lowercase hexadecimal string, 16 characters unless a length is given.
 *
 * Not a UUID and not related to `isUuid` below, which is why the name says hex rather than
 * identifier: this is a short local handle for a DOM key or a filter row, and every caller asks for
 * far fewer than 36 characters. Reach for `crypto.randomUUID` when you want a real UUID, which is
 * what the rest of the codebase calls directly.
 *
 * Built from `Math.random`, so it is collision-unlikely rather than unguessable. Never use it for
 * anything security-bearing.
 *
 * @example
 * randomHexIdentifier() // Returns "9f2c1a7b4e8d0356"
 * randomHexIdentifier(8) // Returns "3b7e91d0"
 */
export function randomHexIdentifier(length = 16) {
    let identifier = '';

    const fourHexCharacters = function () {
        return (((1 + Math.random()) * 0x10000) | 0).toString(16).substring(1);
    };

    for(let characterIndex = 0; characterIndex < length; characterIndex = characterIndex + 4) {
        identifier += fourHexCharacters();
    }

    return identifier.substring(0, length);
}

/**
 * Determines whether a string is a canonical lowercase UUID, the shape `crypto.randomUUID` returns.
 *
 * @example
 * isUuid('0b76aa3c-5271-441e-a5a1-5cd99b8a4f1d') // Returns true
 * isUuid('0B76AA3C-5271-441E-A5A1-5CD99B8A4F1D') // Returns false (uppercase)
 */
export function isUuid(string: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(string);
}

/**
 * Abbreviates a UUID to its first and last four characters for display.
 *
 * The offsets assume a 36-character UUID. A shorter string yields an empty tail rather than throwing.
 *
 * @example
 * truncateUuid('0b76aa3c-5271-441e-a5a1-5cd99b8a4f1d') // Returns "0b76...4f1d"
 */
export function truncateUuid(string: string): string {
    return string.substring(0, 4) + '...' + string.substring(32);
}

/**
 * Uppercases the first character of a string, leaving the rest untouched.
 *
 * Distinct from the casing helpers above in that it never lowercases anything, so an already-cased
 * string survives intact.
 */
export function uppercaseFirstCharacter(string: string): string {
    return string.charAt(0).toUpperCase() + string.slice(1);
}

/**
 * Converts a string to a lowercase, hyphen-separated URL slug.
 *
 * Apostrophes and quotes (straight and curly) are deleted rather than replaced, so "Kirk's" becomes
 * "kirks" instead of "kirk-s". Every other non-alphanumeric character becomes a separator. The
 * character class is Unicode-aware, so non-Latin scripts survive instead of being stripped to an empty
 * slug. Absent values yield an empty slug, and the result is capped at 160 characters unless a
 * different maximum is given.
 *
 * @example
 * slug("Kirk's Kingdom!") // Returns "kirks-kingdom"
 * slug('こんにちは 世界') // Returns "こんにちは-世界"
 */
export function slug(string: string | null | undefined, maximumLength: number = 160): string {
    if(!string) {
        return '';
    }

    // Guard against non-number maximumLength (e.g., when called as a transform function with extra args)
    if(typeof maximumLength !== 'number' || Number.isNaN(maximumLength)) {
        maximumLength = 160;
    }

    // Remove all apostrophes
    let slug = string.replace(/'/g, '');
    slug = slug.replace(/’/g, '');

    // Remove all quotes
    slug = slug.replace(/"/g, '');
    slug = slug.replace(/“/g, '');
    slug = slug.replace(/”/g, '');

    // Replace all non-word characters with a space (Unicode-aware to support non-Latin scripts)
    slug = slug.replace(/[^\p{L}\p{N}_]/gu, ' ');

    // Replace multiple spaces with a single space
    slug = slug.replace(/\s+/g, ' ');

    // Trim leading and trailing spaces
    slug = slug.trim();

    // Lowercase the slug
    slug = slug.toLowerCase();

    // Replace spaces with hyphens
    slug = slug.replace(/\s/g, '-');

    // Truncate the slug
    slug = slug.substring(0, maximumLength);

    return slug;
}

/**
 * Converts a URL slug back to a display label.
 *
 * Lossy in the same direction `slug` is: separators that were once other punctuation come back as
 * spaces, and `titleCase`'s acronym list applies. Use it for a readable heading, not to recover the
 * original string.
 *
 * @example
 * slugToTitleCase('ready-for-review') // Returns "Ready For Review"
 */
export function slugToTitleCase(slug: string): string {
    return titleCase(slug.replaceAll('-', ' '));
}

/**
 * Truncates a string to at most `maximumLength` UTF-16 code units without ever splitting a surrogate
 * pair.
 *
 * A naive `string.slice(0, n)` cuts by code unit, so when `n` lands between the high and low halves of
 * an astral character (every emoji, and many CJK and math symbols) it leaves a lone high surrogate at
 * the end. A lone surrogate is not valid UTF-8 once serialized, so a JSON body carrying it is rejected
 * by the Anthropic API with `400 ... no low surrogate in string`, killing the whole request.
 *
 * Iterating a string yields whole code points, so a pair is never torn in the first place. The
 * code-unit budget is preserved (callers think in `.length`) by walking until the next code point would
 * exceed it, which means the result can be one unit shorter than the maximum.
 *
 * @example
 * truncateByCodePoint('ab💜', 3) // Returns "ab" (the emoji costs 2 units and will not fit)
 */
export function truncateByCodePoint(string: string, maximumLength: number): string {
    if(string.length <= maximumLength) return string;
    let unitCount = 0;
    let result = '';
    for(const codePoint of string) {
        if(unitCount + codePoint.length > maximumLength) break;
        result += codePoint;
        unitCount += codePoint.length;
    }
    return result;
}

/**
 * Fits text into a fixed width for display: collapses runs of whitespace to single spaces, then
 * truncates and appends an ellipsis when the text is too long.
 *
 * The sibling of `truncateByCodePoint` above, and the two divide cleanly. That one is mechanical
 * safety, cutting without ever splitting a surrogate pair, and it says nothing about how the result
 * looks. This one is for display: a terminal column, a table cell, a preview line. It leans on the
 * safe cut rather than reimplementing it.
 *
 * The ellipsis is counted against the budget, so the result never exceeds `maximumLength`. A
 * maximum below two therefore returns the ellipsis alone, since there is no room for text beside it.
 *
 * @example
 * truncateToWidth('a very long sentence', 10) // Returns "a very lo…"
 * truncateToWidth('spaced   out\n  text', 40) // Returns "spaced out text"
 */
export function truncateToWidth(text: string | null | undefined, maximumLength: number): string {
    /*
     * Absent input renders as empty rather than throwing. This sits in display paths where the text
     * is a field off an API response that may simply not be there, and a missing caption should leave
     * a gap in the row, not take down the command printing it.
     */
    if(text === null || text === undefined) {
        return '';
    }

    const collapsed = text.replace(/\s+/g, ' ').trim();
    if(collapsed.length <= maximumLength) return collapsed;
    return truncateByCodePoint(collapsed, maximumLength - 1).trimEnd() + '…';
}

/**
 * Removes lone surrogate code units from a string: a high surrogate not followed by a low one, or a
 * low surrogate not preceded by a high one.
 *
 * Where `truncateByCodePoint` prevents the damage, this cures it. A string already poisoned by a naive
 * mid-pair `slice`, or by any source that emitted an unpaired surrogate, carries a half character the
 * JSON serializer cannot encode. Stripping it makes the string safe to put in a request body again.
 * Reach for this on data read back from storage that may have been truncated before the truncation was
 * fixed. Valid high and low pairs are preserved untouched; only orphans are removed.
 *
 * @example
 * stripLoneSurrogates('ab💜') // Returns "ab💜" (a valid pair is untouched)
 * stripLoneSurrogates('ab\uD83D') // Returns "ab" (an orphaned high surrogate is dropped)
 */
export function stripLoneSurrogates(string: string): string {
    // A high surrogate (D800-DBFF) not followed by a low surrogate (DC00-DFFF), or a
    // low surrogate not preceded by a high one. Both forms of orphan, removed.
    return string.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
}

/**
 * Coerces any value to a string without throwing.
 *
 * Reach for this anywhere `String(value)` would do but the object case matters: `String({})` yields the
 * useless "[object Object]", while this yields the serialized value. Absent values become empty rather
 * than the literal "null" or "undefined", leaving callers to decide whether to render absence as a
 * dash. Non-finite numbers flatten to empty for the same reason, so they never sort or filter as the
 * string "NaN".
 *
 * @example
 * asString({ id: 1 }) // Returns "{\"id\":1}"
 * asString(NaN) // Returns ""
 */
export function asString(value: unknown): string {
    if(value === null || value === undefined) return '';
    if(typeof value === 'number' && !isFinite(value)) return '';
    if(typeof value === 'object') return JSON.stringify(value);
    return String(value);
}
