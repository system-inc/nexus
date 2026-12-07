/*
 * Telling a bug from a failure. A defect is an error that says the code is wrong rather than that the world said no:
 * a broken claim (an AssertionError), a value used as what it isn't (TypeError), a name that isn't there
 * (ReferenceError), code that doesn't parse (SyntaxError), or an error whose class marks itself one with a `defect`
 * property that is true. No catch means to handle a defect, so a catch that must take everything, a real boundary or a
 * cleanup, calls rethrowDefect first and handles only what comes back.
 *
 * Some builtins throw these kinds for ordinary failures: the platform's fetch says a server it couldn't reach with a
 * TypeError, and JSON.parse says text that isn't JSON with a SyntaxError. Those are read through nexus's own calls,
 * requestText and parseJson, which answer them as values, so a catch never needs to take them.
 *
 * A kind is read by its name, not by instanceof, so an error made in another realm (a vm context, a worker, a test
 * runner's sandbox) is read the same as one made here, as isErrorNumberException reads them.
 */

// The names of the error kinds that are defects whatever threw them.
const defectNames: ReadonlySet<string> = new Set(['AssertionError', 'TypeError', 'ReferenceError', 'SyntaxError']);

/**
 * Whether a thrown value is a defect: an error of a defect's kind, or one whose `defect` property is true, as a class
 * marks its errors with `readonly defect = true`. Anything else, an error or not, is a failure a catch may handle.
 *
 * @example
 * class SchemaDriftError extends Error {
 *     readonly defect = true;
 * }
 */
export function isDefect(value: unknown): boolean {
    if(!Error.isError(value)) {
        return false;
    }
    return defectNames.has(value.name) || ('defect' in value && value.defect === true);
}

/**
 * The first call in a catch that must take everything: a defect goes on up, the same error and not a new one, and any
 * other value comes back for the catch to handle.
 *
 * @example
 * catch(error) {
 *     rethrowDefect(error);
 *     log(`one item failed: ${errorMessage(error)}`);
 * }
 */
export function rethrowDefect(error: unknown): void {
    if(isDefect(error)) {
        throw error;
    }
}
