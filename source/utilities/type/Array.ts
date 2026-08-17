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
