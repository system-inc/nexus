/* eslint-disable @typescript-eslint/no-empty-object-type -- JsonObject/JsonArray extend built-in types with {} to name them as interfaces (needed for recursive JSON typing) */

// Represents any possible JSON value.
export type JsonType =
    | string
    | number
    | boolean
    | null
    | JsonObjectInterface
    | JsonArrayInterface
    | ReadonlyJsonArrayInterface;

// Represents a JSON value that is a primitive.
export type JsonPrimitiveType = string | number | boolean | null;

// Represents a JSON object.
export interface JsonObjectInterface extends Record<string, JsonType | undefined> {}

// Represents an array of JsonValues.
export interface JsonArrayInterface extends Array<JsonType> {}

// Represents an array of JsonValues.
export interface ReadonlyJsonArrayInterface extends ReadonlyArray<JsonType> {}
