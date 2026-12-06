/*
 * Anything that looks like an enum at runtime: a plain record of names to values, and the check that tells one
 * from a class, an array or any other object.
 */

// A record of names to values, which is what an enum is at runtime.
export type EnumLikeType<V = string | number> = Record<string, V>;

// An enum-like type, or arrays of them nested to any depth, as a TypeFunction may return one.
export type NestedEnumLikeType = EnumLikeType | NestedEnumLikeType[]; // recursion!

// Determines if a value is an enum-like type.
export function isEnumLike(value: unknown): value is EnumLikeType {
    if(typeof value !== 'object' || value === null) {
        return false;
    }
    if('prototype' in value) {
        return false; // Exclude constructors
    }
    if(Array.isArray(value)) {
        return false; // Exclude arrays
    }

    // Only allow plain objects or objects with null prototype
    const valuePrototype: unknown = Object.getPrototypeOf(value);
    return valuePrototype === Object.prototype || valuePrototype === null;
}
