/*
 * These fixtures stay enums because they are the subject, not the style. `isEnumLike` exists to
 * recognise a TypeScript enum at runtime, so a suite that converted its enums away would be
 * asserting against object literals and proving nothing about the function under test.
 */
// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import type { EnumLikeType, NestedEnumLikeType } from '@nexus/source/types/EnumLike';
import { isEnumLike } from '@nexus/source/types/EnumLike';
import { isObjectRecord } from '@nexus/source/validation/Guard';

// Test enums and enum-like objects
// eslint-disable-next-line nexus/consistency-no-enum -- EnumLike exists to describe a real enum, so the fixtures have to be ones.
enum TestEnum {
    VALUE1 = 'value1',
    VALUE2 = 'value2',
    VALUE3 = 'value3',
}

// eslint-disable-next-line nexus/consistency-no-enum -- EnumLike exists to describe a real enum, so the fixtures have to be ones.
enum NumericEnum {
    FIRST = 1,
    SECOND = 2,
    THIRD = 3,
}

const testEnumLike = {
    OPTION_A: 'optionA',
    OPTION_B: 'optionB',
    OPTION_C: 'optionC',
} as const;

const NumericEnumLike = {
    ONE: 1,
    TWO: 2,
    THREE: 3,
} as const;

// Test classes for non-enum testing
class TestClass {
    constructor(public value: string) {}
}

Test.group('EnumLike', function() {
    Test.group('Type Definitions', function() {
        Test.group('EnumLike type', function() {
            Test.case('accepts string enum-like objects', function() {
                const stringEnumLike: EnumLikeType<string> = {
                    KEY1: 'value1',
                    KEY2: 'value2',
                    KEY3: 'value3',
                };

                Assert.equal(stringEnumLike.KEY1, 'value1');
                Assert.equal(stringEnumLike.KEY2, 'value2');
                Assert.equal(stringEnumLike.KEY3, 'value3');
            });

            Test.case('accepts number enum-like objects', function() {
                const numberEnumLike: EnumLikeType<number> = {
                    FIRST: 1,
                    SECOND: 2,
                    THIRD: 3,
                };

                Assert.equal(numberEnumLike.FIRST, 1);
                Assert.equal(numberEnumLike.SECOND, 2);
                Assert.equal(numberEnumLike.THIRD, 3);
            });

            Test.case('accepts mixed string/number enum-like objects', function() {
                const mixedEnumLike: EnumLikeType<string | number> = {
                    STRING_KEY: 'stringValue',
                    NUMBER_KEY: 42,
                    ANOTHER_STRING: 'anotherValue',
                };

                Assert.equal(mixedEnumLike.STRING_KEY, 'stringValue');
                Assert.equal(mixedEnumLike.NUMBER_KEY, 42);
                Assert.equal(mixedEnumLike.ANOTHER_STRING, 'anotherValue');
            });

            Test.case('works with actual TypeScript enums', function() {
                const enumAsEnumLike: EnumLikeType<string> = TestEnum;
                Assert.equal(enumAsEnumLike.VALUE1, 'value1');
                Assert.equal(enumAsEnumLike.VALUE2, 'value2');
                Assert.equal(enumAsEnumLike.VALUE3, 'value3');
            });

            Test.case('works with numeric TypeScript enums', function() {
                const numericEnumAsEnumLike: EnumLikeType<string | number> = NumericEnum;
                Assert.equal(numericEnumAsEnumLike.FIRST, 1);
                Assert.equal(numericEnumAsEnumLike.SECOND, 2);
                Assert.equal(numericEnumAsEnumLike.THIRD, 3);
            });
        });

        Test.group('NestedEnumLike type', function() {
            Test.case('accepts single EnumLike objects', function() {
                const nestedEnum: NestedEnumLikeType = testEnumLike;
                Assert.equal(typeof nestedEnum, 'object');
                Assert.same(nestedEnum, testEnumLike);
            });

            Test.case('accepts arrays of EnumLike objects', function() {
                const nestedEnumArray: NestedEnumLikeType = [testEnumLike, NumericEnumLike];
                Assert.equal(Array.isArray(nestedEnumArray), true);
                Assert.count(nestedEnumArray, 2);
                Assert.same(nestedEnumArray[0], testEnumLike);
                Assert.same(nestedEnumArray[1], NumericEnumLike);
            });

            Test.case('accepts deeply nested arrays', function() {
                const deeplyNested: NestedEnumLikeType = [[[testEnumLike]], [NumericEnumLike]];
                Assert.equal(Array.isArray(deeplyNested), true);
                Assert.equal(Array.isArray(deeplyNested[0]), true);
                const firstLevel = Assert.exists(deeplyNested[0], 'The fixture nests a first level at index 0.');
                Assert.equal(Array.isArray((firstLevel as NestedEnumLikeType[])[0]), true);
            });

            Test.case('accepts mixed nesting levels', function() {
                const mixedNesting: NestedEnumLikeType = [testEnumLike, [NumericEnumLike], [[TestEnum]]];
                Assert.equal(Array.isArray(mixedNesting), true);
                Assert.count(mixedNesting, 3);
                Assert.equal(typeof mixedNesting[0], 'object');
                Assert.equal(Array.isArray(mixedNesting[1]), true);
                Assert.equal(Array.isArray(mixedNesting[2]), true);
            });
        });
    });

    Test.group('isEnumLike', function() {
        Test.group('returns true for enum-like objects', function() {
            Test.case('simple object literal', function() {
                const simpleObject = { KEY1: 'value1', KEY2: 'value2' };
                Assert.equal(isEnumLike(simpleObject), true);
            });

            Test.case('const assertions', function() {
                const constObject = { OPTION_A: 'a', OPTION_B: 'b' } as const;
                Assert.equal(isEnumLike(constObject), true);
            });

            Test.case('TypeScript string enums', function() {
                Assert.equal(isEnumLike(TestEnum), true);
            });

            Test.case('TypeScript numeric enums', function() {
                Assert.equal(isEnumLike(NumericEnum), true);
            });

            Test.case('empty objects', function() {
                const emptyObject = {};
                Assert.equal(isEnumLike(emptyObject), true);
            });

            Test.case('objects with string values', function() {
                const stringObject = {
                    RED: 'red',
                    GREEN: 'green',
                    BLUE: 'blue',
                };
                Assert.equal(isEnumLike(stringObject), true);
            });

            Test.case('objects with number values', function() {
                const numberObject = {
                    SMALL: 1,
                    MEDIUM: 2,
                    LARGE: 3,
                };
                Assert.equal(isEnumLike(numberObject), true);
            });

            Test.case('objects with mixed value types', function() {
                const mixedObject = {
                    STRING_VALUE: 'text',
                    NUMBER_VALUE: 42,
                    BOOLEAN_VALUE: true,
                };
                Assert.equal(isEnumLike(mixedObject), true);
            });

            Test.case('objects with symbol keys', function() {
                const symbolKey = Symbol('key');
                const objectWithSymbol = {
                    [symbolKey]: 'value',
                    NORMAL_KEY: 'normal',
                };
                Assert.equal(isEnumLike(objectWithSymbol), true);
            });

            Test.case('objects with computed property names', function() {
                const computedObject = {
                    [`PREFIX_SUFFIX`]: 'value',
                    NORMAL: 'normal',
                };
                Assert.equal(isEnumLike(computedObject), true);
            });
        });

        Test.group('returns false for non-enum-like values', function() {
            Test.case('null', function() {
                Assert.equal(isEnumLike(null), false);
            });

            Test.case('undefined', function() {
                Assert.equal(isEnumLike(undefined), false);
            });

            Test.case('primitive strings', function() {
                Assert.equal(isEnumLike('string'), false);
                Assert.equal(isEnumLike(''), false);
            });

            Test.case('primitive numbers', function() {
                Assert.equal(isEnumLike(42), false);
                Assert.equal(isEnumLike(0), false);
                Assert.equal(isEnumLike(NaN), false);
                Assert.equal(isEnumLike(Infinity), false);
            });

            Test.case('primitive booleans', function() {
                Assert.equal(isEnumLike(true), false);
                Assert.equal(isEnumLike(false), false);
            });

            Test.case('primitive bigints', function() {
                Assert.equal(isEnumLike(123n), false);
                Assert.equal(isEnumLike(0n), false);
            });

            Test.case('primitive symbols', function() {
                Assert.equal(isEnumLike(Symbol('test')), false);
                Assert.equal(isEnumLike(Symbol.iterator), false);
            });

            Test.case('constructor functions', function() {
                Assert.equal(isEnumLike(TestClass), false);
                Assert.equal(isEnumLike(String), false);
                Assert.equal(isEnumLike(Number), false);
                Assert.equal(isEnumLike(Object), false);
                Assert.equal(isEnumLike(Array), false);
            });

            Test.case('class instances', function() {
                const instance = new TestClass('test');
                Assert.equal(isEnumLike(instance), false);
            });

            Test.case('built-in constructor functions', function() {
                Assert.equal(isEnumLike(Date), false);
                Assert.equal(isEnumLike(RegExp), false);
                Assert.equal(isEnumLike(Error), false);
                Assert.equal(isEnumLike(Map), false);
                Assert.equal(isEnumLike(Set), false);
            });

            Test.case('functions', function() {
                const regularFunction = function() {
                    // Empty: only that it is a function is under test
                };
                // An expression body keeps this an arrow through the formatter; only that it is a
                // function is under test.
                const arrowFunction = () => undefined;
                Assert.equal(isEnumLike(regularFunction), false);
                Assert.equal(isEnumLike(arrowFunction), false);
            });

            Test.case('arrays', function() {
                Assert.equal(isEnumLike([]), false);
                Assert.equal(isEnumLike([1, 2, 3]), false);
                Assert.equal(isEnumLike(['a', 'b', 'c']), false);
            });

            Test.case('built-in objects with prototypes', function() {
                Assert.equal(isEnumLike(new Date(0)), false);
                Assert.equal(isEnumLike(/test/), false);
                Assert.equal(isEnumLike(new Error('test')), false);
                Assert.equal(isEnumLike(new Map()), false);
                Assert.equal(isEnumLike(new Set()), false);
            });
        });

        Test.group('edge cases', function() {
            Test.case('objects created with Object.create(null)', function() {
                const nullPrototypeObject: unknown = Object.create(null);
                Assert.true(isObjectRecord(nullPrototypeObject), 'Object.create(null) always returns an object');
                nullPrototypeObject.KEY = 'value';
                Assert.equal(isEnumLike(nullPrototypeObject), true);
            });

            Test.case('objects with null prototype but no properties', function() {
                const emptyNullPrototype: unknown = Object.create(null);
                Assert.equal(isEnumLike(emptyNullPrototype), true);
            });

            Test.case('objects with custom prototypes', function() {
                const customPrototype = { customMethod: noOperation };
                const objectWithCustomPrototype: unknown = Object.create(customPrototype);
                Assert.true(isObjectRecord(objectWithCustomPrototype), 'Object.create always returns an object');
                objectWithCustomPrototype.KEY = 'value';
                Assert.equal(isEnumLike(objectWithCustomPrototype), false);
            });

            Test.case('frozen objects', function() {
                const frozenObject = Object.freeze({ KEY: 'value' });
                Assert.equal(isEnumLike(frozenObject), true);
            });

            Test.case('sealed objects', function() {
                const sealedObject = Object.seal({ KEY: 'value' });
                Assert.equal(isEnumLike(sealedObject), true);
            });

            Test.case('objects with non-enumerable properties', function() {
                const object = {};
                Object.defineProperty(object, 'hiddenKey', {
                    value: 'hiddenValue',
                    enumerable: false,
                });
                Object.defineProperty(object, 'visibleKey', {
                    value: 'visibleValue',
                    enumerable: true,
                });
                Assert.equal(isEnumLike(object), true);
            });

            Test.case('objects with getters and setters', function() {
                const object = {
                    _value: 'internal',
                    get value() {
                        return this._value;
                    },
                    set value(value: string) {
                        this._value = value;
                    },
                };
                Assert.equal(isEnumLike(object), true);
            });

            Test.case('objects with only symbol properties', function() {
                const sym1 = Symbol('key1');
                const sym2 = Symbol('key2');
                const symbolOnlyObject = {
                    [sym1]: 'value1',
                    [sym2]: 'value2',
                };
                Assert.equal(isEnumLike(symbolOnlyObject), true);
            });
        });

        Test.group('prototype detection', function() {
            Test.case('detects prototype property on constructors', function() {
                // Constructors have a prototype property
                Assert.equal('prototype' in TestClass, true);
                Assert.equal('prototype' in String, true);
                Assert.equal('prototype' in Array, true);

                // These should all return false for isEnumLike
                Assert.equal(isEnumLike(TestClass), false);
                Assert.equal(isEnumLike(String), false);
                Assert.equal(isEnumLike(Array), false);
            });

            Test.case("doesn't detect prototype on regular objects", function() {
                const regularObject = { key: 'value' };
                const enumObject = TestEnum;

                // Regular objects don't have a 'prototype' property
                Assert.equal('prototype' in regularObject, false);
                Assert.equal('prototype' in enumObject, false);

                // These should return true for isEnumLike
                Assert.equal(isEnumLike(regularObject), true);
                Assert.equal(isEnumLike(enumObject), true);
            });

            Test.case('handles objects with manually added prototype property', function() {
                const objectWithPrototypeProperty = {
                    prototype: 'not a real prototype',
                    KEY: 'value',
                };

                // This object has a 'prototype' property, so should return false
                Assert.equal('prototype' in objectWithPrototypeProperty, true);
                Assert.equal(isEnumLike(objectWithPrototypeProperty), false);
            });
        });

        Test.group('TypeScript enum compatibility', function() {
            Test.case('works with reverse-mapped numeric enums', function() {
                // eslint-disable-next-line nexus/consistency-no-enum -- EnumLike exists to describe a real enum, so the fixtures have to be ones.
                enum AutoNumericEnum {
                    FIRST, // 0
                    SECOND, // 1
                    THIRD, // 2
                }

                // TypeScript numeric enums create reverse mappings
                Assert.equal(isEnumLike(AutoNumericEnum), true);
                Assert.equal(AutoNumericEnum.FIRST, 0);
                Assert.equal(AutoNumericEnum[0], 'FIRST');
            });

            Test.case('works with string enums without reverse mapping', function() {
                // eslint-disable-next-line nexus/consistency-no-enum -- EnumLike exists to describe a real enum, so the fixtures have to be ones.
                enum StringEnum {
                    RED = 'red',
                    GREEN = 'green',
                    BLUE = 'blue',
                }

                Assert.equal(isEnumLike(StringEnum), true);
                Assert.equal(StringEnum.RED, 'red');
                // String enums don't have reverse mapping
                Assert.equal((StringEnum as Record<string, unknown>).red, undefined);
            });

            Test.case('works with heterogeneous enums', function() {
                // Exactly the object TypeScript compiles a mixed enum to: the string member has no
                // reverse mapping and each numeric member does. Written out rather than declared,
                // because a mixed enum is what no-mixed-enums forbids, and isEnumLike only ever
                // sees this runtime object
                const heterogeneousEnum = {
                    STRING_VALUE: 'string',
                    NUMERIC_VALUE: 42,
                    42: 'NUMERIC_VALUE',
                    BOOLEAN_VALUE: 1,
                    1: 'BOOLEAN_VALUE',
                };

                Assert.equal(isEnumLike(heterogeneousEnum), true);
                Assert.equal(heterogeneousEnum.STRING_VALUE, 'string');
                Assert.equal(heterogeneousEnum.NUMERIC_VALUE, 42);
                Assert.equal(heterogeneousEnum.BOOLEAN_VALUE, 1);
            });

            Test.case('works with computed enum values', function() {
                // eslint-disable-next-line nexus/consistency-no-enum -- EnumLike exists to describe a real enum, so the fixtures have to be ones.
                enum ComputedEnum {
                    A = 1,
                    B = A * 2,
                    C = B + A,
                }

                Assert.equal(isEnumLike(ComputedEnum), true);
                Assert.equal(ComputedEnum.A, 1);
                Assert.equal(ComputedEnum.B, 2);
                Assert.equal(ComputedEnum.C, 3);
            });
        });
    });

    Test.group('Integration tests', function() {
        Test.case('works with type guards in practical scenarios', function() {
            const values = [
                TestEnum,
                testEnumLike,
                { CUSTOM: 'custom' },
                'not an enum',
                42,
                TestClass,
                new TestClass('test'),
                [],
                null,
                undefined,
            ];

            const enumLikeValues = values.filter(isEnumLike);

            Assert.count(enumLikeValues, 3);
            Assert.contains(enumLikeValues, TestEnum);
            Assert.contains(enumLikeValues, testEnumLike);
            Assert.contains(enumLikeValues, { CUSTOM: 'custom' });
        });

        Test.case('preserves type information after type guard', function() {
            function processIfEnumLike(value: unknown): string[] {
                if(isEnumLike(value)) {
                    // TypeScript should know value is EnumLike here
                    return Object.keys(value);
                }
                return [];
            }

            Assert.equal(processIfEnumLike(TestEnum), ['VALUE1', 'VALUE2', 'VALUE3']);
            Assert.equal(processIfEnumLike(testEnumLike), ['OPTION_A', 'OPTION_B', 'OPTION_C']);
            Assert.equal(processIfEnumLike('not enum'), []);
            Assert.equal(processIfEnumLike(42), []);
        });

        Test.case('works with generic functions', function() {
            function getEnumKeys(enumLike: EnumLikeType): string[] {
                return Object.keys(enumLike);
            }

            const stringKeys = getEnumKeys(TestEnum);
            const numberKeys = getEnumKeys(NumericEnum);
            const objectKeys = getEnumKeys(testEnumLike);

            Assert.equal(stringKeys, ['VALUE1', 'VALUE2', 'VALUE3']);
            Assert.equal(numberKeys, ['1', '2', '3', 'FIRST', 'SECOND', 'THIRD']);
            Assert.equal(objectKeys, ['OPTION_A', 'OPTION_B', 'OPTION_C']);
        });

        Test.case('works with nested enum-like structures', function() {
            const nestedStructure: NestedEnumLikeType = [TestEnum, [testEnumLike, NumericEnum], [[{ DEEP: 'deep' }]]];

            Assert.equal(Array.isArray(nestedStructure), true);
            Assert.equal(isEnumLike(nestedStructure[0]), true);
            Assert.equal(Array.isArray(nestedStructure[1]), true);
            const secondEntry = Assert.exists(nestedStructure[1], 'The fixture nests a list at index 1.');
            Assert.equal(isEnumLike((secondEntry as NestedEnumLikeType[])[0]), true);
            Assert.equal(isEnumLike((secondEntry as NestedEnumLikeType[])[1]), true);
        });
    });
});
