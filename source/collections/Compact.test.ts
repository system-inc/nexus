// Dependencies - Nexus
import { arrayCompact } from '@nexus/source/collections/Array';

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
        const input: ReadonlyArray<string | null | undefined> = ['a', null, 'b', undefined, 'c'];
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
