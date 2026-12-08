// Dependencies - Nexus
import type { JsonObjectInterface, JsonType } from '@nexus/source/structured-text/json/types/JsonTypes';
import { isArray, isBoolean, isNumber, isObjectRecord, isString } from '@nexus/source/validation/Guard';
import { type CheckableType, guardFromCheckable } from '@nexus/source/validation/Guard';

// A decoded document carries its value. An invalid document carries a message naming the input.
export type JsonDecodeOutcomeType<ValueType = unknown> =
    { outcome: 'Decoded'; value: ValueType } | { outcome: 'Invalid'; message: string };

/**
 * Decodes JSON text and returns an outcome. Without a guard the value is unknown.
 * A guard or schema checks the decoded value and narrows its type. The context names the input in
 * both syntax and validation errors.
 *
 * @example
 * const body = decodeJson(text, 'webhook payload', WebhookPayloadSchema);
 * if(body.outcome === 'Invalid') return respondWithBadRequest(body.message);
 * return body.value;
 */
export function decodeJson(text: string, context?: string): JsonDecodeOutcomeType;
export function decodeJson<ValueType>(
    text: string,
    context: string,
    isValue: CheckableType<ValueType>,
): JsonDecodeOutcomeType<ValueType>;
export function decodeJson<ValueType>(
    text: string,
    context = 'JSON text',
    isValue?: CheckableType<ValueType>,
): JsonDecodeOutcomeType {
    let value: unknown;
    try {
        // eslint-disable-next-line no-restricted-properties -- all JSON text enters through this check
        value = JSON.parse(text);
    }
    catch(error) {
        if(error instanceof SyntaxError) {
            return { outcome: 'Invalid', message: `${context}: not valid JSON (${error.message})` };
        }
        throw error;
    }

    if(isValue !== undefined && !guardFromCheckable(isValue)(value)) {
        return { outcome: 'Invalid', message: `${context}: valid JSON, but not the expected shape` };
    }
    return { outcome: 'Decoded', value };
}

// Decodes JSON text and throws with the context if the text or its shape is invalid.
export function decodeJsonOrThrow(text: string, context?: string): unknown;
export function decodeJsonOrThrow<ValueType>(
    text: string,
    context: string,
    isValue: CheckableType<ValueType>,
): ValueType;
export function decodeJsonOrThrow<ValueType>(
    text: string,
    context = 'JSON text',
    isValue?: CheckableType<ValueType>,
): unknown {
    const result = isValue === undefined ? decodeJson(text, context) : decodeJson(text, context, isValue);
    if(result.outcome === 'Invalid') throw new Error(result.message);
    return result.value;
}

/**
 * Encodes a value as JSON text with the usual property order. An optional replacer selects or transforms
 * members, and a space argument indents the result. A top-level undefined, symbol or function without a
 * JSON representation returns undefined.
 */
export const encodeJson = JSON.stringify;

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
 * The JSON object a value becomes when it is sent as JSON: what `encodeJson` writes, read back.
 *
 * A `Date` becomes its ISO string and an `undefined` property is dropped, exactly as on the wire. For
 * typed data going out through a JSON field (a GraphQL `JSON` scalar, a JSON column), so the type says
 * what the receiver gets rather than a cast saying the data already was JSON.
 *
 * @example
 * jsonObjectFromValue({ at: new Date(0), skipped: undefined }); // { at: '1970-01-01T00:00:00.000Z' }
 */
export function jsonObjectFromValue(value: object): JsonObjectInterface {
    return decodeJsonOrThrow(encodeJson(value), 'a value sent as JSON', isJsonObject);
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
    return encodeJson(filtered, null, 4);
}
