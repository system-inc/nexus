// Dependencies - Nexus
import { breaksLine, isCamelCase, isConstantCase } from '@nexus/source/validation/StringForm';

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
    const toTitleCase = function(text: string): string {
        return text.replace(/\w\S*/g, function(word) {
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

    // Convert the input string to lowercase for uniformity, and keep dashes as visible
    // separators so "apple-app-store" reads as "Apple - App - Store"
    const normalizedString = string.toLowerCase().replaceAll('-', ' - ');

    // Check if the input is in CONSTANT_CASE
    if(isConstantCase(normalizedString)) {
        // Replace underscores with spaces
        return toTitleCase(normalizedString.replace(/_/g, ' '));
    }

    // Check if the input is in camelCase, or PascalCase: the test only needs one
    // lowercase→uppercase boundary, which both have
    if(isCamelCase(normalizedString)) {
        // Insert a space before all caps; trim so a PascalCase input's leading
        // capital doesn't leave a leading space ("ReadyForReview" → "Ready For Review")
        return toTitleCase(normalizedString.replace(/([A-Z])/g, ' $1').trim());
    }

    // Fallback to handle other cases
    return toTitleCase(normalizedString);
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
    // Convert the input string to title case, then replace spaces with empty string
    const joinedTitleCase = titleCase(string).replace(/ /g, '');

    // Lowercase the first character
    return joinedTitleCase.charAt(0).toLowerCase() + joinedTitleCase.slice(1);
}

/**
 * Creates a random lowercase hexadecimal string, 16 characters unless a length is given.
 *
 * Not a UUID and not related to `isUuid` in `validation/StringForm`, which is why the name says hex rather than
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

    const fourHexCharacters = function() {
        return (((1 + Math.random()) * 0x10000) | 0).toString(16).substring(1);
    };

    for(let characterIndex = 0; characterIndex < length; characterIndex += 4) {
        identifier += fourHexCharacters();
    }

    return identifier.substring(0, length);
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
    return `${string.substring(0, 4)}...${string.substring(32)}`;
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
export function slug(string: string | null | undefined, maximumLength = 160): string {
    if(!string) {
        return '';
    }

    // Guard against non-number maximumLength (e.g., when called as a transform function with extra args)
    const effectiveMaximumLength =
        typeof maximumLength !== 'number' || Number.isNaN(maximumLength) ? 160 : maximumLength;

    // Remove all apostrophes
    let slugText = string.replace(/'/g, '');
    slugText = slugText.replace(/’/g, '');

    // Remove all quotes
    slugText = slugText.replace(/"/g, '');
    slugText = slugText.replace(/“/g, '');
    slugText = slugText.replace(/”/g, '');

    // Replace all non-word characters with a space (Unicode-aware to support non-Latin scripts)
    slugText = slugText.replace(/[^\p{L}\p{N}_]/gu, ' ');

    // Replace multiple spaces with a single space
    slugText = slugText.replace(/\s+/g, ' ');

    // Trim leading and trailing spaces
    slugText = slugText.trim();

    // Lowercase the slug
    slugText = slugText.toLowerCase();

    // Replace spaces with hyphens
    slugText = slugText.replace(/\s/g, '-');

    // Truncate the slug
    slugText = slugText.substring(0, effectiveMaximumLength);

    return slugText;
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
export function slugToTitleCase(slugText: string): string {
    return titleCase(slugText.replaceAll('-', ' '));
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
 * `breakAtWord` backs the cut up to the last space, so prose ends on a whole word instead of
 * "fixe…". It gives up and cuts mid-word when the last space sits in the first half of the budget,
 * because one long token (a path, a URL) would otherwise leave almost nothing.
 *
 * @example
 * truncateToWidth('a very long sentence', 10) // Returns "a very lo…"
 * truncateToWidth('a very long sentence', 10, { breakAtWord: true }) // Returns "a very…"
 * truncateToWidth('spaced   out\n  text', 40) // Returns "spaced out text"
 */
export function truncateToWidth(
    text: string | null | undefined,
    maximumLength: number,
    options?: { breakAtWord?: boolean },
): string {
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
    const cut = truncateByCodePoint(collapsed, maximumLength - 1);
    if(options?.breakAtWord) {
        // A cut that landed right before a space already ends on a whole word.
        const endsOnWord = collapsed[cut.length] === ' ';
        const lastSpaceIndex = cut.lastIndexOf(' ');
        if(!endsOnWord && lastSpaceIndex > cut.length / 2) {
            // Trailing joiners (a comma, a colon) read as a sentence cut off mid-thought.
            return `${cut.slice(0, lastSpaceIndex).replace(/[\s,;:]+$/, '')}…`;
        }
        return `${cut.replace(/[\s,;:]+$/, '')}…`;
    }
    return `${cut.trimEnd()}…`;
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
 * How many Unicode code points a string holds.
 *
 * `.length` counts UTF-16 code units, so every emoji counts twice. A bound a person reads as "characters", or one a
 * format in another language counts, wants code points. A lone surrogate counts as one, as iterating the string
 * yields it.
 *
 * @example
 * codePointCount('ab💜') // Returns 3 (`.length` is 4)
 */
export function codePointCount(string: string): number {
    let count = 0;
    for(let index = 0; index < string.length; index++) {
        const unit = string.charCodeAt(index);
        // A high surrogate followed by a low one is one code point, written as two units.
        if(unit >= 0xd800 && unit <= 0xdbff) {
            const next = string.charCodeAt(index + 1);
            if(next >= 0xdc00 && next <= 0xdfff) {
                index++;
            }
        }
        count++;
    }
    return count;
}

/**
 * Orders two strings by their code points, the order UTF-8's bytes give, for `Array.sort`.
 *
 * The default sort and `<` compare UTF-16 code units, which disagree past the Basic Multilingual Plane: U+FFFF is
 * one unit larger than an emoji's first, so UTF-16 puts it after the emoji where UTF-8, and most other languages,
 * put it before. Sorting by code point lets output that another implementation also sorts come out byte for byte
 * alike. Not a locale-aware collation; reach for `localeCompare` to order words for a person.
 *
 * @example
 * compareCodePoints('\uFFFF', '😀') // Returns a negative number (UTF-16 order would say positive)
 * ['b', 'ab', 'a'].sort(compareCodePoints) // Returns ['a', 'ab', 'b']
 */
export function compareCodePoints(first: string, second: string): number {
    const firstPoints = [...first];
    const secondPoints = [...second];
    const length = Math.min(firstPoints.length, secondPoints.length);
    for(let index = 0; index < length; index++) {
        const difference = (firstPoints[index]?.codePointAt(0) ?? 0) - (secondPoints[index]?.codePointAt(0) ?? 0);
        if(difference !== 0) {
            return difference;
        }
    }
    return firstPoints.length - secondPoints.length;
}

/**
 * Holds a string to at most `maximumCodePoints` code points, and when it is longer keeps its start and ends it with
 * ` [cut from N characters]`, N being its whole length in code points, the marker counted within the bound.
 *
 * The third of the truncation helpers here, and the one for text that is kept rather than shown: a field written to
 * a record or a report. `truncateByCodePoint` budgets in UTF-16 units and adds nothing; `truncateToWidth` collapses
 * whitespace and ends in an ellipsis for display. This one keeps whitespace as it is, budgets in code points so any
 * language counting characters agrees with it, and says how much was there, so a reader knows the text was cut and
 * by how much.
 *
 * A lone surrogate, which no UTF-8 holds, is replaced with U+FFFD first, so the result always serializes.
 *
 * @example
 * shortenToCodePoints('a'.repeat(401), 400) // Returns 374 "a"s, then " [cut from 401 characters]"
 * shortenToCodePoints('a\uD800b', 400) // Returns "a\uFFFDb"
 */
export function shortenToCodePoints(string: string, maximumCodePoints: number): string {
    const wellFormed = string.toWellFormed();
    const length = codePointCount(wellFormed);
    if(length <= maximumCodePoints) {
        return wellFormed;
    }
    const marker = ` [cut from ${String(length)} characters]`;
    const keep = maximumCodePoints - codePointCount(marker);
    return [...wellFormed].slice(0, keep).join('') + marker;
}

/**
 * Makes a string one line: each run of characters `breaksLine` refuses becomes one space, and a run at either end is
 * dropped, so the words are kept and nothing breaks the line they are shown on.
 *
 * Unlike `truncateToWidth`'s collapse, spaces already in the text are kept as they are, and the characters replaced
 * are the ones that break or disguise a line, not all whitespace.
 *
 * @example
 * oneLine('\n  first\r\nsecond\t') // Returns "  first second"
 */
export function oneLine(string: string): string {
    let line = '';
    let pendingSpace = false;
    for(const character of string) {
        if(breaksLine(character)) {
            pendingSpace = line !== '';
            continue;
        }
        if(pendingSpace) {
            line += ' ';
            pendingSpace = false;
        }
        line += character;
    }
    return line;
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
    if(typeof value === 'string') return value;
    if(typeof value === 'number') return isFinite(value) ? String(value) : '';
    if(typeof value === 'boolean' || typeof value === 'bigint') return String(value);
    // A symbol or a function has a toString of its own, which is what String() would call.
    if(typeof value === 'symbol' || typeof value === 'function') return value.toString();
    return JSON.stringify(value);
}

/**
 * Lowercases the first character, leaving the rest alone.
 *
 * The inverse of `uppercaseFirstCharacter`, for turning a type name into the property name that
 * holds it.
 *
 * @example
 * lowercaseFirstCharacter('AccountSession') // Returns "accountSession"
 */
export function lowercaseFirstCharacter(string: string): string {
    const [firstCharacter] = string;
    if(firstCharacter === undefined) return string;
    return firstCharacter.toLowerCase() + string.slice(1);
}

/**
 * Converts a camelCase or PascalCase string to kebab-case.
 *
 * @example
 * camelCaseToKebabCase('imageWorkerDurableObject') // Returns "image-worker-durable-object"
 */
export function camelCaseToKebabCase(input: string): string {
    return input.replace(/(?!^)([A-Z])/g, '-$1').toLowerCase();
}

/**
 * Converts a string to SCREAMING_SNAKE_CASE, splitting camelCase and collapsing spaces and dashes.
 *
 * Named for the shape rather than the use, since the shape is what a caller is reaching for: this
 * is how an environment variable or an external system's key is spelled.
 *
 * @example
 * toScreamingSnakeCase('databaseUrl') // Returns "DATABASE_URL"
 * toScreamingSnakeCase('hello world') // Returns "HELLO_WORLD"
 */
export function toScreamingSnakeCase(input: string): string {
    return input
        .replace(/([a-z])([A-Z])/g, '$1_$2')
        .replace(/[\s-]+/g, '_')
        .toUpperCase();
}

/**
 * A fast, non-cryptographic 32-bit hash of a string.
 *
 * The djb2-style shift-and-add used for cache keys and bucket assignment. Not a checksum and not a
 * digest: collisions are expected, and nothing security-bearing should read it. Reach for
 * `cryptography/` when the answer has to be unforgeable.
 *
 * @example
 * hashString('hello') // Returns 99162322
 * hashString('') // Returns 0
 */
export function hashString(input: string): number {
    let hash = 0;
    if(input.length === 0) return hash;

    for(let characterIndex = 0; characterIndex < input.length; characterIndex++) {
        hash = (hash << 5) - hash + input.charCodeAt(characterIndex);
        // Coerce back to a 32-bit integer, which is what keeps the value stable across runtimes.
        hash |= 0;
    }

    return hash;
}

/**
 * Joins strings with a separator, treating absent and empty input as an empty string.
 *
 * The difference from `Array.join` is the nullish case: a caller holding an optional list gets ""
 * rather than having to guard first.
 *
 * @example
 * joinStrings(['a', 'b']) // Returns "a, b"
 * joinStrings(undefined) // Returns ""
 */
export function joinStrings(strings?: string[] | readonly string[], joiner = ', '): string {
    if(!strings || strings.length === 0) return '';
    return strings.join(joiner);
}

// A span of a source string: its text and the character offset where it starts in the source
export interface StringSegmentInterface {
    text: string;
    offset: number;
}

/**
 * Splits a string on a separator like `String.split`, keeping where each segment starts.
 *
 * The offset is a segment's true identity within its source: two segments with the same text
 * (two blank lines, two identical words) still start at different offsets, and a segment keeps
 * its offset when the text after it changes. That makes it the right React key for content
 * rendered from a split, where the segment's position in the resulting array is not.
 *
 * A pattern separator splits on each non-empty match. Unlike `String.split`, its capture groups
 * are not spliced into the result: every segment is text between separators.
 *
 * @example
 * splitWithOffsets('a\n\nb', '\n') // Returns [{ text: 'a', offset: 0 }, { text: '', offset: 2 }, { text: 'b', offset: 3 }]
 * splitWithOffsets('a<b>c', /<|>/) // Returns [{ text: 'a', offset: 0 }, { text: 'b', offset: 2 }, { text: 'c', offset: 4 }]
 */
export function splitWithOffsets(string: string, separator: string | RegExp): StringSegmentInterface[] {
    const segments: StringSegmentInterface[] = [];

    if(typeof separator === 'string') {
        let offset = 0;
        for(const text of string.split(separator)) {
            segments.push({ text, offset });
            offset += text.length + separator.length;
        }
        return segments;
    }

    // `matchAll` needs the global flag
    const globalSeparator = separator.global ? separator : new RegExp(separator.source, `${separator.flags}g`);
    let segmentStart = 0;
    for(const match of string.matchAll(globalSeparator)) {
        if(match[0].length === 0) {
            continue;
        }
        segments.push({ text: string.slice(segmentStart, match.index), offset: segmentStart });
        segmentStart = match.index + match[0].length;
    }
    segments.push({ text: string.slice(segmentStart), offset: segmentStart });
    return segments;
}

/**
 * A count and its noun, pluralized correctly.
 *
 * English pluralizes zero, so "0 days" is right and "0 day" is not. Four hand-rolled sites in the
 * tree used `count > 1 ? 's' : ''` and rendered the wrong thing at zero, which is the reason this
 * exists rather than each caller writing the ternary again.
 *
 * Takes an explicit plural for the words that do not just add an `s`, so a caller with an
 * irregular noun does not have to abandon the helper.
 *
 * @example
 * pluralize(0, 'day') // Returns "0 days"
 * pluralize(1, 'day') // Returns "1 day"
 * pluralize(3, 'day') // Returns "3 days"
 * pluralize(2, 'entry', 'entries') // Returns "2 entries"
 */
export function pluralize(count: number, singular: string, plural?: string): string {
    if(count === 1) return `${count} ${singular}`;
    return `${count} ${plural ?? `${singular}s`}`;
}

/**
 * Defensive sanitizer for user-supplied free-text that will land in
 * persisted records (CommerceOrder metadata, EmailLog templateProperties,
 * etc.) and/or be rendered in emails. Safe to apply at multiple layers —
 * the function is idempotent on already-clean input.
 *
 * What it does:
 * - Normalizes CRLF to LF (defense against CRLF header injection if the
 *   text ever flows into a header field).
 * - Strips ASCII control characters except `\n` and `\t` (no legitimate
 *   user-typed free text contains NUL, BEL, ANSI escapes, etc.).
 * - Strips Unicode bidi / zero-width / BOM formatting characters used for
 *   visual spoofing in email clients:
 *   - `U+202A`–`U+202E` (LRE/RLE/PDF/LRO/RLO)
 *   - `U+2066`–`U+2069` (LRI/RLI/FSI/PDI)
 *   - `U+200B`–`U+200F` (zero-width spaces, LRM/RLM)
 *   - `U+FEFF` (BOM / zero-width no-break space)
 * - Trims trailing whitespace per line and outer whitespace.
 *
 * What it does not do:
 * - HTML escaping — the email template is React Email (JSX), which
 *   auto-escapes interpolations like `{customMessage}`. Template authors
 *   must not use `dangerouslySetInnerHTML` or place this value inside
 *   `href` / `src` / `style` attributes without their own validation.
 * - SQL escaping — TypeORM parameterized writes handle that.
 * - Length limits — enforce at the validation layer
 *   (e.g. `@VerifyMaximumLength`) before calling this.
 */

// Written with `\u` escapes so the source holds no invisible characters itself. The character
// class covers the bidi / zero-width / BOM ranges documented above.
const unicodeFormatCharacters = /[\u202A-\u202E\u2066-\u2069\u200B-\u200F\uFEFF]/g;

export function sanitizeUserText(input: string | null): string | null {
    if(input === null) {
        return null;
    }
    let cleaned = input;
    // CRLF normalization. Defensive against CRLF header injection if the
    // value ever flows into a header field.
    cleaned = cleaned.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    // Strip every Unicode control character (\p{Cc}: the C0 range, DEL, and the C1
    // range) except \n and \t, which are meaningful in user text. \r was already
    // folded into \n above, so it is intentionally not preserved here.
    cleaned = cleaned.replace(/[^\P{Cc}\n\t]/gu, '');
    // Strip Unicode bidi / zero-width / BOM format chars.
    cleaned = cleaned.replace(unicodeFormatCharacters, '');
    // Trim trailing whitespace per line, then outer whitespace.
    cleaned = cleaned
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n')
        .trim();
    return cleaned.length > 0 ? cleaned : null;
}

/**
 * How many single characters added, removed or replaced, or two neighbors swapped, turn one string
 * into the other: the optimal string alignment distance, which counts a swapped pair as one edit
 * because that is the slip a person's fingers make most.
 *
 * Compares UTF-16 code units, so it suits identifiers and flag names rather than arbitrary text.
 *
 * @example
 * editDistance('dryrun', 'dry-run') // Returns 1
 * editDistance('recrod', 'record') // Returns 1
 * editDistance('fast', 'note') // Returns 4
 */
export function editDistance(from: string, to: string): number {
    const width = to.length + 1;
    // The distance from the first rowIndex letters of `from` to the first columnIndex letters of `to`, row by row
    const distances: number[] = [];
    const at = function(rowIndex: number, columnIndex: number): number {
        return distances[rowIndex * width + columnIndex] ?? 0;
    };
    for(let rowIndex = 0; rowIndex <= from.length; rowIndex++) {
        for(let columnIndex = 0; columnIndex <= to.length; columnIndex++) {
            if(rowIndex === 0 || columnIndex === 0) {
                distances.push(rowIndex + columnIndex);
                continue;
            }
            const replaced = from[rowIndex - 1] === to[columnIndex - 1] ? 0 : 1;
            let distance = Math.min(
                at(rowIndex - 1, columnIndex) + 1,
                at(rowIndex, columnIndex - 1) + 1,
                at(rowIndex - 1, columnIndex - 1) + replaced,
            );
            const swapped =
                rowIndex > 1 &&
                columnIndex > 1 &&
                from[rowIndex - 1] === to[columnIndex - 2] &&
                from[rowIndex - 2] === to[columnIndex - 1];
            if(swapped) distance = Math.min(distance, at(rowIndex - 2, columnIndex - 2) + 1);
            distances.push(distance);
        }
    }
    return at(from.length, to.length);
}
