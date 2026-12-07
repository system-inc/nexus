// Dependencies - Nexus
import type { JsonObjectInterface, JsonType } from '@nexus/source/structured-text/json/types/JsonTypes';
import { isArray, isBoolean, isNumber, isObjectRecord, isString } from '@nexus/source/validation/Guard';
import { type CheckableType, guardFromCheckable } from '@nexus/source/validation/Guard';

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
    { outcome: 'Parsed'; value: ValueType } | { outcome: 'Invalid'; message: string };

/**
 * Parses JSON text, returning an outcome rather than throwing.
 *
 * `context` names the thing being parsed and is folded into the message, because "Unexpected token }
 * in JSON at position 42" tells a reader nothing about which of the dozen files in play was the
 * broken one. Passing "report write --blocks-file" turns the message into an answer.
 *
 * Pass `isValue` (a schema, or a guard from `validation/Guard`) and the parsed value is checked against it, so it
 * comes back typed as what it was checked to be. Text that parses but does not match is `Invalid`
 * too, with a message saying so: to the caller both mean "this is not the thing I asked for". Without
 * one the value is `unknown`, for the caller to narrow. There is no type argument to state a shape
 * instead: the overloads type the value only by a check.
 *
 * @example
 * const parseOutcome = parseJson(body, 'webhook payload', WebhookPayloadSchema);
 * if(parseOutcome.outcome === 'Invalid') return respondWithBadRequest(parseOutcome.message);
 * return parseOutcome.value; // A WebhookPayloadType, checked
 */
export function parseJson(text: string, context: string): JsonParseOutcomeType;
export function parseJson<ValueType>(
    text: string,
    context: string,
    isValue: CheckableType<ValueType>,
): JsonParseOutcomeType<ValueType>;
export function parseJson<ValueType>(
    text: string,
    context: string,
    isValue?: CheckableType<ValueType>,
): JsonParseOutcomeType<ValueType> | JsonParseOutcomeType {
    let parsed: unknown;
    try {
        // eslint-disable-next-line no-restricted-properties -- this is the one checked parser the ban sends everyone to
        parsed = JSON.parse(text);
    }
    catch(error) {
        // JSON.parse says text that isn't JSON with a SyntaxError, and its call is all the try holds.
        if(error instanceof SyntaxError) {
            return { outcome: 'Invalid', message: `${context}: not valid JSON (${error.message})` };
        }
        throw error;
    }

    if(isValue === undefined) {
        return { outcome: 'Parsed', value: parsed };
    }
    if(!guardFromCheckable(isValue)(parsed)) {
        return { outcome: 'Invalid', message: `${context}: valid JSON, but not the expected shape` };
    }
    return { outcome: 'Parsed', value: parsed };
}

/**
 * Parses JSON text that must match a guard, throwing when it is not JSON or not that shape.
 *
 * For the boundaries where malformed input means the program cannot go on (a credentials secret, a
 * file this program wrote itself, a reply from a local tool) and the caller would only rethrow an
 * `Invalid` outcome. The thrown message names `context`, as `parseJson` does.
 *
 * @example
 * const credentials = parseJsonOrThrow(secretText, 'R2 credentials secret', isR2Credentials);
 */
export function parseJsonOrThrow<ValueType>(
    text: string,
    context: string,
    isValue: CheckableType<ValueType>,
): ValueType {
    const parseOutcome = parseJson(text, context, isValue);
    if(parseOutcome.outcome === 'Invalid') {
        throw new Error(parseOutcome.message);
    }
    return parseOutcome.value;
}

// True for a JSON value, checked all the way down: what `JSON.parse` can return. The object case is
// isJsonObject's line written out rather than a call to it, because the two would otherwise call each
// other, and no order of declaring them puts each after the one it calls
export function isJsonValue(value: unknown): value is JsonType {
    if(value === null || isString(value) || isBoolean(value)) return true;
    if(isNumber(value)) return Number.isFinite(value);
    if(isArray(value)) return value.every(isJsonValue);
    return isObjectRecord(value) && Object.values(value).every(isJsonValue);
}

// True for a JSON object, checked all the way down. Guard's `isObjectRecord` and `isPlainObject` check only
// the object itself, structurally and by prototype; this one checks every value inside it is JSON too.
export function isJsonObject(value: unknown): value is JsonObjectInterface {
    return isObjectRecord(value) && Object.values(value).every(isJsonValue);
}

/**
 * The JSON object a value becomes when it is sent as JSON: what `JSON.stringify` writes, read back.
 *
 * A `Date` becomes its ISO string and an `undefined` property is dropped, exactly as on the wire. For
 * typed data going out through a JSON field (a GraphQL `JSON` scalar, a JSON column), so the type says
 * what the receiver gets rather than a cast saying the data already was JSON.
 *
 * @example
 * jsonObjectFromValue({ at: new Date(0), skipped: undefined }); // { at: '1970-01-01T00:00:00.000Z' }
 */
export function jsonObjectFromValue(value: object): JsonObjectInterface {
    return parseJsonOrThrow(JSON.stringify(value), 'a value sent as JSON', isJsonObject);
}

/**
 * Serializes a value to JSON with every object's keys in sorted order, so two values that differ only in
 * key order serialize to the same text.
 *
 * For comparing structured values by their text. `JSON.stringify` writes keys in insertion order, so
 * `{"a":1,"b":2}` and `{"b":2,"a":1}` read as different although no consumer of an object can tell
 * them apart. Array order is kept, because there it is meaning.
 *
 * @example
 * stringifyJsonWithSortedKeys({ b: 2, a: [3, 1] }); // '{"a":[3,1],"b":2}'
 */
export function stringifyJsonWithSortedKeys(value: unknown): string {
    return JSON.stringify(value, function(key, member: unknown) {
        if(member === null || typeof member !== 'object' || Array.isArray(member)) {
            return member;
        }
        return Object.fromEntries(
            Object.entries(member).sort(function([firstKey], [secondKey]) {
                return firstKey < secondKey ? -1 : firstKey > secondKey ? 1 : 0;
            }),
        );
    });
}

/**
 * Serializes a list of row objects to pretty-printed JSON. `visibleColumnIds` restricts the output to
 * just those keys, in that order; without it every key on each row is included.
 */
export function convertRowsToJson(
    rows: readonly Record<string, unknown>[],
    visibleColumnIds?: readonly string[],
): string {
    const filtered = visibleColumnIds
        ? rows.map(function(row) {
              const output: Record<string, unknown> = {};
              visibleColumnIds.forEach(function(columnId) {
                  output[columnId] = row[columnId];
              });
              return output;
          })
        : rows;
    return JSON.stringify(filtered, null, 4);
}
