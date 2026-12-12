// Dependencies - Nexus
import { type CanonicalJsonOptionsInterface, writeCanonicalText } from '@nexus/source/serialization/CanonicalJson';
import type { JsonObjectInterface, JsonType } from '@nexus/source/serialization/JsonTypes';
import { isArray, isBoolean, isNumber, isObjectRecord, isString } from '@nexus/source/validation/Guard';
import { type CheckableType, guardFromCheckable } from '@nexus/source/validation/Guard';

/*
 * A value that writes itself as JSON: `JSON.stringify` calls its toJSON and writes the answer in the value's place.
 * The method is JSON's own protocol, so it keeps the platform's spelling rather than the house's: `JSON.stringify` and
 * every outside serializer (Next's props, a Worker's console, logging packages) look it up by exactly that name, and a
 * method spelled any other way is never called. A class with a toJSON implements this, so the spelling and its reason
 * live here once.
 */
export interface JsonEncodableInterface {
    toJSON: () => JsonType;
}

// A decoded document carries its value. An invalid document carries a message naming the input.
export type JsonDecodeOutcomeType<ValueType = unknown> =
    { outcome: 'Decoded'; value: ValueType } | { outcome: 'Invalid'; message: string };

/**
 * Decodes JSON text and returns an outcome. Without a guard the value is unknown.
 * A guard or schema checks the decoded value and narrows its type. The context names the input in
 * both syntax and validation errors.
 *
 * @example
 * const body = Json.decode(text, 'webhook payload', WebhookPayloadSchema);
 * if(body.outcome === 'Invalid') return respondWithBadRequest(body.message);
 * return body.value;
 */
function decode(text: string, context?: string): JsonDecodeOutcomeType;
function decode<ValueType>(
    text: string,
    context: string,
    isExpectedValue: CheckableType<ValueType>,
): JsonDecodeOutcomeType<ValueType>;
function decode<ValueType>(
    text: string,
    context = 'JSON text',
    isExpectedValue?: CheckableType<ValueType>,
): JsonDecodeOutcomeType {
    let value: unknown;
    try {
        value = JSON.parse(text);
    }
    catch(error) {
        if(error instanceof SyntaxError) {
            return { outcome: 'Invalid', message: `${context}: not valid JSON (${error.message})` };
        }
        throw error;
    }

    if(isExpectedValue !== undefined && !guardFromCheckable(isExpectedValue)(value)) {
        return { outcome: 'Invalid', message: `${context}: valid JSON, but not the expected shape` };
    }
    return { outcome: 'Decoded', value };
}

// Decodes JSON text and throws with the context if the text or its shape is invalid.
function decodeOrThrow(text: string, context?: string): unknown;
function decodeOrThrow<ValueType>(text: string, context: string, isExpectedValue: CheckableType<ValueType>): ValueType;
function decodeOrThrow<ValueType>(
    text: string,
    context = 'JSON text',
    isExpectedValue?: CheckableType<ValueType>,
): unknown {
    const result = isExpectedValue === undefined ? decode(text, context) : decode(text, context, isExpectedValue);
    if(result.outcome === 'Invalid') throw new Error(result.message);
    return result.value;
}

/**
 * Encodes a value as JSON text with the usual property order. An optional replacer selects or transforms
 * members, and a space argument indents the result. A top-level undefined, symbol or function without a
 * JSON representation returns undefined.
 */
const encode = JSON.stringify;

// True for a JSON value, checked all the way down: what `JSON.parse` can return. The object case is
// isObject's line written out rather than a call to it, because the two would otherwise call each
// other, and no order of declaring them puts each after the one it calls
function isValue(value: unknown): value is JsonType {
    if(value === null || isString(value) || isBoolean(value)) return true;
    if(isNumber(value)) return Number.isFinite(value);
    if(isArray(value)) return value.every(isValue);
    return isObjectRecord(value) && Object.values(value).every(isValue);
}

// True for a JSON object, checked all the way down. Guard's `isObjectRecord` and `isPlainObject` check only
// the object itself, structurally and by prototype; this one checks every value inside it is JSON too.
function isObject(value: unknown): value is JsonObjectInterface {
    return isObjectRecord(value) && Object.values(value).every(isValue);
}

/**
 * The JSON object a value becomes when it is sent as JSON: what `Json.encode` writes, read back.
 *
 * A `Date` becomes its ISO string and an `undefined` property is dropped, exactly as on the wire. For
 * typed data going out through a JSON field (a GraphQL `JSON` scalar, a JSON column), so the type says
 * what the receiver gets rather than a cast saying the data already was JSON.
 *
 * @example
 * Json.objectFromValue({ at: new Date(0), skipped: undefined }); // { at: '1970-01-01T00:00:00.000Z' }
 */
function objectFromValue(value: object): JsonObjectInterface {
    return decodeOrThrow(encode(value), 'a value sent as JSON', isObject);
}

/**
 * Serializes a list of row objects to pretty-printed JSON. `visibleColumnIds` restricts the output to
 * just those keys, in that order; without it every key on each row is included.
 */
function encodeRows(rows: readonly Record<string, unknown>[], visibleColumnIds?: readonly string[]): string {
    const filtered = visibleColumnIds
        ? rows.map(function(row) {
              const output: Record<string, unknown> = {};
              visibleColumnIds.forEach(function(columnId) {
                  output[columnId] = row[columnId];
              });
              return output;
          })
        : rows;
    return encode(filtered, null, 4);
}

/**
 * Writes JSON with member names in UTF-16 code unit order at every depth, including numeric names. Objects omit
 * undefined members, arrays write absent elements as null, and a toJSON method supplies its wire value.
 *
 * @example
 * Json.encodeCanonical({ '9': 1, '10': 2 }) // '{"10":2,"9":1}'
 */
function encodeCanonical(value: unknown, options: CanonicalJsonOptionsInterface = {}): string {
    const text = writeCanonicalText(value, options.keyOrder ?? 'Text', 'Json');
    if(text === undefined) throw new TypeError('the value has no JSON representation');
    return text;
}

/**
 * JSON, written and read: Json.encode and Json.decode, Json.decodeOrThrow, the guards Json.isValue and Json.isObject,
 * and the writers for a value sent as JSON, table rows, and canonical text.
 *
 * @example
 * const text = Json.encode({ amount: 12 });
 * const decoded = Json.decode(text, 'an order', isOrder);
 */
export const Json = {
    encode,
    decode,
    decodeOrThrow,
    isValue,
    isObject,
    objectFromValue,
    encodeRows,
    encodeCanonical,
};
