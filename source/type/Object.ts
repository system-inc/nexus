/**
 * Flattens a nested object into a single level, joining the path segments with dashes.
 *
 * Only plain objects are descended into, so arrays, Dates, and class instances land whole at their
 * dashed key rather than being torn apart into indices. The dash separator (rather than a dot) is what
 * makes the output usable directly as CSS custom property or data attribute names. `parentKey` and
 * `result` belong to the recursion; callers pass the object alone.
 *
 * @example
 * flattenObject({ color: { text: 'red' }, size: 2 }) // Returns { 'color-text': 'red', size: 2 }
 */
export function flattenObject(
    object: Record<string, unknown>,
    parentKey = '',
    result: Record<string, unknown> = {},
): Record<string, unknown> {
    for(const key in object) {
        if(Object.prototype.hasOwnProperty.call(object, key)) {
            const newKey = parentKey ? `${parentKey}-${key}` : key;

            if(isPlainObject(object[key])) {
                flattenObject(object[key] as Record<string, unknown>, newKey, result);
            }
            else {
                result[newKey] = object[key];
            }
        }
    }
    return result;
}

/**
 * Determines whether a value is a plain object literal, narrowing it for the caller.
 *
 * True for `{}` and `Object.create(null)`; false for arrays, class instances, React elements, Dates,
 * Maps, and null.
 *
 * The prototype check is the whole point, and it was bought with a real defect. A looser
 * `typeof value === 'object'` test recurses into anything object-shaped, which silently broke when
 * callers passed values a deep merge was never designed for. React elements were the worst of them:
 * objects carrying internal fields like `$$typeof`, `_owner`, and `props.children`, where walking in
 * and assigning per key corrupts the metadata React relies on at render. Restricting to genuine
 * literals keeps every consumer predictable, because anything else is treated as a single opaque value
 * rather than a bag to descend into.
 *
 * Callers parsing JSON can use this freely: every object in parsed JSON is a literal, so the strict
 * test and a loose one agree there, and the strict one also gets a later Date right.
 *
 * @example
 * isPlainObject({ a: 1 }) // Returns true
 * isPlainObject(new Date()) // Returns false
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
    if(value === null || typeof value !== 'object') return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === null || prototype === Object.prototype;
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

    for(const key in updates) {
        const keyAsString = key as string;
        const updateValue = updates[keyAsString];
        const originalValue = original[keyAsString];

        if(isPlainObject(updateValue) && isPlainObject(originalValue)) {
            Reflect.set(result, keyAsString, mergeDeep(originalValue, updateValue));
        }
        else {
            Reflect.set(result, keyAsString, updateValue);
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
    if(Object.prototype.hasOwnProperty.call(object, key)) {
        return object[key];
    }

    for(const currentKey in object) {
        const currentValue = object[currentKey];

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

/**
 * Compares two values structurally, recursing through arrays and objects.
 *
 * Deliberately structural rather than referential: two separately-constructed objects with the same
 * contents are equal. Comparison is by own enumerable keys, so prototypes and non-enumerable properties
 * are ignored and a class instance compares equal to a plain object with the same fields.
 *
 * Two edges worth knowing. Any comparison involving `null` returns false, including `isEqual(null,
 * null)`, so guard for absence before calling. And a key present with an `undefined` value is not equal
 * to that key being absent, because the key counts differ.
 *
 * @example
 * isEqual({ a: [1, 2] }, { a: [1, 2] }) // Returns true
 * isEqual({ a: 1 }, { a: 1, b: 2 }) // Returns false
 * isEqual(null, null) // Returns false (null is never equal, guard before calling)
 */
export function isEqual(objectA: unknown, objectB: unknown): boolean {
    // Differing types, or either side null, are never equal
    if(typeof objectA !== typeof objectB || objectA === null || objectB === null) {
        return false;
    }

    // The same object in memory is equal to itself, and primitives settle here too
    if(objectA === objectB) {
        return true;
    }

    if(Array.isArray(objectA) && Array.isArray(objectB)) {
        if(objectA.length !== objectB.length) {
            return false;
        }
        for(let arrayIndex = 0; arrayIndex < objectA.length; arrayIndex++) {
            if(!isEqual(objectA[arrayIndex], objectB[arrayIndex])) {
                return false;
            }
        }
        return true;
    }

    // Both objects, and neither an array, since null was excluded above
    if(typeof objectA === 'object' && typeof objectB === 'object') {
        const objectATyped = objectA as Record<string, unknown>;
        const objectBTyped = objectB as Record<string, unknown>;

        const objectAKeys = Object.keys(objectATyped);

        // Matching key counts plus every key of A present in B means the key sets are identical
        if(objectAKeys.length !== Object.keys(objectBTyped).length) {
            return false;
        }

        for(const key of objectAKeys) {
            if(!(key in objectBTyped)) {
                return false;
            }
            if(!isEqual(objectATyped[key], objectBTyped[key])) {
                return false;
            }
        }

        return true;
    }

    // Equal primitives already returned true at the strict equality check above
    return false;
}
