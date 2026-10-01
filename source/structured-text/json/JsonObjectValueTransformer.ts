// Dependencies - Nexus
import type { JsonValueTransformerInterface } from '@nexus/source/structured-text/json/JsonValueTransformers';
import type { JsonType } from '@nexus/source/structured-text/json/types/JsonTypes';

/**
 * A transformer for converting between JSON strings and objects.
 *
 * Handles query parameters that contain a JSON-encoded object,
 * e.g. `?metadata={"key":"value"}`.
 *
 * Returns null if the value is missing or not valid JSON.
 */
export class JsonObjectValueTransformer implements JsonValueTransformerInterface<Record<string, unknown> | null> {
    fromJson(jsonValue: unknown): Record<string, unknown> | null {
        if(jsonValue === null || jsonValue === undefined) {
            return null;
        }
        if(typeof jsonValue === 'object' && !Array.isArray(jsonValue)) {
            return jsonValue as Record<string, unknown>;
        }
        if(typeof jsonValue === 'string') {
            return JSON.parse(jsonValue) as Record<string, unknown>;
        }
        return null;
    }

    // Also takes undefined: a serializer hands over whatever the field holds, and an optional field holds undefined.
    toJson(objectValue: Record<string, unknown> | null | undefined): JsonType {
        if(objectValue === null || objectValue === undefined) {
            return null;
        }
        return JSON.stringify(objectValue);
    }
}
