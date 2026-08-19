// Dependencies - Vendor
import * as TypeScript from 'typescript';

/**
 * How an attempt to parse JSONC text turned out.
 *
 * The same shape as {@link JsonParseOutcomeType}, because the caller's question is the same one:
 * text arrived from somewhere and either was the format or was not. A union rather than a struct, so
 * checking `outcome` narrows the rest.
 */
export type JsoncParseOutcomeType<ValueType = unknown> =
    | { outcome: 'Parsed'; value: ValueType }
    | { outcome: 'Invalid'; message: string };

/**
 * Parses JSON-with-comments, returning an outcome rather than throwing or exiting.
 *
 * ## Why the TypeScript compiler
 *
 * It already reads `.jsonc` for `tsconfig`, so the comment handling is the one the ecosystem
 * standardized on rather than a hand-rolled stripper that gets `//` inside a string literal subtly
 * wrong. The cost is real and worth naming: this is the only module under `nexus/source` that
 * imports `typescript`, which is why it sits in its own file rather than beside `parseJson`. A
 * consumer that never calls this never pulls the compiler in.
 *
 * ## Why an outcome
 *
 * The version this replaces called `process.exit(1)` on a parse failure, which was right for its one
 * caller and wrong as a shared utility: a web app has no process to exit and a server answering a
 * request needs to say something rather than vanish. Exiting is a decision, so it belongs to the
 * caller that knows whether stopping is the correct next move.
 *
 * `context` names the thing being parsed and is folded into the message, because a bare parse error
 * says nothing about which of the files in play was the broken one.
 *
 * @example
 * const parseOutcome = parseJsonc(content, 'ProjectSecrets.jsonc');
 * if(parseOutcome.outcome === 'Invalid') {
 *     console.error(parseOutcome.message);
 *     process.exit(1);
 * }
 * return parseOutcome.value; // Narrowed, no null check
 */
export function parseJsonc<ValueType = unknown>(text: string, context: string): JsoncParseOutcomeType<ValueType> {
    const result = TypeScript.parseConfigFileTextToJson(context, text);

    if(result.error) {
        const message = TypeScript.flattenDiagnosticMessageText(result.error.messageText, '\n');
        return { outcome: 'Invalid', message: `${context}: not valid JSONC (${message})` };
    }

    return { outcome: 'Parsed', value: result.config as ValueType };
}

/**
 * Serializes a value as JSON for writing back to a `.jsonc` file.
 *
 * Comments do not survive a round trip. `parseConfigFileTextToJson` returns data rather than a syntax
 * tree, so anything written through here loses every annotation the file carried. That is acceptable
 * for a caller overwriting a file wholesale from a payload that never had comments, and unacceptable
 * for anything meaning to edit one key in place. There is deliberately no edit-in-place helper: the
 * moment one exists, someone uses it and the annotations quietly vanish.
 */
export function stringifyJsonc(value: unknown): string {
    return JSON.stringify(value, undefined, 4) + '\n';
}
