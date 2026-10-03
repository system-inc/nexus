/*
 * These fixtures stay enums because they are the subject, not the style. `isEnumLike` exists to
 * recognise a TypeScript enum at runtime, so a suite that converted its enums away would be
 * asserting against object literals and proving nothing about the function under test.
 */
// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { assert, required } from '@nexus/source/errors/Assert';
import type { EnumLikeType, NestedEnumLikeType } from '@nexus/source/types/ClassTypes';
import { isEnumLike } from '@nexus/source/types/ClassTypes';
import { isObjectRecord } from '@nexus/source/validation/Guard';

describe('EnumLike', function() {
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

    describe('Type Definitions', function() {
        describe('EnumLike type', function() {
            test('should accept string enum-like objects', function() {
                const stringEnumLike: EnumLikeType<string> = {
                    KEY1: 'value1',
                    KEY2: 'value2',
                    KEY3: 'value3',
                };

                expect(stringEnumLike.KEY1).toBe('value1');
                expect(stringEnumLike.KEY2).toBe('value2');
                expect(stringEnumLike.KEY3).toBe('value3');
            });

            test('should accept number enum-like objects', function() {
                const numberEnumLike: EnumLikeType<number> = {
                    FIRST: 1,
                    SECOND: 2,
                    THIRD: 3,
                };

                expect(numberEnumLike.FIRST).toBe(1);
                expect(numberEnumLike.SECOND).toBe(2);
                expect(numberEnumLike.THIRD).toBe(3);
            });

            test('should accept mixed string/number enum-like objects', function() {
                const mixedEnumLike: EnumLikeType<string | number> = {
                    STRING_KEY: 'stringValue',
                    NUMBER_KEY: 42,
                    ANOTHER_STRING: 'anotherValue',
                };

                expect(mixedEnumLike.STRING_KEY).toBe('stringValue');
                expect(mixedEnumLike.NUMBER_KEY).toBe(42);
                expect(mixedEnumLike.ANOTHER_STRING).toBe('anotherValue');
            });

            test('should work with actual TypeScript enums', function() {
                const enumAsEnumLike: EnumLikeType<string> = TestEnum;
                expect(enumAsEnumLike.VALUE1).toBe('value1');
                expect(enumAsEnumLike.VALUE2).toBe('value2');
                expect(enumAsEnumLike.VALUE3).toBe('value3');
            });

            test('should work with numeric TypeScript enums', function() {
                const numericEnumAsEnumLike: EnumLikeType<string | number> = NumericEnum;
                expect(numericEnumAsEnumLike.FIRST).toBe(1);
                expect(numericEnumAsEnumLike.SECOND).toBe(2);
                expect(numericEnumAsEnumLike.THIRD).toBe(3);
            });
        });

        describe('NestedEnumLike type', function() {
            test('should accept single EnumLike objects', function() {
                const nestedEnum: NestedEnumLikeType = testEnumLike;
                expect(typeof nestedEnum).toBe('object');
                expect(nestedEnum).toBe(testEnumLike);
            });

            test('should accept arrays of EnumLike objects', function() {
                const nestedEnumArray: NestedEnumLikeType = [testEnumLike, NumericEnumLike];
                expect(Array.isArray(nestedEnumArray)).toBe(true);
                expect(nestedEnumArray).toHaveLength(2);
                expect(nestedEnumArray[0]).toBe(testEnumLike);
                expect(nestedEnumArray[1]).toBe(NumericEnumLike);
            });

            test('should accept deeply nested arrays', function() {
                const deeplyNested: NestedEnumLikeType = [[[testEnumLike]], [NumericEnumLike]];
                expect(Array.isArray(deeplyNested)).toBe(true);
                expect(Array.isArray(deeplyNested[0])).toBe(true);
                const firstLevel = required(deeplyNested[0], 'The fixture nests a first level at index 0.');
                expect(Array.isArray((firstLevel as NestedEnumLikeType[])[0])).toBe(true);
            });

            test('should accept mixed nesting levels', function() {
                const mixedNesting: NestedEnumLikeType = [testEnumLike, [NumericEnumLike], [[TestEnum]]];
                expect(Array.isArray(mixedNesting)).toBe(true);
                expect(mixedNesting).toHaveLength(3);
                expect(typeof mixedNesting[0]).toBe('object');
                expect(Array.isArray(mixedNesting[1])).toBe(true);
                expect(Array.isArray(mixedNesting[2])).toBe(true);
            });
        });
    });

    describe('isEnumLike', function() {
        describe('should return true for enum-like objects', function() {
            test('simple object literal', function() {
                const simpleObject = { KEY1: 'value1', KEY2: 'value2' };
                expect(isEnumLike(simpleObject)).toBe(true);
            });

            test('const assertions', function() {
                const constObject = { OPTION_A: 'a', OPTION_B: 'b' } as const;
                expect(isEnumLike(constObject)).toBe(true);
            });

            test('TypeScript string enums', function() {
                expect(isEnumLike(TestEnum)).toBe(true);
            });

            test('TypeScript numeric enums', function() {
                expect(isEnumLike(NumericEnum)).toBe(true);
            });

            test('empty objects', function() {
                const emptyObject = {};
                expect(isEnumLike(emptyObject)).toBe(true);
            });

            test('objects with string values', function() {
                const stringObject = {
                    RED: 'red',
                    GREEN: 'green',
                    BLUE: 'blue',
                };
                expect(isEnumLike(stringObject)).toBe(true);
            });

            test('objects with number values', function() {
                const numberObject = {
                    SMALL: 1,
                    MEDIUM: 2,
                    LARGE: 3,
                };
                expect(isEnumLike(numberObject)).toBe(true);
            });

            test('objects with mixed value types', function() {
                const mixedObject = {
                    STRING_VALUE: 'text',
                    NUMBER_VALUE: 42,
                    BOOLEAN_VALUE: true,
                };
                expect(isEnumLike(mixedObject)).toBe(true);
            });

            test('objects with symbol keys', function() {
                const symbolKey = Symbol('key');
                const objectWithSymbol = {
                    [symbolKey]: 'value',
                    NORMAL_KEY: 'normal',
                };
                expect(isEnumLike(objectWithSymbol)).toBe(true);
            });

            test('objects with computed property names', function() {
                const computedObject = {
                    [`PREFIX_SUFFIX`]: 'value',
                    NORMAL: 'normal',
                };
                expect(isEnumLike(computedObject)).toBe(true);
            });
        });

        describe('should return false for non-enum-like values', function() {
            test('null', function() {
                expect(isEnumLike(null)).toBe(false);
            });

            test('undefined', function() {
                expect(isEnumLike(undefined)).toBe(false);
            });

            test('primitive strings', function() {
                expect(isEnumLike('string')).toBe(false);
                expect(isEnumLike('')).toBe(false);
            });

            test('primitive numbers', function() {
                expect(isEnumLike(42)).toBe(false);
                expect(isEnumLike(0)).toBe(false);
                expect(isEnumLike(NaN)).toBe(false);
                expect(isEnumLike(Infinity)).toBe(false);
            });

            test('primitive booleans', function() {
                expect(isEnumLike(true)).toBe(false);
                expect(isEnumLike(false)).toBe(false);
            });

            test('primitive bigints', function() {
                expect(isEnumLike(123n)).toBe(false);
                expect(isEnumLike(0n)).toBe(false);
            });

            test('primitive symbols', function() {
                expect(isEnumLike(Symbol('test'))).toBe(false);
                expect(isEnumLike(Symbol.iterator)).toBe(false);
            });

            test('constructor functions', function() {
                expect(isEnumLike(TestClass)).toBe(false);
                expect(isEnumLike(String)).toBe(false);
                expect(isEnumLike(Number)).toBe(false);
                expect(isEnumLike(Object)).toBe(false);
                expect(isEnumLike(Array)).toBe(false);
            });

            test('class instances', function() {
                const instance = new TestClass('test');
                expect(isEnumLike(instance)).toBe(false);
            });

            test('built-in constructor functions', function() {
                expect(isEnumLike(Date)).toBe(false);
                expect(isEnumLike(RegExp)).toBe(false);
                expect(isEnumLike(Error)).toBe(false);
                expect(isEnumLike(Map)).toBe(false);
                expect(isEnumLike(Set)).toBe(false);
            });

            test('functions', function() {
                const regularFunction = function() {
                    // Empty: only that it is a function is under test
                };
                // An expression body keeps this an arrow through the formatter; only that it is a
                // function is under test.
                const arrowFunction = () => undefined;
                expect(isEnumLike(regularFunction)).toBe(false);
                expect(isEnumLike(arrowFunction)).toBe(false);
            });

            test('arrays', function() {
                expect(isEnumLike([])).toBe(false);
                expect(isEnumLike([1, 2, 3])).toBe(false);
                expect(isEnumLike(['a', 'b', 'c'])).toBe(false);
            });

            test('built-in objects with prototypes', function() {
                expect(isEnumLike(new Date())).toBe(false);
                expect(isEnumLike(/test/)).toBe(false);
                expect(isEnumLike(new Error('test'))).toBe(false);
                expect(isEnumLike(new Map())).toBe(false);
                expect(isEnumLike(new Set())).toBe(false);
            });
        });

        describe('edge cases', function() {
            test('objects created with Object.create(null)', function() {
                const nullPrototypeObject: unknown = Object.create(null);
                assert(isObjectRecord(nullPrototypeObject), 'Object.create(null) always returns an object');
                nullPrototypeObject['KEY'] = 'value';
                expect(isEnumLike(nullPrototypeObject)).toBe(true);
            });

            test('objects with null prototype but no properties', function() {
                const emptyNullPrototype: unknown = Object.create(null);
                expect(isEnumLike(emptyNullPrototype)).toBe(true);
            });

            test('objects with custom prototypes', function() {
                const customPrototype = { customMethod: noOperation };
                const objectWithCustomPrototype: unknown = Object.create(customPrototype);
                assert(isObjectRecord(objectWithCustomPrototype), 'Object.create always returns an object');
                objectWithCustomPrototype['KEY'] = 'value';
                expect(isEnumLike(objectWithCustomPrototype)).toBe(false);
            });

            test('frozen objects', function() {
                const frozenObject = Object.freeze({ KEY: 'value' });
                expect(isEnumLike(frozenObject)).toBe(true);
            });

            test('sealed objects', function() {
                const sealedObject = Object.seal({ KEY: 'value' });
                expect(isEnumLike(sealedObject)).toBe(true);
            });

            test('objects with non-enumerable properties', function() {
                const object = {};
                Object.defineProperty(object, 'hiddenKey', {
                    value: 'hiddenValue',
                    enumerable: false,
                });
                Object.defineProperty(object, 'visibleKey', {
                    value: 'visibleValue',
                    enumerable: true,
                });
                expect(isEnumLike(object)).toBe(true);
            });

            test('objects with getters and setters', function() {
                const object = {
                    _value: 'internal',
                    get value() {
                        return this._value;
                    },
                    set value(value: string) {
                        this._value = value;
                    },
                };
                expect(isEnumLike(object)).toBe(true);
            });

            test('objects with only symbol properties', function() {
                const sym1 = Symbol('key1');
                const sym2 = Symbol('key2');
                const symbolOnlyObject = {
                    [sym1]: 'value1',
                    [sym2]: 'value2',
                };
                expect(isEnumLike(symbolOnlyObject)).toBe(true);
            });
        });

        describe('prototype detection', function() {
            test('should detect prototype property on constructors', function() {
                // Constructors have a prototype property
                expect('prototype' in TestClass).toBe(true);
                expect('prototype' in String).toBe(true);
                expect('prototype' in Array).toBe(true);

                // These should all return false for isEnumLike
                expect(isEnumLike(TestClass)).toBe(false);
                expect(isEnumLike(String)).toBe(false);
                expect(isEnumLike(Array)).toBe(false);
            });

            test('should not detect prototype on regular objects', function() {
                const regularObject = { key: 'value' };
                const enumObject = TestEnum;

                // Regular objects don't have a 'prototype' property
                expect('prototype' in regularObject).toBe(false);
                expect('prototype' in enumObject).toBe(false);

                // These should return true for isEnumLike
                expect(isEnumLike(regularObject)).toBe(true);
                expect(isEnumLike(enumObject)).toBe(true);
            });

            test('should handle objects with manually added prototype property', function() {
                const objectWithPrototypeProperty = {
                    prototype: 'not a real prototype',
                    KEY: 'value',
                };

                // This object has a 'prototype' property, so should return false
                expect('prototype' in objectWithPrototypeProperty).toBe(true);
                expect(isEnumLike(objectWithPrototypeProperty)).toBe(false);
            });
        });

        describe('TypeScript enum compatibility', function() {
            test('should work with reverse-mapped numeric enums', function() {
                // eslint-disable-next-line nexus/consistency-no-enum -- EnumLike exists to describe a real enum, so the fixtures have to be ones.
                enum AutoNumericEnum {
                    FIRST, // 0
                    SECOND, // 1
                    THIRD, // 2
                }

                // TypeScript numeric enums create reverse mappings
                expect(isEnumLike(AutoNumericEnum)).toBe(true);
                expect(AutoNumericEnum.FIRST).toBe(0);
                expect(AutoNumericEnum[0]).toBe('FIRST');
            });

            test('should work with string enums without reverse mapping', function() {
                // eslint-disable-next-line nexus/consistency-no-enum -- EnumLike exists to describe a real enum, so the fixtures have to be ones.
                enum StringEnum {
                    RED = 'red',
                    GREEN = 'green',
                    BLUE = 'blue',
                }

                expect(isEnumLike(StringEnum)).toBe(true);
                expect(StringEnum.RED).toBe('red');
                // String enums don't have reverse mapping
                expect((StringEnum as Record<string, unknown>)['red']).toBeUndefined();
            });

            test('should work with heterogeneous enums', function() {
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

                expect(isEnumLike(heterogeneousEnum)).toBe(true);
                expect(heterogeneousEnum.STRING_VALUE).toBe('string');
                expect(heterogeneousEnum.NUMERIC_VALUE).toBe(42);
                expect(heterogeneousEnum.BOOLEAN_VALUE).toBe(1);
            });

            test('should work with computed enum values', function() {
                // eslint-disable-next-line nexus/consistency-no-enum -- EnumLike exists to describe a real enum, so the fixtures have to be ones.
                enum ComputedEnum {
                    A = 1,
                    B = A * 2,
                    C = B + A,
                }

                expect(isEnumLike(ComputedEnum)).toBe(true);
                expect(ComputedEnum.A).toBe(1);
                expect(ComputedEnum.B).toBe(2);
                expect(ComputedEnum.C).toBe(3);
            });
        });
    });

    describe('Integration tests', function() {
        test('should work with type guards in practical scenarios', function() {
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

            expect(enumLikeValues).toHaveLength(3);
            expect(enumLikeValues).toContain(TestEnum);
            expect(enumLikeValues).toContain(testEnumLike);
            expect(enumLikeValues).toContainEqual({ CUSTOM: 'custom' });
        });

        test('should preserve type information after type guard', function() {
            function processIfEnumLike(value: unknown): string[] {
                if(isEnumLike(value)) {
                    // TypeScript should know value is EnumLike here
                    return Object.keys(value);
                }
                return [];
            }

            expect(processIfEnumLike(TestEnum)).toEqual(['VALUE1', 'VALUE2', 'VALUE3']);
            expect(processIfEnumLike(testEnumLike)).toEqual(['OPTION_A', 'OPTION_B', 'OPTION_C']);
            expect(processIfEnumLike('not enum')).toEqual([]);
            expect(processIfEnumLike(42)).toEqual([]);
        });

        test('should work with generic functions', function() {
            function getEnumKeys(enumLike: EnumLikeType): string[] {
                return Object.keys(enumLike);
            }

            const stringKeys = getEnumKeys(TestEnum);
            const numberKeys = getEnumKeys(NumericEnum);
            const objectKeys = getEnumKeys(testEnumLike);

            expect(stringKeys).toEqual(['VALUE1', 'VALUE2', 'VALUE3']);
            expect(numberKeys).toEqual(['1', '2', '3', 'FIRST', 'SECOND', 'THIRD']);
            expect(objectKeys).toEqual(['OPTION_A', 'OPTION_B', 'OPTION_C']);
        });

        test('should work with nested enum-like structures', function() {
            const nestedStructure: NestedEnumLikeType = [TestEnum, [testEnumLike, NumericEnum], [[{ DEEP: 'deep' }]]];

            expect(Array.isArray(nestedStructure)).toBe(true);
            expect(isEnumLike(nestedStructure[0])).toBe(true);
            expect(Array.isArray(nestedStructure[1])).toBe(true);
            const secondEntry = required(nestedStructure[1], 'The fixture nests a list at index 1.');
            expect(isEnumLike((secondEntry as NestedEnumLikeType[])[0])).toBe(true);
            expect(isEnumLike((secondEntry as NestedEnumLikeType[])[1])).toBe(true);
        });
    });
});
