// Dependencies - Nexus
import { Random } from '@nexus/source/security/Random';

/**
 * Reads the element at the closest valid index, sliding the given one into range first. Below zero
 * gives the first element, past the end gives the last, and a fractional index floors.
 *
 * Only an empty array has no answer, so a caller working over a fixed list never has to prove the
 * read landed.
 *
 * @example
 * getNearestIndex(['B', 'KB', 'MB'], 9) // Returns "MB"
 * getNearestIndex(['B', 'KB', 'MB'], -3) // Returns "B"
 * getNearestIndex([], 0) // Returns undefined
 */
export function getNearestIndex<T>(array: readonly T[], index: number): T | undefined {
    return array[Math.max(0, Math.min(array.length - 1, Math.floor(index)))];
}

/**
 * Moves the element at `fromIndex` to `toIndex`, returning a new array rather than mutating the input.
 *
 * A move rather than a true swap, despite the name: the elements between the two indices shift by one
 * to close the gap, which is what a drag-to-reorder expects. The element at `toIndex` is not sent back
 * to `fromIndex`.
 *
 * A `fromIndex` past the end moves nothing and returns an unchanged copy, rather than inserting an
 * `undefined` the array's type does not hold.
 *
 * @example
 * swapArrayElements(['a', 'b', 'c'], 0, 2) // Returns ["b", "c", "a"]
 * swapArrayElements(['a', 'b', 'c'], 5, 0) // Returns ["a", "b", "c"]
 */
export function swapArrayElements<T>(array: T[], fromIndex: number, toIndex: number) {
    const arrayClone = array.slice();

    // Lift the element out, then reinsert it at the destination so the elements between shift to close
    // the gap. What splice lifted is what goes back, so an index with no element lifts and inserts nothing
    const lifted = arrayClone.splice(fromIndex, 1);
    arrayClone.splice(toIndex, 0, ...lifted);

    return arrayClone;
}

/*
 * The rest of what a caller reaching for an array wants: dropping absent entries, splitting it
 * into chunks, grouping it by a key, picking one at random, and the type that promises there is
 * at least one to pick.
 */

// Returns a new array with all null and undefined values removed.
export function arrayCompact<T>(array: readonly (T | null | undefined)[]): T[] {
    return array.filter((item): item is T => item !== null && item !== undefined);
}

/**
 * Builds an array of the given length, each element made from its index.
 *
 * The usual spelling is `Array.from({ length }, (_element, index) => ...)`, where the mapper's first
 * parameter is always `undefined` and exists only to reach the second. Every caller then names the
 * placeholder, and the tree had spelled it four ways. Here the callback takes the index alone.
 *
 * The length follows `Array.from`: a fraction rounds down, a negative length or `NaN` gives an empty
 * array, and `Infinity` throws a `RangeError` rather than trying to allocate.
 *
 * @example
 * arrayFromLength(3, (index) => index * 2) // Returns [0, 2, 4]
 * arrayFromLength(0, (index) => index) // Returns []
 */
export function arrayFromLength<T>(length: number, elementAtIndex: (index: number) => T): T[] {
    return Array.from({ length }, function(element: unknown, index: number) {
        return elementAtIndex(index);
    });
}

/**
 * Splits an array into consecutive chunks of at most `size` elements, in order. Every chunk but
 * the last holds exactly `size`; the last holds what remains. An empty array gives no chunks.
 *
 * For work with a cap per call, such as `SQLite`'s limit on bound parameters, where a long list
 * goes through one slice at a time. Each chunk is a plain mutable array, so it passes to whatever
 * takes `T[]`.
 *
 * A size that isn't a whole number of at least one is the caller's defect and throws a
 * `RangeError`, since no chunking honours it.
 *
 * @example
 * arrayChunk([1, 2, 3, 4, 5], 2) // Returns [[1, 2], [3, 4], [5]]
 * arrayChunk([], 3) // Returns []
 */
export function arrayChunk<T>(array: readonly T[], size: number): T[][] {
    if(!Number.isInteger(size) || size < 1) {
        throw new RangeError(`Chunk size must be a whole number of at least one, got ${size}.`);
    }

    const chunks: T[][] = [];
    for(let chunkStart = 0; chunkStart < array.length; chunkStart += size) {
        chunks.push(array.slice(chunkStart, chunkStart + size));
    }

    return chunks;
}

/**
 * Groups an array's elements by the key each one gives, into a map from key to the elements that
 * gave it. Keys keep the order they were first seen in, and each group keeps the order of the input.
 * Keys compare the way a `Map`'s do, so two objects are the same key only when they are the same
 * object.
 *
 * The platform's `Map.groupBy` does the same work but types each group as a plain array, so a
 * caller reading a group's first element has to prove it is there. A group only exists because an
 * element landed in it, so here each group is a `NonEmptyArrayType` and its first element reads
 * without a check.
 *
 * @example
 * arrayGroupBy(['apple', 'avocado', 'banana'], (word) => word[0])
 * // Returns Map { "a" => ["apple", "avocado"], "b" => ["banana"] }
 */
export function arrayGroupBy<T, K>(array: readonly T[], keyOfElement: (element: T) => K): Map<K, NonEmptyArrayType<T>> {
    const groups = new Map<K, [T, ...T[]]>();
    for(const element of array) {
        const key = keyOfElement(element);
        const group = groups.get(key);
        if(group) {
            group.push(element);
        }
        else {
            groups.set(key, [element]);
        }
    }

    return groups;
}

function getRandom<T>(array: readonly T[]): T;
function getRandom<T>(array: readonly T[], strict: boolean): T | undefined;
function getRandom<T>(array: readonly T[], strict = true): T | undefined {
    if(array.length === 0) {
        if(strict) {
            throw new Error('Array cannot be empty when requiring a random element.');
        }
        else {
            return undefined; // Return undefined if strict is false
        }
    }
    if(array.length === 1) {
        return array[0];
    }
    // From the random in effect (see Random.ts), so a test's seed picks the same element again.
    const randomIndex = Math.floor(Random.fraction() * array.length);
    return array[randomIndex];
}

/**
 * Gets a random element from the array.
 *
 * If the array is empty then it returns undefined.
 */
export function arrayGetRandom<T>(array: readonly T[]): T | undefined {
    return getRandom(array, false);
}

/**
 * Gets a random element from the array.
 *
 * If the array is empty then it throws an error.
 */
export function arrayRequireRandom<T>(array: readonly T[]): T {
    return getRandom(array);
}

/**
 * An array guaranteed by the type system to hold at least one element.
 *
 * Useful for options a caller must populate: `resolvers: NonEmptyArrayType<T>`
 * makes an empty literal a compile error rather than a runtime check.
 */
export type NonEmptyArrayType<T> = readonly [T, ...T[]] | [T, ...T[]];
