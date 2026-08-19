import type { ConstructorType } from '@nexus/source/types/ClassTypes';
import { isPrimitiveType, primitiveTypeCreate } from '@nexus/source/types/ClassTypes';

/**
 * `BigInt` and `Symbol` typed as the `Constructor` this module accepts.
 *
 * The cast is the subject matter here, not a shortcut around it. `BigInt` and
 * `Symbol` are the two primitive wrappers ECMAScript deliberately made
 * non-`new`-able, so TypeScript types them as plain functions and they are not
 * assignable to `Constructor`. But `isPrimitiveType` and `primitiveTypeCreate`
 * both have to handle them, because they arrive as design-time type metadata
 * from decorators where every primitive is spelled as its wrapper. That the
 * static type disagrees with the runtime reality is precisely the gap these
 * functions exist to bridge, and a test that could not express the gap could not
 * test the bridge.
 *
 * Naming the two values once replaces twenty-eight `as unknown as Constructor`
 * casts scattered through the suite. The casts were all identical and all for
 * the same reason, so repeating them buried the one thing worth saying about
 * them under twenty-eight copies of it.
 */
const bigIntConstructor = BigInt as unknown as ConstructorType;
const symbolConstructor = Symbol as unknown as ConstructorType;

describe('PrimitiveType', function () {
    // Test class for non-primitive testing
    class CustomClass {
        constructor(public value: string) {}
    }

    describe('isPrimitiveType', function () {
        describe('should return true for primitive types', function () {
            test('String constructor', function () {
                expect(isPrimitiveType(String)).toBe(true);
            });

            test('Number constructor', function () {
                expect(isPrimitiveType(Number)).toBe(true);
            });

            test('Boolean constructor', function () {
                expect(isPrimitiveType(Boolean)).toBe(true);
            });

            test('BigInt constructor', function () {
                expect(isPrimitiveType(bigIntConstructor)).toBe(true);
            });

            test('Symbol constructor', function () {
                expect(isPrimitiveType(symbolConstructor)).toBe(true);
            });

            test('Date constructor', function () {
                expect(isPrimitiveType(Date)).toBe(true);
            });
        });

        describe('should return false for non-primitive types', function () {
            test('custom class constructor', function () {
                expect(isPrimitiveType(CustomClass)).toBe(false);
            });

            test('Array constructor', function () {
                expect(isPrimitiveType(Array)).toBe(false);
            });

            test('Object constructor', function () {
                expect(isPrimitiveType(Object)).toBe(false);
            });

            test('Function constructor', function () {
                expect(isPrimitiveType(Function)).toBe(false);
            });

            test('RegExp constructor', function () {
                expect(isPrimitiveType(RegExp)).toBe(false);
            });

            test('Error constructor', function () {
                expect(isPrimitiveType(Error)).toBe(false);
            });

            test('Map constructor', function () {
                expect(isPrimitiveType(Map)).toBe(false);
            });

            test('Set constructor', function () {
                expect(isPrimitiveType(Set)).toBe(false);
            });
        });

        test('should work with constructor types', function () {
            const stringClass: ConstructorType = String;
            const customClass: ConstructorType = CustomClass;

            expect(isPrimitiveType(stringClass)).toBe(true);
            expect(isPrimitiveType(customClass)).toBe(false);
        });
    });

    describe('primitiveTypeCreate', function () {
        describe('String type creation', function () {
            test('should create string from string', function () {
                const result = primitiveTypeCreate(String, 'hello');
                expect(result).toBe('hello');
                expect(typeof result).toBe('string');
            });

            test('should create string from number', function () {
                const result = primitiveTypeCreate(String, 123);
                expect(result).toBe('123');
                expect(typeof result).toBe('string');
            });

            test('should create string from boolean', function () {
                expect(primitiveTypeCreate(String, true)).toBe('true');
                expect(primitiveTypeCreate(String, false)).toBe('false');
            });

            test('should create string from null', function () {
                const result = primitiveTypeCreate(String, null);
                expect(result).toBe('null');
                expect(typeof result).toBe('string');
            });

            test('should create string from undefined', function () {
                const result = primitiveTypeCreate(String, undefined);
                expect(result).toBe('undefined');
                expect(typeof result).toBe('string');
            });

            test('should create string from object', function () {
                const result = primitiveTypeCreate(String, {
                    toString: () => 'custom',
                });
                expect(result).toBe('custom');
                expect(typeof result).toBe('string');
            });
        });

        describe('Number type creation', function () {
            test('should create number from number', function () {
                const result = primitiveTypeCreate(Number, 42);
                expect(result).toBe(42);
                expect(typeof result).toBe('number');
            });

            test('should create number from string', function () {
                expect(primitiveTypeCreate(Number, '123')).toBe(123);
                expect(primitiveTypeCreate(Number, '123.45')).toBe(123.45);
                expect(primitiveTypeCreate(Number, '0')).toBe(0);
            });

            test('should create number from boolean', function () {
                expect(primitiveTypeCreate(Number, true)).toBe(1);
                expect(primitiveTypeCreate(Number, false)).toBe(0);
            });

            test('should create NaN from invalid strings', function () {
                const result = primitiveTypeCreate(Number, 'invalid');
                expect(Number.isNaN(result as number)).toBe(true);
            });

            test('should create number from null and undefined', function () {
                expect(primitiveTypeCreate(Number, null)).toBe(0);
                expect(Number.isNaN(primitiveTypeCreate(Number, undefined) as number)).toBe(true);
            });

            test('should handle special numeric values', function () {
                expect(primitiveTypeCreate(Number, Infinity)).toBe(Infinity);
                expect(primitiveTypeCreate(Number, -Infinity)).toBe(-Infinity);
                expect(primitiveTypeCreate(Number, '0xFF')).toBe(255); // Hex
            });
        });

        describe('Boolean type creation', function () {
            test('should create boolean from boolean', function () {
                expect(primitiveTypeCreate(Boolean, true)).toBe(true);
                expect(primitiveTypeCreate(Boolean, false)).toBe(false);
            });

            test('should create boolean from truthy values', function () {
                expect(primitiveTypeCreate(Boolean, 1)).toBe(true);
                expect(primitiveTypeCreate(Boolean, 'hello')).toBe(true);
                expect(primitiveTypeCreate(Boolean, {})).toBe(true);
                expect(primitiveTypeCreate(Boolean, [])).toBe(true);
            });

            test('should create boolean from falsy values', function () {
                expect(primitiveTypeCreate(Boolean, 0)).toBe(false);
                expect(primitiveTypeCreate(Boolean, '')).toBe(false);
                expect(primitiveTypeCreate(Boolean, null)).toBe(false);
                expect(primitiveTypeCreate(Boolean, undefined)).toBe(false);
                expect(primitiveTypeCreate(Boolean, NaN)).toBe(false);
            });
        });

        describe('BigInt type creation', function () {
            test('should create BigInt from number', function () {
                const result = primitiveTypeCreate(bigIntConstructor, 123);
                expect(result).toBe(123n);
                expect(typeof result).toBe('bigint');
            });

            test('should create BigInt from string', function () {
                expect(primitiveTypeCreate(bigIntConstructor, '123')).toBe(123n);
                expect(primitiveTypeCreate(bigIntConstructor, '0')).toBe(0n);
                expect(primitiveTypeCreate(bigIntConstructor, '-456')).toBe(-456n);
            });

            test('should create BigInt from bigint', function () {
                const result = primitiveTypeCreate(bigIntConstructor, 789n);
                expect(result).toBe(789n);
                expect(typeof result).toBe('bigint');
            });

            test('should create BigInt from boolean', function () {
                expect(primitiveTypeCreate(bigIntConstructor, true)).toBe(1n);
                expect(primitiveTypeCreate(bigIntConstructor, false)).toBe(0n);
            });

            test('should throw error for invalid types', function () {
                expect(() => primitiveTypeCreate(bigIntConstructor, null)).toThrow(
                    'BigInt value must be a string or number, got object',
                );
                expect(() => primitiveTypeCreate(bigIntConstructor, undefined)).toThrow(
                    'BigInt value must be a string or number, got undefined',
                );
                expect(() => primitiveTypeCreate(bigIntConstructor, {})).toThrow(
                    'BigInt value must be a string or number, got object',
                );
                expect(() => primitiveTypeCreate(bigIntConstructor, [])).toThrow(
                    'BigInt value must be a string or number, got object',
                );
            });

            test('should handle large numbers', function () {
                const result = primitiveTypeCreate(bigIntConstructor, '123456789012345678901234567890');
                expect(result).toBe(123456789012345678901234567890n);
            });
        });

        describe('Symbol type creation', function () {
            test('should create Symbol from string', function () {
                const result = primitiveTypeCreate(symbolConstructor, 'test');
                expect(typeof result).toBe('symbol');
                expect((result as symbol).toString()).toBe('Symbol(test)');
            });

            test('should create Symbol from number', function () {
                const result = primitiveTypeCreate(symbolConstructor, 123);
                expect(typeof result).toBe('symbol');
                expect((result as symbol).toString()).toBe('Symbol(123)');
            });

            test('should create Symbol from empty string', function () {
                const result = primitiveTypeCreate(symbolConstructor, '');
                expect(typeof result).toBe('symbol');
                expect((result as symbol).toString()).toBe('Symbol()');
            });

            test('should throw error for invalid types', function () {
                expect(() => primitiveTypeCreate(symbolConstructor, null)).toThrow(
                    'Symbol value must be a string or symbol, got object',
                );
                expect(() => primitiveTypeCreate(symbolConstructor, undefined)).toThrow(
                    'Symbol value must be a string or symbol, got undefined',
                );
                expect(() => primitiveTypeCreate(symbolConstructor, true)).toThrow(
                    'Symbol value must be a string or symbol, got boolean',
                );
                expect(() => primitiveTypeCreate(symbolConstructor, {})).toThrow(
                    'Symbol value must be a string or symbol, got object',
                );
            });

            test('should create unique symbols', function () {
                const symbol1 = primitiveTypeCreate(symbolConstructor, 'test');
                const symbol2 = primitiveTypeCreate(symbolConstructor, 'test');
                expect(symbol1).not.toBe(symbol2);
                expect(typeof symbol1).toBe('symbol');
                expect(typeof symbol2).toBe('symbol');
            });
        });

        describe('Date type creation', function () {
            test('should create Date from Date object', function () {
                const originalDate = new Date('2023-01-01');
                const result = primitiveTypeCreate(Date, originalDate);
                expect(result).toBeInstanceOf(Date);
                expect((result as Date).getTime()).toBe(originalDate.getTime());
            });

            test('should create Date from string', function () {
                const result = primitiveTypeCreate(Date, '2023-06-15T12:00:00Z');
                expect(result).toBeInstanceOf(Date);
                expect((result as Date).getFullYear()).toBe(2023);
                expect((result as Date).getMonth()).toBe(5); // June is 5
                expect((result as Date).getDate()).toBe(15);
            });

            test('should create Date from ISO string', function () {
                const isoString = '2023-06-15T14:30:00.000Z';
                const result = primitiveTypeCreate(Date, isoString);
                expect(result).toBeInstanceOf(Date);
                expect((result as Date).toISOString()).toBe(isoString);
            });

            test('should throw error for invalid types', function () {
                expect(() => primitiveTypeCreate(Date, 123)).toThrow(
                    'Date value must be a string or Date object, got number',
                );
                expect(() => primitiveTypeCreate(Date, null)).toThrow(
                    'Date value must be a string or Date object, got object',
                );
                expect(() => primitiveTypeCreate(Date, undefined)).toThrow(
                    'Date value must be a string or Date object, got undefined',
                );
                expect(() => primitiveTypeCreate(Date, true)).toThrow(
                    'Date value must be a string or Date object, got boolean',
                );
                expect(() => primitiveTypeCreate(Date, {})).toThrow(
                    'Date value must be a string or Date object, got object',
                );
            });

            test('should handle various date string formats', function () {
                const formats = ['2023-06-15T12:00:00Z', '2023-06-15', 'June 15, 2023', '2023-06-15T12:00:00.000Z'];

                formats.forEach(function (format) {
                    const result = primitiveTypeCreate(Date, format);
                    expect(result).toBeInstanceOf(Date);
                    expect((result as Date).getFullYear()).toBe(2023);
                });
            });

            test('should create invalid date for invalid date strings', function () {
                const result = primitiveTypeCreate(Date, 'invalid date string');
                expect(result).toBeInstanceOf(Date);
                expect(Number.isNaN((result as Date).getTime())).toBe(true);
            });
        });

        describe('Error cases', function () {
            test('should throw error for unsupported constructor', function () {
                expect(() => primitiveTypeCreate(CustomClass, 'test')).toThrow(
                    'Unsupported primitive type: CustomClass',
                );
                expect(() => primitiveTypeCreate(Array, [])).toThrow('Unsupported primitive type: Array');
                expect(() => primitiveTypeCreate(Object, {})).toThrow('Unsupported primitive type: Object');
            });

            test('should handle constructors with modified names', function () {
                // Create a copy of String to avoid modifying the global constructor
                const stringCopy = class extends String {};
                Object.defineProperty(stringCopy, 'name', {
                    value: 'ModifiedString',
                });

                expect(() => primitiveTypeCreate(stringCopy as ConstructorType, 'test')).toThrow(
                    'Unsupported primitive type: ModifiedString',
                );
            });
        });

        describe('Type consistency', function () {
            test('should maintain type consistency across multiple calls', function () {
                const values = ['test', 123, true, null, undefined];

                values.forEach(function (value) {
                    const stringResult = primitiveTypeCreate(String, value);
                    const numberResult = primitiveTypeCreate(Number, value);
                    const booleanResult = primitiveTypeCreate(Boolean, value);

                    expect(typeof stringResult).toBe('string');
                    expect(typeof numberResult).toBe('number');
                    expect(typeof booleanResult).toBe('boolean');
                });
            });

            test('should work with constructor interface', function () {
                const constructors: ConstructorType[] = [String, Number, Boolean];
                const value = 'test';

                constructors.forEach(function (classType) {
                    if(isPrimitiveType(classType)) {
                        const result = primitiveTypeCreate(classType, value);
                        expect(result).toBeDefined();
                    }
                });
            });
        });
    });

    describe('Integration tests', function () {
        test('should work together for type checking and creation', function () {
            // Test with appropriate values for each type
            const testCases = [
                { classType: String, value: 'test', isPrimitive: true },
                { classType: Number, value: 123, isPrimitive: true },
                { classType: Boolean, value: true, isPrimitive: true },
                {
                    classType: bigIntConstructor,
                    value: 123,
                    isPrimitive: true,
                },
                {
                    classType: symbolConstructor,
                    value: 'test',
                    isPrimitive: true,
                },
                { classType: Date, value: '2023-06-15', isPrimitive: true },
                { classType: CustomClass, value: 'test', isPrimitive: false },
            ];

            testCases.forEach(function ({ classType, value, isPrimitive }) {
                expect(isPrimitiveType(classType)).toBe(isPrimitive);

                if(isPrimitive) {
                    // Should not throw for primitive types
                    expect(() => primitiveTypeCreate(classType, value)).not.toThrow();
                }
                else {
                    // Should throw for non-primitive types
                    expect(() => primitiveTypeCreate(classType, value)).toThrow();
                }
            });
        });

        test('should handle round-trip conversions', function () {
            const testCases = [
                { classType: String, value: 'hello', expected: 'hello' },
                { classType: Number, value: 42, expected: 42 },
                { classType: Boolean, value: true, expected: true },
                {
                    classType: bigIntConstructor,
                    value: 123n,
                    expected: 123n,
                },
            ];

            testCases.forEach(function ({ classType, value, expected }) {
                expect(isPrimitiveType(classType)).toBe(true);
                const result = primitiveTypeCreate(classType, value);
                expect(result).toBe(expected);
            });
        });

        test('should handle edge case combinations', function () {
            // Test creating primitives from other primitive types
            expect(primitiveTypeCreate(String, Symbol('test')) as string).toContain('Symbol(test)');
            expect(primitiveTypeCreate(Number, '123')).toBe(123);
            expect(primitiveTypeCreate(Boolean, 42)).toBe(true);

            // Test BigInt edge cases
            expect(primitiveTypeCreate(bigIntConstructor, 0)).toBe(0n);
            expect(primitiveTypeCreate(bigIntConstructor, '0x10')).toBe(16n);
        });
    });
});
