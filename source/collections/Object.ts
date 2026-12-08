// Dependencies - Nexus
import { isPlainObject } from '@nexus/source/validation/Guard';

/**
 * Flattens a nested object into a single level, joining the path segments with dashes.
 *
 * Only plain objects are descended into, so arrays, Dates, and class instances land whole at their
 * dashed key rather than being torn apart into indices. The dash separator (rather than a dot) is what
 * makes the output usable directly as CSS custom property or data attribute names. `parentKey`
 * belongs to the recursion; callers pass the object alone.
 *
 * @example
 * flattenObject({ color: { text: 'red' }, size: 2 }) // Returns { 'color-text': 'red', size: 2 }
 */
export function flattenObject(object: Record<string, unknown>, parentKey = ''): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for(const [key, value] of Object.entries(object)) {
        const newKey = parentKey ? `${parentKey}-${key}` : key;

        if(isPlainObject(value)) {
            Object.assign(result, flattenObject(value, newKey));
        }
        else {
            result[newKey] = value;
        }
    }
    return result;
}

/**
 * Merges two objects deeply, returning a new object rather than mutating either input.
 *
 * Recursion happens only where both sides are plain objects. Everything else, including arrays, is
 * overwritten wholesale, so merging over an array replaces it instead of concatenating or merging by
 * index. That is deliberate: index-wise array merging produces results almost no caller wants.
 *
 * The copy is shallow at each level, so nested values that were not merged are shared by reference with
 * the original.
 *
 * @example
 * mergeDeep({ a: { b: 1, c: 2 } }, { a: { c: 3 } }) // Returns { a: { b: 1, c: 3 } }
 * mergeDeep({ list: [1, 2] }, { list: [3] }) // Returns { list: [3] } (arrays replace)
 */
export function mergeDeep<T extends Record<string, unknown>>(
    original: T,
    updates: Partial<T> | Record<string, unknown>,
): T {
    const result = { ...original } as T;

    for(const [key, updateValue] of Object.entries<unknown>(updates)) {
        const originalValue = original[key];

        if(isPlainObject(updateValue) && isPlainObject(originalValue)) {
            Reflect.set(result, key, mergeDeep(originalValue, updateValue));
        }
        else {
            Reflect.set(result, key, updateValue);
        }
    }

    return result;
}

/**
 * Finds the first value for a key anywhere in a nested object, searching depth-first.
 *
 * The current level is checked before descending, so a shallow match wins over a deeper one. Key order
 * decides which branch is searched first, which makes the result ambiguous when the same key appears in
 * several branches. Reach for this when the key is known to be unique, not to search a structure where
 * it repeats. A stored `undefined` is indistinguishable from a miss, so the search continues past it.
 *
 * @example
 * getValueForKeyRecursively({ a: { b: { id: 7 } } }, 'id') // Returns 7
 * getValueForKeyRecursively({ a: 1 }, 'missing') // Returns undefined
 */
export function getValueForKeyRecursively(object: Record<string, unknown>, key: string): unknown {
    if(Object.hasOwn(object, key)) {
        return object[key];
    }

    for(const currentValue of Object.values(object)) {
        if(typeof currentValue === 'object' && currentValue !== null) {
            const result = getValueForKeyRecursively(currentValue as Record<string, unknown>, key);
            if(result !== undefined) {
                return result;
            }
        }
    }

    return undefined;
}

/**
 * Sets a value deep in an object, creating the intervening objects as needed.
 *
 * Mutates the object in place rather than returning a copy, unlike `mergeDeep` above.
 *
 * The path is taken as segments, already split, so a key containing a dot can be addressed. Existing
 * non-object values along the path are navigated into as though they were objects, which writes the key
 * onto a primitive wrapper and loses it. Empty segments are skipped.
 *
 * @example
 * const settings = {};
 * setValueAtDottedPathInObject(settings, ['theme', 'color'], 'red'); // settings is now { theme: { color: 'red' } }
 */
export function setValueAtDottedPathInObject(object: Record<string, unknown>, keyPath: string[], value: unknown): void {
    const lastKeyIndex = keyPath.length - 1;
    let current = object;

    // Walk to the parent of the target key, creating levels that do not exist yet
    for(let pathIndex = 0; pathIndex < lastKeyIndex; ++pathIndex) {
        const key = keyPath[pathIndex];
        if(!key) continue;

        if(!(key in current)) {
            current[key] = {};
        }

        current = current[key] as Record<string, unknown>;
    }

    const lastKey = keyPath[lastKeyIndex];
    if(lastKey) {
        current[lastKey] = value;
    }
}
