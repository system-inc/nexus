// Dependencies - Nexus
import { swapArrayElements, arrayCompact, arrayFromLength } from '@nexus/source/collections/Array';

describe('swapArrayElements', function() {
    test('should move the element and shift the ones between to close the gap', function() {
        expect(swapArrayElements(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
        expect(swapArrayElements(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
    });

    test('should return a copy rather than mutating the input', function() {
        const input = ['a', 'b', 'c'];
        swapArrayElements(input, 0, 2);
        expect(input).toEqual(['a', 'b', 'c']);
    });

    test('should insert no undefined when fromIndex is past the end', function() {
        const result = swapArrayElements(['a', 'b', 'c'], 5, 0);
        expect(result).toEqual(['a', 'b', 'c']);
        expect(result).toHaveLength(3);
    });
});

describe('arrayCompact test', function() {
    test('should remove null values from array', function() {
        const input = [1, null, 2, 3, null];
        const result = arrayCompact(input);
        expect(result).toEqual([1, 2, 3]);
    });

    test('should remove undefined values from array', function() {
        const input = [1, undefined, 2, 3, undefined];
        const result = arrayCompact(input);
        expect(result).toEqual([1, 2, 3]);
    });

    test('should remove both null and undefined values', function() {
        const input = [1, null, 2, undefined, 3, null, undefined];
        const result = arrayCompact(input);
        expect(result).toEqual([1, 2, 3]);
    });

    test('should preserve zero values', function() {
        const input = [0, null, undefined];
        const result = arrayCompact(input);
        expect(result).toEqual([0]);
    });

    test('should preserve false values', function() {
        const input = [false, null, undefined, true];
        const result = arrayCompact(input);
        expect(result).toEqual([false, true]);
    });

    test('should preserve empty strings', function() {
        const input = ['', null, undefined, 'hello'];
        const result = arrayCompact(input);
        expect(result).toEqual(['', 'hello']);
    });

    test('should handle empty array', function() {
        const input: (string | null | undefined)[] = [];
        const result = arrayCompact(input);
        expect(result).toEqual([]);
    });

    test('should handle array with only null values', function() {
        const input = [null, null, null];
        const result = arrayCompact(input);
        expect(result).toEqual([]);
    });

    test('should handle array with only undefined values', function() {
        const input = [undefined, undefined, undefined];
        const result = arrayCompact(input);
        expect(result).toEqual([]);
    });

    test('should handle array with no null or undefined values', function() {
        const input = [1, 2, 3, 'hello', true];
        const result = arrayCompact(input);
        expect(result).toEqual([1, 2, 3, 'hello', true]);
    });

    test('should work with readonly arrays', function() {
        const input: readonly (string | null | undefined)[] = ['a', null, 'b', undefined, 'c'];
        const result = arrayCompact(input);
        expect(result).toEqual(['a', 'b', 'c']);
    });

    test('should handle complex objects', function() {
        const obj1 = { id: 1, name: 'test' };
        const obj2 = { id: 2, name: 'test2' };
        const input = [obj1, null, obj2, undefined];
        const result = arrayCompact(input);
        expect(result).toEqual([obj1, obj2]);
    });

    test('should maintain type safety', function() {
        const input: (number | null | undefined)[] = [1, null, 2, undefined, 3];
        const result = arrayCompact(input);
        expect(result).toEqual([1, 2, 3]);
        expect(typeof result[0]).toBe('number');
    });
});

describe('arrayFromLength', function() {
    test('should build one element per index, in order', function() {
        expect(arrayFromLength(4, (index) => index * 10)).toEqual([0, 10, 20, 30]);
    });

    test('should pass only the index to the callback', function() {
        const received: unknown[][] = [];
        arrayFromLength(2, function(...callbackArguments: unknown[]) {
            received.push(callbackArguments);
            return null;
        });

        expect(received).toEqual([[0], [1]]);
    });

    test('should return an empty array for a length of zero', function() {
        expect(arrayFromLength(0, (index) => index)).toEqual([]);
    });

    test('should round a fractional length down, the way Array.from does', function() {
        expect(arrayFromLength(2.7, (index) => index)).toEqual([0, 1]);
    });

    test('should return an empty array for a negative length or NaN', function() {
        expect(arrayFromLength(-3, (index) => index)).toEqual([]);
        expect(arrayFromLength(Number.NaN, (index) => index)).toEqual([]);
    });

    test('should throw a RangeError for an infinite length', function() {
        expect(function() {
            return arrayFromLength(Number.POSITIVE_INFINITY, (index) => index);
        }).toThrow(RangeError);
    });
});
