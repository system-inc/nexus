/**
 * Returns a shallow copy of an object without the named keys, typed as `Omit` of the input.
 *
 * The honest way to drop fields from a record: destructuring the unwanted keys into throwaway names
 * leaves bindings that nothing reads, and a reader cannot tell a deliberate omission from a forgotten
 * variable. The input is never mutated; the keys are removed from the copy only, so the copy holds
 * every other own enumerable property of the input.
 *
 * @example
 * objectWithout({ path: 'a', content: 'b' }, ['content']) // Returns { path: 'a' }
 */
export function objectWithout<ObjectType extends object, KeyType extends keyof ObjectType>(
    object: ObjectType,
    keys: readonly KeyType[],
): Omit<ObjectType, KeyType> {
    const copy = { ...object };
    for(const key of keys) {
        Reflect.deleteProperty(copy, key);
    }
    return copy;
}
