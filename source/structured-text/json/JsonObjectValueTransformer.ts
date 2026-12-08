// Dependencies - Nexus
import { decodeJson, encodeJson } from '@nexus/source/structured-text/json/Json';
import type { JsonValueTransformerInterface } from '@nexus/source/structured-text/json/JsonValueTransformers';
import type { JsonType } from '@nexus/source/structured-text/json/types/JsonTypes';
import { isObjectRecord } from '@nexus/source/validation/Guard';

/**
 * A transformer for converting between JSON strings and objects.
 *
 * Handles query parameters that contain a JSON-encoded object,
 * e.g. `?metadata={"key":"value"}`.
 *
 * Returns null if the value is missing or is not an object (a JSON array, number, or string included).
 * Throws, naming the value, if a string value is not valid JSON at all.
 */
export class JsonObjectValueTransformer implements JsonValueTransformerInterface<Record<string, unknown> | null> {
    fromJson(jsonValue: unknown): Record<string, unknown> | null {
        if(isObjectRecord(jsonValue)) {
            return jsonValue;
        }
        if(typeof jsonValue === 'string') {
            const objectParse = decodeJson(jsonValue, 'JSON-encoded object value');
            if(objectParse.outcome === 'Invalid') {
                throw new Error(objectParse.message);
            }
            return isObjectRecord(objectParse.value) ? objectParse.value : null;
        }
        return null;
    }

    // Also takes undefined: a serializer hands over whatever the field holds, and an optional field holds undefined.
    toJson(objectValue: Record<string, unknown> | null | undefined): JsonType {
        if(objectValue === null || objectValue === undefined) {
            return null;
        }
        return encodeJson(objectValue);
    }
}
