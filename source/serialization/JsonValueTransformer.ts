/*
 * A field's two forms, the typed value a program holds and the JSON a request or a document carries, and the way
 * between them: a serializer reads each field through its transformer's fromJson and writes it through toJson. Reading
 * is where the world's input arrives, so fromJson answers a failure as a value, naming what was wrong, for the
 * serializer to refuse the input rather than throw. Writing takes what the program put in the field, so a value of the
 * wrong kind there is the program's mistake, and toJson throws it as a bug.
 *
 * The two transformers here read the forms a query string carries, where every value arrives as text.
 */

// Dependencies - Nexus
import { BugError } from '@nexus/source/errors/Bug';
import { decodeJson, encodeJson } from '@nexus/source/serialization/Json';
import type { JsonType } from '@nexus/source/serialization/JsonTypes';
import { isObjectRecord } from '@nexus/source/validation/Guard';

// A field read from its JSON form: its value, or why the JSON isn't one.
export type JsonValueReadType<Value> =
    { readonly outcome: 'Success'; readonly value: Value } | { readonly outcome: 'Failure'; readonly message: string };

/*
 * The way between a field's value and its JSON form. toJson takes unknown because a serializer holds every field's
 * transformer as one type and hands each whatever its field holds: the field's type is a decorator's contract, which
 * the compiler can't follow, so the transformer checks it. That also lets a transformer for one type stand where one
 * for unknown is taken.
 */
export interface JsonValueTransformerInterface<Value> {
    // Reads the field's value from the JSON given for it.
    readonly fromJson: (jsonValue: unknown) => JsonValueReadType<Value>;
    // Writes the field's value as JSON: null for an absent field, which holds undefined or null, since JSON has no
    // undefined. A value of a kind the field can't hold throws a BugError.
    readonly toJson: (value: unknown) => JsonType;
}

/**
 * A list of text written as one comma-separated text, as a query string carries `?tags=red,green,blue`. Empty
 * segments are dropped, and a JSON array of any values reads as their text.
 *
 * @example
 * CommaSeparatedJsonValueTransformer.fromJson('red,,green'); // { outcome: 'Success', value: ['red', 'green'] }
 */
export const CommaSeparatedJsonValueTransformer: JsonValueTransformerInterface<string[]> = {
    fromJson: function(jsonValue) {
        if(typeof jsonValue === 'string') {
            return { outcome: 'Success', value: jsonValue.split(',').filter((segment) => segment.length > 0) };
        }
        if(Array.isArray(jsonValue)) {
            return { outcome: 'Success', value: jsonValue.map(String) };
        }
        return { outcome: 'Failure', message: 'a comma-separated list must be text or an array' };
    },
    toJson: function(value) {
        if(value === undefined || value === null) {
            return null;
        }
        if(!Array.isArray(value)) {
            throw new BugError(`a comma-separated list field holds ${typeof value}, not a list`);
        }
        return value.map(String).join(',');
    },
};

/**
 * An object written as JSON text, as a query string carries `?metadata={"key":"value"}`, or given as the object itself.
 * A missing value reads as null; text that isn't JSON, or JSON that isn't an object, is a failure naming which.
 *
 * @example
 * JsonObjectValueTransformer.fromJson('{"key":"value"}'); // { outcome: 'Success', value: { key: 'value' } }
 */
export const JsonObjectValueTransformer: JsonValueTransformerInterface<Record<string, unknown> | null> = {
    fromJson: function(jsonValue) {
        if(jsonValue === null || jsonValue === undefined) {
            return { outcome: 'Success', value: null };
        }
        if(isObjectRecord(jsonValue)) {
            return { outcome: 'Success', value: jsonValue };
        }
        if(typeof jsonValue !== 'string') {
            return { outcome: 'Failure', message: 'a JSON-encoded object must be text or an object' };
        }
        const decoded = decodeJson(jsonValue, 'a JSON-encoded object');
        if(decoded.outcome === 'Invalid') {
            return { outcome: 'Failure', message: decoded.message };
        }
        if(!isObjectRecord(decoded.value)) {
            return { outcome: 'Failure', message: 'a JSON-encoded object: valid JSON, but not an object' };
        }
        return { outcome: 'Success', value: decoded.value };
    },
    toJson: function(value) {
        if(value === undefined || value === null) {
            return null;
        }
        if(!isObjectRecord(value)) {
            throw new BugError(
                `a JSON-encoded object field holds ${Array.isArray(value) ? 'a list' : typeof value}, not an object`,
            );
        }
        return encodeJson(value);
    },
};
