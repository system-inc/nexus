// Dependencies - Nexus
import type { JsonValueTransformerInterface } from '@nexus/source/structured-text/json/JsonValueTransformers';
import type { JsonType } from '@nexus/source/structured-text/json/types/JsonTypes';

/**
 * A transformer for converting between comma-separated strings and string arrays.
 *
 * Handles query parameters like `?tags=foo,bar,baz` by splitting on commas
 * and filtering out empty segments.
 */
export class CommaSeparatedJsonValueTransformer implements JsonValueTransformerInterface<string[]> {
    fromJson(value: unknown): string[] {
        if(typeof value === 'string') {
            return value.split(',').filter(Boolean);
        }
        else if(Array.isArray(value)) {
            return value.map(String);
        }
        return [];
    }

    toJson(value: string[]): JsonType {
        return value.join(',');
    }
}
