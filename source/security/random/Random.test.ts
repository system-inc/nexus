// Dependencies - Nexus
import { arrayGetRandom, arrayRequireRandom } from '@nexus/source/collections/Array';

describe('arrayGetRandom', function() {
    test('should return undefined for empty array', function() {
        const result = arrayGetRandom([]);
        expect(result).toBeUndefined();
    });

    test('should return the single element for single-element array', function() {
        const result = arrayGetRandom(['only']);
        expect(result).toBe('only');
    });

    test('should return an element from the array', function() {
        const array = [1, 2, 3, 4, 5];
        const result = arrayGetRandom(array);
        expect(array).toContain(result);
    });

    test('should work with different data types', function() {
        const stringArray = ['a', 'b', 'c'];
        const stringResult = arrayGetRandom(stringArray);
        expect(stringArray).toContain(stringResult);

        const numberArray = [10, 20, 30];
        const numberResult = arrayGetRandom(numberArray);
        expect(numberArray).toContain(numberResult);

        const objectArray = [{ id: 1 }, { id: 2 }];
        const objectResult = arrayGetRandom(objectArray);
        expect(objectArray).toContain(objectResult);
    });

    test('should work with readonly arrays', function() {
        const readonlyArray: ReadonlyArray<string> = ['x', 'y', 'z'];
        const result = arrayGetRandom(readonlyArray);
        expect(readonlyArray).toContain(result);
    });

    test('should return different values over multiple calls (probabilistic)', function() {
        const array = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        const results = new Set();

        for(let attempt = 0; attempt < 50; attempt++) {
            results.add(arrayGetRandom(array));
        }

        expect(results.size).toBeGreaterThan(1);
    });

    test('should handle array with duplicate values', function() {
        const array = [1, 1, 1, 2, 2];
        const result = arrayGetRandom(array);
        expect([1, 2]).toContain(result);
    });
});

describe('arrayRequireRandom', function() {
    test('should throw error for empty array', function() {
        expect(() => arrayRequireRandom([])).toThrow('Array cannot be empty when requiring a random element.');
    });

    test('should return the single element for single-element array', function() {
        const result = arrayRequireRandom(['only']);
        expect(result).toBe('only');
    });

    test('should return an element from the array', function() {
        const array = [1, 2, 3, 4, 5];
        const result = arrayRequireRandom(array);
        expect(array).toContain(result);
    });

    test('should work with different data types', function() {
        const stringArray = ['a', 'b', 'c'];
        const stringResult = arrayRequireRandom(stringArray);
        expect(stringArray).toContain(stringResult);

        const numberArray = [10, 20, 30];
        const numberResult = arrayRequireRandom(numberArray);
        expect(numberArray).toContain(numberResult);

        const objectArray = [{ id: 1 }, { id: 2 }];
        const objectResult = arrayRequireRandom(objectArray);
        expect(objectArray).toContain(objectResult);
    });

    test('should work with readonly arrays', function() {
        const readonlyArray: ReadonlyArray<string> = ['x', 'y', 'z'];
        const result = arrayRequireRandom(readonlyArray);
        expect(readonlyArray).toContain(result);
    });

    test('should return different values over multiple calls (probabilistic)', function() {
        const array = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        const results = new Set();

        for(let attempt = 0; attempt < 50; attempt++) {
            results.add(arrayRequireRandom(array));
        }

        expect(results.size).toBeGreaterThan(1);
    });

    test('should handle array with duplicate values', function() {
        const array = [1, 1, 1, 2, 2];
        const result = arrayRequireRandom(array);
        expect([1, 2]).toContain(result);
    });

    test('should never return undefined', function() {
        const array = [1, 2, 3];
        for(let attempt = 0; attempt < 10; attempt++) {
            const result = arrayRequireRandom(array);
            expect(result).toBeDefined();
        }
    });
});
