/**
 * How an attempt to parse JSON text turned out.
 *
 * Text that is not JSON is an ordinary answer rather than an exception: callers parse whatever arrived
 * from a file, a request body, or a column, and malformed input happens. Naming the outcome lets the
 * caller say something specific about it, which a thrown error forces into a catch block and a null
 * throws away at the moment it is cheapest to keep.
 *
 * A union rather than a struct, so checking `outcome` narrows the rest: the parsed path reaches
 * `value` with no null check, and only the failed path has a `message` naming which token at which
 * position.
 */
export type JsonParseOutcomeType<ValueType = unknown> =
    | { outcome: 'Parsed'; value: ValueType }
    | { outcome: 'Invalid'; message: string };

/**
 * Parses JSON text, returning an outcome rather than throwing.
 *
 * `context` names the thing being parsed and is folded into the message, because "Unexpected token }
 * in JSON at position 42" tells a reader nothing about which of the dozen files in play was the
 * broken one. Passing "report write --blocks-file" turns the message into an answer.
 *
 * @example
 * const outcome = parseJson(body, 'webhook payload');
 * if(outcome.outcome === 'Invalid') return respondWithBadRequest(outcome.message);
 * return outcome.value; // Narrowed, no null check
 */
export function parseJson<ValueType = unknown>(text: string, context: string): JsonParseOutcomeType<ValueType> {
    try {
        return { outcome: 'Parsed', value: JSON.parse(text) as ValueType };
    }
    catch(error) {
        const message = error instanceof Error ? error.message : String(error);
        return { outcome: 'Invalid', message: `${context}: not valid JSON (${message})` };
    }
}

/**
 * Serializes a list of row objects to pretty-printed JSON. `visibleColumnIds` restricts the output to
 * just those keys, in that order; without it every key on each row is included.
 */
export function convertRowsToJson<RowType extends Record<string, unknown>>(
    rows: readonly RowType[],
    visibleColumnIds?: readonly string[],
): string {
    const filtered = visibleColumnIds
        ? rows.map(function (row) {
              const output: Record<string, unknown> = {};
              visibleColumnIds.forEach(function (columnId) {
                  output[columnId] = row[columnId];
              });
              return output;
          })
        : rows;
    return JSON.stringify(filtered, null, 4);
}
