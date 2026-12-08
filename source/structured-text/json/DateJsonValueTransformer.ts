// Dependencies - Nexus
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import type { JsonValueTransformerInterface } from '@nexus/source/structured-text/json/JsonValueTransformers';
import type { JsonType } from '@nexus/source/structured-text/json/types/JsonTypes';

/**
 * A transformer for converting between Date objects and their JSON representation.
 *
 * This transformer handles the conversion of Date objects to ISO 8601 string format
 * for JSON serialization, and can parse ISO 8601 strings back into Date objects.
 *
 * @implements {JsonValueTransformerInterface<Date>}
 */
export class DateJsonValueTransformer implements JsonValueTransformerInterface<Date> {
    fromJson(jsonValue: unknown): Date {
        if(typeof jsonValue === 'string') {
            return new Date(jsonValue);
        }
        else if(jsonValue instanceof Date) {
            return jsonValue;
        }
        else if(typeof jsonValue === 'number') {
            return new Date(jsonValue);
        }

        throw new Error(`Invalid date value: ${encodeJson(jsonValue)}`);
    }

    toJson(date: Date): JsonType {
        return date.toISOString();
    }
}
