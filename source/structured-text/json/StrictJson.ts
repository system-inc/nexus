// A JSON value type for strict validation (no index signature inheritance).
export type StrictJsonValueType =
    | string
    | number
    | boolean
    | null
    | StrictJsonValueType[]
    | readonly StrictJsonValueType[]
    | { [key: string]: StrictJsonValueType | undefined };

/**
 * Helper type that checks if all properties of T are JSON-serializable.
 * Used as a constraint for StrictJsonInterface.
 */
type JsonCompatibleType<T> = {
    [K in keyof T]: T[K] extends StrictJsonValueType | undefined ? T[K] : never;
};

/**
 * Validates that all properties of T are JSON-serializable.
 * Errors at the type definition if any property is not JSON-compatible.
 *
 * Unlike `extends JsonObject`, this does not add an index signature,
 * so only your explicitly defined keys are allowed.
 *
 * @example
 * ```typescript
 * // Valid - all values are JSON-compatible:
 * export type UserData = StrictJsonInterface<{
 *     name: string;
 *     age: number;
 *     tags: string[];
 * }>;
 *
 * // Error at type definition - Date is not JSON-serializable:
 * export type BadData = StrictJsonInterface<{
 *     name: string;
 *     created: Date; // Error: Type '{ ... }' does not satisfy the constraint...
 * }>;
 * ```
 */
export type StrictJsonInterface<T extends JsonCompatibleType<T>> = T;
