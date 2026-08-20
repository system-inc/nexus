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
export function getNearestIndex<T>(array: ReadonlyArray<T>, index: number): T | undefined {
    return array[Math.max(0, Math.min(array.length - 1, Math.floor(index)))];
}

/**
 * Moves the element at `fromIndex` to `toIndex`, returning a new array rather than mutating the input.
 *
 * A move rather than a true swap, despite the name: the elements between the two indices shift by one
 * to close the gap, which is what a drag-to-reorder expects. The element at `toIndex` is not sent back
 * to `fromIndex`.
 *
 * @example
 * swapArrayElements(['a', 'b', 'c'], 0, 2) // Returns ["b", "c", "a"]
 */
export function swapArrayElements<T>(array: T[], fromIndex: number, toIndex: number) {
    const arrayClone = array.slice();
    const data = arrayClone[fromIndex];

    // Lift the element out, then reinsert it at the destination so the elements between shift to close
    // the gap
    arrayClone.splice(fromIndex, 1);
    arrayClone.splice(toIndex, 0, data as T);

    return arrayClone;
}

/*
 * The rest of what a caller reaching for an array wants: dropping absent entries, picking one
 * at random, and the type that promises there is at least one to pick.
 */

// Returns a new array with all null and undefined values removed.
export function arrayCompact<T>(array: ReadonlyArray<T | null | undefined>): T[] {
    return array.filter((item): item is T => item !== null && item !== undefined);
}

/**
 * Gets a random element from the array.
 *
 * If the array is empty then it returns undefined.
 */
export function arrayGetRandom<T>(array: ReadonlyArray<T>): T | undefined {
    return getRandom(array, false);
}

/**
 * Gets a random element from the array.
 *
 * If the array is empty then it throws an error.
 */
export function arrayRequireRandom<T>(array: ReadonlyArray<T>): T {
    return getRandom(array);
}

function getRandom<T>(array: ReadonlyArray<T>): T;
function getRandom<T>(array: ReadonlyArray<T>, strict: boolean): T | undefined;
function getRandom<T>(array: ReadonlyArray<T>, strict: boolean = true): T | undefined {
    if(array.length === 0) {
        if(strict) {
            throw new Error('Array cannot be empty when requiring a random element.');
        }
        else {
            return; // Return undefined if strict is false
        }
    }
    if(array.length === 1) {
        return array[0];
    }
    const randomIndex = Math.floor(Math.random() * array.length);
    return array[randomIndex];
}

/**
 * An array guaranteed by the type system to hold at least one element.
 *
 * Useful for options a caller must populate — `resolvers: NonEmptyArray<T>`
 * makes an empty literal a compile error rather than a runtime check.
 */
export type NonEmptyArrayType<T> = readonly [T, ...T[]] | [T, ...T[]];
