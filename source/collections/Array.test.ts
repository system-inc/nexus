// Dependencies - Nexus
import {
    arrayChunk,
    arrayCompact,
    arrayFromLength,
    arrayGetRandom,
    arrayGroupBy,
    arrayRequireRandom,
    swapArrayElements,
} from '@nexus/source/collections/Array';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import {
    builtinImportsReachedFrom,
    builtinImportText,
    reasonsByPath,
} from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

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

Test.group('arrayChunk', function() {
    Test.table(
        'splits into consecutive chunks of at most the size',
        [
            {
                name: 'a length the size divides',
                array: [1, 2, 3, 4],
                size: 2,
                expected: [
                    [1, 2],
                    [3, 4],
                ],
            },
            { name: 'a length with a remainder', array: [1, 2, 3, 4, 5], size: 2, expected: [[1, 2], [3, 4], [5]] },
            { name: 'a size of one', array: [1, 2, 3], size: 1, expected: [[1], [2], [3]] },
            { name: 'a size equal to the length', array: [1, 2, 3], size: 3, expected: [[1, 2, 3]] },
            { name: 'a size past the length', array: [1, 2, 3], size: 100, expected: [[1, 2, 3]] },
            { name: 'an empty array', array: [], size: 3, expected: [] },
        ],
        function(testContext, row) {
            Assert.equal(arrayChunk(row.array, row.size), row.expected);
        },
    );

    Test.case('leaves the input as it was', function() {
        const input = [1, 2, 3, 4, 5];
        arrayChunk(input, 2);
        Assert.equal(input, [1, 2, 3, 4, 5]);
    });

    Test.case('gives chunks the caller may change without changing the input', function() {
        const input: readonly number[] = [1, 2, 3];
        const chunks = arrayChunk(input, 2);
        chunks[0]?.push(99);
        Assert.equal(input, [1, 2, 3]);
    });

    Test.table(
        'throws a RangeError for a size that is not a whole number of at least one',
        [
            { name: 'zero', size: 0 },
            { name: 'a negative size', size: -2 },
            { name: 'a fractional size', size: 1.5 },
            { name: 'NaN', size: Number.NaN },
            { name: 'Infinity', size: Number.POSITIVE_INFINITY },
        ],
        function(testContext, row) {
            Assert.throws(
                function() {
                    return arrayChunk([1, 2, 3], row.size);
                },
                { name: 'RangeError', message: /Chunk size must be a whole number of at least one/u },
            );
        },
    );

    Test.case('throws for a bad size even when the array is empty', function() {
        Assert.throws(
            function() {
                return arrayChunk([], 0);
            },
            { name: 'RangeError' },
        );
    });
});

Test.group('arrayGroupBy', function() {
    Test.case('groups elements by their key, keys in first-seen order and groups in input order', function() {
        const groups = arrayGroupBy(['banana', 'apple', 'blueberry', 'avocado', 'cherry'], function(word) {
            return word.charAt(0);
        });

        Assert.equal(
            [...groups],
            [
                ['b', ['banana', 'blueberry']],
                ['a', ['apple', 'avocado']],
                ['c', ['cherry']],
            ],
        );
    });

    Test.case('gives an empty map for an empty array', function() {
        const groups = arrayGroupBy([] as readonly number[], function(number) {
            return number % 2;
        });

        Assert.equal(groups.size, 0);
    });

    Test.case('reads the first element of a group without a check, since every group holds one', function() {
        const rows = [
            { metricType: 'Steps', value: 10 },
            { metricType: 'HeartRate', value: 60 },
            { metricType: 'Steps', value: 20 },
        ];
        const groups = arrayGroupBy(rows, function(row) {
            return row.metricType;
        });

        const firstValues: number[] = [];
        for(const [, group] of groups) {
            // The type holds the first element, so this needs no narrowing.
            const [firstRow] = group;
            firstValues.push(firstRow.value);
        }

        Assert.equal(firstValues, [10, 60]);
    });

    Test.case('keys by any value, comparing them the way a Map does', function() {
        const shared = { id: 1 };
        const lookalike = { id: 1 };
        const groups = arrayGroupBy([shared, lookalike, shared], function(element) {
            return element;
        });

        Assert.equal(groups.size, 2);
        Assert.equal(groups.get(shared)?.length, 2);
        Assert.equal(groups.get(lookalike)?.length, 1);
    });

    Test.case('groups NaN keys together, the way a Map does', function() {
        const groups = arrayGroupBy([1, 2, 3], function() {
            return Number.NaN;
        });

        Assert.equal([...groups], [[Number.NaN, [1, 2, 3]]]);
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

/*
 * Array.ts reaches the environment through Random.ts, so it may reach what the environment's own list allows: the one
 * lookup of AsyncLocalStorage made only on a host that has it. Anything else would break a Worker lacking Node.
 */
Test.case(
    'loads no module built into Node but the ones the environment allows, so a Worker lacking Node loads it',
    function() {
        const allowed = reasonsByPath(
            requireSuccessOutcome(
                File.readText(Path.join(nexusRoot, 'source/environment/tests/EnvironmentNodeImports.json')),
            ).text,
            'source/environment/tests/EnvironmentNodeImports.json',
        );
        const unlisted = builtinImportsReachedFrom(nexusRoot, 'source/collections/Array.ts').filter(
            function(builtinImport) {
                return !allowed.has(builtinImport.module);
            },
        );

        Assert.empty(
            unlisted.map(builtinImportText),
            'Array.ts serves code where Node is not, so nothing it loads may load a module built into Node',
        );
    },
);
