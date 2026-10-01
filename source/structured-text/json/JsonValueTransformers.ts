// Dependencies - Nexus
import type { JsonType } from '@nexus/source/structured-text/json/types/JsonTypes';

/*
 * The contract for marshaling a typed value in and out of a json column. The date, object, and
 * comma-separated implementations each live in their own file beside this one.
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
    fromJson: (jsonValue: unknown) => T;
    toJson: (value: T) => JsonType;
}
