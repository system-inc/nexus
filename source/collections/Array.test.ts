// Dependencies - Nexus
import {
    arrayCompact,
    arrayFromLength,
    arrayGetRandom,
    arrayRequireRandom,
    swapArrayElements,
} from '@nexus/source/collections/Array';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('swapArrayElements', function() {
    Test.case('moves the element and shifts the ones between to close the gap', function() {
        Assert.equal(swapArrayElements(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
        Assert.equal(swapArrayElements(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
    });

    Test.case('returns a copy rather than mutating the input', function() {
        const input = ['a', 'b', 'c'];
        swapArrayElements(input, 0, 2);
        Assert.equal(input, ['a', 'b', 'c']);
    });

    Test.case('inserts no undefined when fromIndex is past the end', function() {
        const result = swapArrayElements(['a', 'b', 'c'], 5, 0);
        Assert.equal(result, ['a', 'b', 'c']);
        Assert.count(result, 3);
    });
});

Test.group('arrayCompact test', function() {
    Test.case('removes null values from array', function() {
        const input = [1, null, 2, 3, null];
        const result = arrayCompact(input);
        Assert.equal(result, [1, 2, 3]);
    });

    Test.case('removes undefined values from array', function() {
        const input = [1, undefined, 2, 3, undefined];
        const result = arrayCompact(input);
        Assert.equal(result, [1, 2, 3]);
    });

    Test.case('removes both null and undefined values', function() {
        const input = [1, null, 2, undefined, 3, null, undefined];
        const result = arrayCompact(input);
        Assert.equal(result, [1, 2, 3]);
    });

    Test.case('preserves zero values', function() {
        const input = [0, null, undefined];
        const result = arrayCompact(input);
        Assert.equal(result, [0]);
    });

    Test.case('preserves false values', function() {
        const input = [false, null, undefined, true];
        const result = arrayCompact(input);
        Assert.equal(result, [false, true]);
    });

    Test.case('preserves empty strings', function() {
        const input = ['', null, undefined, 'hello'];
        const result = arrayCompact(input);
        Assert.equal(result, ['', 'hello']);
    });

    Test.case('handles empty array', function() {
        const input: (string | null | undefined)[] = [];
        const result = arrayCompact(input);
        Assert.equal(result, []);
    });

    Test.case('handles array with only null values', function() {
        const input = [null, null, null];
        const result = arrayCompact(input);
        Assert.equal(result, []);
    });

    Test.case('handles array with only undefined values', function() {
        const input = [undefined, undefined, undefined];
        const result = arrayCompact(input);
        Assert.equal(result, []);
    });

    Test.case('handles array with no null or undefined values', function() {
        const input = [1, 2, 3, 'hello', true];
        const result = arrayCompact(input);
        Assert.equal(result, [1, 2, 3, 'hello', true]);
    });

    Test.case('works with readonly arrays', function() {
        const input: readonly (string | null | undefined)[] = ['a', null, 'b', undefined, 'c'];
        const result = arrayCompact(input);
        Assert.equal(result, ['a', 'b', 'c']);
    });

    Test.case('handles complex objects', function() {
        const obj1 = { id: 1, name: 'test' };
        const obj2 = { id: 2, name: 'test2' };
        const input = [obj1, null, obj2, undefined];
        const result = arrayCompact(input);
        Assert.equal(result, [obj1, obj2]);
    });

    Test.case('maintains type safety', function() {
        const input: (number | null | undefined)[] = [1, null, 2, undefined, 3];
        const result = arrayCompact(input);
        Assert.equal(result, [1, 2, 3]);
        Assert.equal(typeof result[0], 'number');
    });
});

Test.group('arrayFromLength', function() {
    Test.case('builds one element per index, in order', function() {
        Assert.equal(
            arrayFromLength(4, (index) => index * 10),
            [0, 10, 20, 30],
        );
    });

    Test.case('passes only the index to the callback', function() {
        const received: unknown[][] = [];
        arrayFromLength(2, function(...callbackArguments: unknown[]) {
            received.push(callbackArguments);
            return null;
        });

        Assert.equal(received, [[0], [1]]);
    });

    Test.case('returns an empty array for a length of zero', function() {
        Assert.equal(
            arrayFromLength(0, (index) => index),
            [],
        );
    });

    Test.case('rounds a fractional length down, the way Array.from does', function() {
        Assert.equal(
            arrayFromLength(2.7, (index) => index),
            [0, 1],
        );
    });

    Test.case('returns an empty array for a negative length or NaN', function() {
        Assert.equal(
            arrayFromLength(-3, (index) => index),
            [],
        );
        Assert.equal(
            arrayFromLength(Number.NaN, (index) => index),
            [],
        );
    });

    Test.case('throws a RangeError for an infinite length', function() {
        Assert.throws(
            function() {
                return arrayFromLength(Number.POSITIVE_INFINITY, (index) => index);
            },
            { name: 'RangeError' },
        );
    });
});

Test.group('arrayGetRandom', function() {
    Test.case('returns undefined for empty array', function() {
        const result = arrayGetRandom([]);
        Assert.missing(result);
    });

    Test.case('returns the single element for single-element array', function() {
        const result = arrayGetRandom(['only']);
        Assert.equal(result, 'only');
    });

    Test.case('returns an element from the array', function() {
        const array = [1, 2, 3, 4, 5];
        const result = arrayGetRandom(array);
        Assert.contains(array, result);
    });

    Test.case('works with different data types', function() {
        const stringArray = ['a', 'b', 'c'];
        const stringResult = arrayGetRandom(stringArray);
        Assert.contains(stringArray, stringResult);

        const numberArray = [10, 20, 30];
        const numberResult = arrayGetRandom(numberArray);
        Assert.contains(numberArray, numberResult);

        const objectArray = [{ id: 1 }, { id: 2 }];
        const objectResult = arrayGetRandom(objectArray);
        Assert.contains(objectArray, objectResult);
    });

    Test.case('works with readonly arrays', function() {
        const readonlyArray: readonly string[] = ['x', 'y', 'z'];
        const result = arrayGetRandom(readonlyArray);
        Assert.contains(readonlyArray, result);
    });

    Test.case('returns different values over multiple calls (probabilistic)', function() {
        const array = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        const results = new Set();

        for(let attempt = 0; attempt < 50; attempt++) {
            results.add(arrayGetRandom(array));
        }

        Assert.true(results.size > 1);
    });

    Test.case('handles array with duplicate values', function() {
        const array = [1, 1, 1, 2, 2];
        const result = arrayGetRandom(array);
        Assert.contains([1, 2], result);
    });
});

Test.group('arrayRequireRandom', function() {
    Test.case('throws error for empty array', function() {
        Assert.throws(() => arrayRequireRandom([]), {
            message: /Array cannot be empty when requiring a random element\./u,
        });
    });

    Test.case('returns the single element for single-element array', function() {
        const result = arrayRequireRandom(['only']);
        Assert.equal(result, 'only');
    });

    Test.case('returns an element from the array', function() {
        const array = [1, 2, 3, 4, 5];
        const result = arrayRequireRandom(array);
        Assert.contains(array, result);
    });

    Test.case('works with different data types', function() {
        const stringArray = ['a', 'b', 'c'];
        const stringResult = arrayRequireRandom(stringArray);
        Assert.contains(stringArray, stringResult);

        const numberArray = [10, 20, 30];
        const numberResult = arrayRequireRandom(numberArray);
        Assert.contains(numberArray, numberResult);

        const objectArray = [{ id: 1 }, { id: 2 }];
        const objectResult = arrayRequireRandom(objectArray);
        Assert.contains(objectArray, objectResult);
    });

    Test.case('works with readonly arrays', function() {
        const readonlyArray: readonly string[] = ['x', 'y', 'z'];
        const result = arrayRequireRandom(readonlyArray);
        Assert.contains(readonlyArray, result);
    });

    Test.case('returns different values over multiple calls (probabilistic)', function() {
        const array = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
        const results = new Set();

        for(let attempt = 0; attempt < 50; attempt++) {
            results.add(arrayRequireRandom(array));
        }

        Assert.true(results.size > 1);
    });

    Test.case('handles array with duplicate values', function() {
        const array = [1, 1, 1, 2, 2];
        const result = arrayRequireRandom(array);
        Assert.contains([1, 2], result);
    });

    Test.case('never returns undefined', function() {
        const array = [1, 2, 3];
        for(let attempt = 0; attempt < 10; attempt++) {
            const result = arrayRequireRandom(array);
            Assert.notEqual(result, undefined);
        }
    });
});
