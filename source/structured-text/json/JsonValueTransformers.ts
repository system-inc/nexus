// Dependencies - Nexus
import type { JsonType } from '@nexus/source/structured-text/json/types/JsonTypes';

/*
 * The transformers that marshal a typed value in and out of a json column: the interface, and
 * the date, object, and comma-separated implementations of it.
 */

/**
 * Interface for transforming JSON values to and from a specific type.
 *
 * This interface defines methods for converting a JSON value to a specific type
 * and optionally converting that type back to a JSON value.
 *
 * @template T - The type to which the JSON value is transformed.
 */
export interface JsonValueTransformerInterface<T = unknown> {
    fromJson(jsonValue: unknown): T;
    toJson(value: T): JsonType;
}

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
        else {
            throw new Error(`Invalid date value: ${jsonValue}`);
        }
    }

    toJson(date: Date): JsonType {
        return date.toISOString();
    }
}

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
        if(jsonValue == null) {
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

    toJson(objectValue: Record<string, unknown> | null): JsonType {
        if(objectValue == null) {
            return null;
        }
        return JSON.stringify(objectValue);
    }
}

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
