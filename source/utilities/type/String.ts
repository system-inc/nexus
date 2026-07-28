// ================================================================================================
// Case Conversion
// ================================================================================================

/**
 * Converts a kebab-case identifier to PascalCase.
 *
 *     'api'                     -> 'Api'
 *     'email-worker'            -> 'EmailWorker'
 *     'apple-app-store-webhook' -> 'AppleAppStoreWebhook'
 *
 * Deliberately MECHANICAL, and deliberately not `titleCase`/`camelCase` from
 * structure's `utilities/type/String.ts`. Those are DISPLAY helpers: they carry
 * an acronym list (`api` -> `API`, `id` -> `ID`), lowercase small words like
 * "of" and "the", and preserve dashes as separators so a label reads as
 * "Apple - App - Store". Every one of those behaviours is right for a heading
 * and wrong for a filename.
 *
 * The distinction that matters here is REVERSIBILITY. A filename derived from
 * an identifier should map back to it unambiguously, and an acronym list breaks
 * that: it would render `api` as `API` while leaving `do` (in `image-worker-do`)
 * as `Do`, so the same transformation treats two identifiers inconsistently and
 * a reader cannot tell which rule applied. Mechanical casing has one rule, and
 * a generated filename can be predicted from the worker name without consulting
 * a word list.
 *
 * Consecutive, leading, and trailing dashes collapse rather than producing
 * empty segments, so a malformed identifier still yields a usable name instead
 * of a filename with a doubled or dangling separator.
 */
export function kebabCaseToPascalCase(input: string): string {
    return input
        .split('-')
        .filter((segment) => segment.length > 0)
        .map(
            (segment) =>
                segment.charAt(0).toUpperCase() +
                segment.slice(1).toLowerCase(),
        )
        .join('');
}
