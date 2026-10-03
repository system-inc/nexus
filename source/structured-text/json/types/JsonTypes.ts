// Represents any possible JSON value.
export type JsonType =
    string | number | boolean | null | JsonObjectInterface | JsonArrayInterface | ReadonlyJsonArrayInterface;

// Represents a JSON value that is a primitive.
export type JsonPrimitiveType = string | number | boolean | null;

// Represents a JSON object.
export interface JsonObjectInterface {
    [key: string]: JsonType | undefined;
}

/*
 * An array interface can only be declared by extending Array with nothing to add. A `type` alias
 * would recurse just as well, but the suffix rule would rename it `...Type`, and these names are
 * imported across Base and Phi in their own repositories.
 */
/* eslint-disable @typescript-eslint/no-empty-object-type -- the two array interfaces below have no members of their own to declare; see above */

// Represents an array of JsonValues.
export interface JsonArrayInterface extends Array<JsonType> {}

// Represents an array of JsonValues.
export interface ReadonlyJsonArrayInterface extends ReadonlyArray<JsonType> {}

/* eslint-enable @typescript-eslint/no-empty-object-type -- only the two array interfaces above are exempt */
