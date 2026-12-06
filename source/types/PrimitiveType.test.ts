// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import type { ConstructorType } from '@nexus/source/types/Constructor';
import { isPrimitiveType, primitiveTypeCreate } from '@nexus/source/types/PrimitiveType';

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

// Test class for non-primitive testing
class CustomClass {
    constructor(public value: string) {}
}

Test.group('PrimitiveType', function() {
    Test.group('isPrimitiveType', function() {
        Test.group('returns true for primitive types', function() {
            Test.case('`String` constructor', function() {
                Assert.equal(isPrimitiveType(String), true);
            });

            Test.case('`Number` constructor', function() {
                Assert.equal(isPrimitiveType(Number), true);
            });

            Test.case('`Boolean` constructor', function() {
                Assert.equal(isPrimitiveType(Boolean), true);
            });

            Test.case('BigInt constructor', function() {
                Assert.equal(isPrimitiveType(bigIntConstructor), true);
            });

            Test.case('`Symbol` constructor', function() {
                Assert.equal(isPrimitiveType(symbolConstructor), true);
            });

            Test.case('`Date` constructor', function() {
                Assert.equal(isPrimitiveType(Date), true);
            });
        });

        Test.group('returns false for non-primitive types', function() {
            Test.case('custom class constructor', function() {
                Assert.equal(isPrimitiveType(CustomClass), false);
            });

            Test.case('`Array` constructor', function() {
                Assert.equal(isPrimitiveType(Array), false);
            });

            Test.case('`Object` constructor', function() {
                Assert.equal(isPrimitiveType(Object), false);
            });

            Test.case('`Function` constructor', function() {
                Assert.equal(isPrimitiveType(Function), false);
            });

            Test.case('RegExp constructor', function() {
                Assert.equal(isPrimitiveType(RegExp), false);
            });

            Test.case('`Error` constructor', function() {
                Assert.equal(isPrimitiveType(Error), false);
            });

            Test.case('`Map` constructor', function() {
                Assert.equal(isPrimitiveType(Map), false);
            });

            Test.case('`Set` constructor', function() {
                Assert.equal(isPrimitiveType(Set), false);
            });
        });

        Test.case('works with constructor types', function() {
            const stringClass: ConstructorType = String;
            const customClass: ConstructorType = CustomClass;

            Assert.equal(isPrimitiveType(stringClass), true);
            Assert.equal(isPrimitiveType(customClass), false);
        });
    });

    Test.group('primitiveTypeCreate', function() {
        Test.group('String type creation', function() {
            Test.case('creates string from string', function() {
                const result = primitiveTypeCreate(String, 'hello');
                Assert.equal(result, 'hello');
                Assert.equal(typeof result, 'string');
            });

            Test.case('creates string from number', function() {
                const result = primitiveTypeCreate(String, 123);
                Assert.equal(result, '123');
                Assert.equal(typeof result, 'string');
            });

            Test.case('creates string from boolean', function() {
                Assert.equal(primitiveTypeCreate(String, true), 'true');
                Assert.equal(primitiveTypeCreate(String, false), 'false');
            });

            Test.case('creates string from null', function() {
                const result = primitiveTypeCreate(String, null);
                Assert.equal(result, 'null');
                Assert.equal(typeof result, 'string');
            });

            Test.case('creates string from undefined', function() {
                const result = primitiveTypeCreate(String, undefined);
                Assert.equal(result, 'undefined');
                Assert.equal(typeof result, 'string');
            });

            Test.case('creates string from object', function() {
                const result = primitiveTypeCreate(String, {
                    toString: () => 'custom',
                });
                Assert.equal(result, 'custom');
                Assert.equal(typeof result, 'string');
            });
        });

        Test.group('Number type creation', function() {
            Test.case('creates number from number', function() {
                const result = primitiveTypeCreate(Number, 42);
                Assert.equal(result, 42);
                Assert.equal(typeof result, 'number');
            });

            Test.case('creates number from string', function() {
                Assert.equal(primitiveTypeCreate(Number, '123'), 123);
                Assert.equal(primitiveTypeCreate(Number, '123.45'), 123.45);
                Assert.equal(primitiveTypeCreate(Number, '0'), 0);
            });

            Test.case('creates number from boolean', function() {
                Assert.equal(primitiveTypeCreate(Number, true), 1);
                Assert.equal(primitiveTypeCreate(Number, false), 0);
            });

            Test.case('creates NaN from invalid strings', function() {
                const result = primitiveTypeCreate(Number, 'invalid');
                Assert.equal(Number.isNaN(result as number), true);
            });

            Test.case('creates number from null and undefined', function() {
                Assert.equal(primitiveTypeCreate(Number, null), 0);
                Assert.equal(Number.isNaN(primitiveTypeCreate(Number, undefined) as number), true);
            });

            Test.case('handles special numeric values', function() {
                Assert.equal(primitiveTypeCreate(Number, Infinity), Infinity);
                Assert.equal(primitiveTypeCreate(Number, -Infinity), -Infinity);
                Assert.equal(primitiveTypeCreate(Number, '0xFF'), 255); // Hex
            });
        });

        Test.group('Boolean type creation', function() {
            Test.case('creates boolean from boolean', function() {
                Assert.equal(primitiveTypeCreate(Boolean, true), true);
                Assert.equal(primitiveTypeCreate(Boolean, false), false);
            });

            Test.case('creates boolean from truthy values', function() {
                Assert.equal(primitiveTypeCreate(Boolean, 1), true);
                Assert.equal(primitiveTypeCreate(Boolean, 'hello'), true);
                Assert.equal(primitiveTypeCreate(Boolean, {}), true);
                Assert.equal(primitiveTypeCreate(Boolean, []), true);
            });

            Test.case('creates boolean from falsy values', function() {
                Assert.equal(primitiveTypeCreate(Boolean, 0), false);
                Assert.equal(primitiveTypeCreate(Boolean, ''), false);
                Assert.equal(primitiveTypeCreate(Boolean, null), false);
                Assert.equal(primitiveTypeCreate(Boolean, undefined), false);
                Assert.equal(primitiveTypeCreate(Boolean, NaN), false);
            });
        });

        Test.group('BigInt type creation', function() {
            Test.case('creates BigInt from number', function() {
                const result = primitiveTypeCreate(bigIntConstructor, 123);
                Assert.equal(result, 123n);
                Assert.equal(typeof result, 'bigint');
            });

            Test.case('creates BigInt from string', function() {
                Assert.equal(primitiveTypeCreate(bigIntConstructor, '123'), 123n);
                Assert.equal(primitiveTypeCreate(bigIntConstructor, '0'), 0n);
                Assert.equal(primitiveTypeCreate(bigIntConstructor, '-456'), -456n);
            });

            Test.case('creates BigInt from bigint', function() {
                const result = primitiveTypeCreate(bigIntConstructor, 789n);
                Assert.equal(result, 789n);
                Assert.equal(typeof result, 'bigint');
            });

            Test.case('creates BigInt from boolean', function() {
                Assert.equal(primitiveTypeCreate(bigIntConstructor, true), 1n);
                Assert.equal(primitiveTypeCreate(bigIntConstructor, false), 0n);
            });

            Test.case('throws error for invalid types', function() {
                Assert.throws(() => primitiveTypeCreate(bigIntConstructor, null), {
                    message: /BigInt value must be a string or number, got object/u,
                });
                Assert.throws(() => primitiveTypeCreate(bigIntConstructor, undefined), {
                    message: /BigInt value must be a string or number, got undefined/u,
                });
                Assert.throws(() => primitiveTypeCreate(bigIntConstructor, {}), {
                    message: /BigInt value must be a string or number, got object/u,
                });
                Assert.throws(() => primitiveTypeCreate(bigIntConstructor, []), {
                    message: /BigInt value must be a string or number, got object/u,
                });
            });

            Test.case('handles large numbers', function() {
                const result = primitiveTypeCreate(bigIntConstructor, '123456789012345678901234567890');
                Assert.equal(result, 123456789012345678901234567890n);
            });
        });

        Test.group('Symbol type creation', function() {
            Test.case('creates Symbol from string', function() {
                const result = primitiveTypeCreate(symbolConstructor, 'test');
                Assert.equal(typeof result, 'symbol');
                Assert.equal((result as symbol).toString(), 'Symbol(test)');
            });

            Test.case('creates Symbol from number', function() {
                const result = primitiveTypeCreate(symbolConstructor, 123);
                Assert.equal(typeof result, 'symbol');
                Assert.equal((result as symbol).toString(), 'Symbol(123)');
            });

            Test.case('creates Symbol from empty string', function() {
                const result = primitiveTypeCreate(symbolConstructor, '');
                Assert.equal(typeof result, 'symbol');
                Assert.equal((result as symbol).toString(), 'Symbol()');
            });

            Test.case('throws error for invalid types', function() {
                Assert.throws(() => primitiveTypeCreate(symbolConstructor, null), {
                    message: /Symbol value must be a string or symbol, got object/u,
                });
                Assert.throws(() => primitiveTypeCreate(symbolConstructor, undefined), {
                    message: /Symbol value must be a string or symbol, got undefined/u,
                });
                Assert.throws(() => primitiveTypeCreate(symbolConstructor, true), {
                    message: /Symbol value must be a string or symbol, got boolean/u,
                });
                Assert.throws(() => primitiveTypeCreate(symbolConstructor, {}), {
                    message: /Symbol value must be a string or symbol, got object/u,
                });
            });

            Test.case('creates unique symbols', function() {
                const symbol1 = primitiveTypeCreate(symbolConstructor, 'test');
                const symbol2 = primitiveTypeCreate(symbolConstructor, 'test');
                Assert.notSame(symbol1, symbol2);
                Assert.equal(typeof symbol1, 'symbol');
                Assert.equal(typeof symbol2, 'symbol');
            });
        });

        Test.group('Date type creation', function() {
            Test.case('creates Date from Date object', function() {
                const originalDate = new Date('2023-01-01');
                const result = primitiveTypeCreate(Date, originalDate);
                Assert.instanceOf(result, Date);
                Assert.equal((result as Date).getTime(), originalDate.getTime());
            });

            Test.case('creates Date from string', function() {
                const result = primitiveTypeCreate(Date, '2023-06-15T12:00:00Z');
                Assert.instanceOf(result, Date);
                Assert.equal((result as Date).getFullYear(), 2023);
                Assert.equal((result as Date).getMonth(), 5); // June is 5
                Assert.equal((result as Date).getDate(), 15);
            });

            Test.case('creates Date from ISO string', function() {
                const isoString = '2023-06-15T14:30:00.000Z';
                const result = primitiveTypeCreate(Date, isoString);
                Assert.instanceOf(result, Date);
                Assert.equal((result as Date).toISOString(), isoString);
            });

            Test.case('throws error for invalid types', function() {
                Assert.throws(() => primitiveTypeCreate(Date, 123), {
                    message: /Date value must be a string or Date object, got number/u,
                });
                Assert.throws(() => primitiveTypeCreate(Date, null), {
                    message: /Date value must be a string or Date object, got object/u,
                });
                Assert.throws(() => primitiveTypeCreate(Date, undefined), {
                    message: /Date value must be a string or Date object, got undefined/u,
                });
                Assert.throws(() => primitiveTypeCreate(Date, true), {
                    message: /Date value must be a string or Date object, got boolean/u,
                });
                Assert.throws(() => primitiveTypeCreate(Date, {}), {
                    message: /Date value must be a string or Date object, got object/u,
                });
            });

            Test.case('handles various date string formats', function() {
                const formats = ['2023-06-15T12:00:00Z', '2023-06-15', 'June 15, 2023', '2023-06-15T12:00:00.000Z'];

                formats.forEach(function(format) {
                    const result = primitiveTypeCreate(Date, format);
                    Assert.instanceOf(result, Date);
                    Assert.equal((result as Date).getFullYear(), 2023);
                });
            });

            Test.case('creates invalid date for invalid date strings', function() {
                const result = primitiveTypeCreate(Date, 'invalid date string');
                Assert.instanceOf(result, Date);
                Assert.equal(Number.isNaN((result as Date).getTime()), true);
            });
        });

        Test.group('Error cases', function() {
            Test.case('throws error for unsupported constructor', function() {
                Assert.throws(() => primitiveTypeCreate(CustomClass, 'test'), {
                    message: /Unsupported primitive type: CustomClass/u,
                });
                Assert.throws(() => primitiveTypeCreate(Array, []), { message: /Unsupported primitive type: Array/u });
                Assert.throws(() => primitiveTypeCreate(Object, {}), {
                    message: /Unsupported primitive type: Object/u,
                });
            });

            Test.case('handles constructors with modified names', function() {
                // Create a copy of String to avoid modifying the global constructor
                const stringCopy = class extends String {};
                Object.defineProperty(stringCopy, 'name', {
                    value: 'ModifiedString',
                });

                Assert.throws(() => primitiveTypeCreate(stringCopy as ConstructorType, 'test'), {
                    message: /Unsupported primitive type: ModifiedString/u,
                });
            });
        });

        Test.group('Type consistency', function() {
            Test.case('maintains type consistency across multiple calls', function() {
                const values = ['test', 123, true, null, undefined];

                values.forEach(function(value) {
                    const stringResult = primitiveTypeCreate(String, value);
                    const numberResult = primitiveTypeCreate(Number, value);
                    const booleanResult = primitiveTypeCreate(Boolean, value);

                    Assert.equal(typeof stringResult, 'string');
                    Assert.equal(typeof numberResult, 'number');
                    Assert.equal(typeof booleanResult, 'boolean');
                });
            });

            Test.case('works with constructor interface', function() {
                const constructors: ConstructorType[] = [String, Number, Boolean];
                const value = 'test';

                constructors.forEach(function(classType) {
                    if(isPrimitiveType(classType)) {
                        const result = primitiveTypeCreate(classType, value);
                        Assert.notEqual(result, undefined);
                    }
                });
            });
        });
    });

    Test.group('Integration tests', function() {
        Test.case('works together for type checking and creation', function() {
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

            testCases.forEach(function({ classType, value, isPrimitive }) {
                Assert.equal(isPrimitiveType(classType), isPrimitive);

                if(isPrimitive) {
                    // Should not throw for primitive types
                    primitiveTypeCreate(classType, value);
                }
                else {
                    // Should throw for non-primitive types
                    Assert.throws(() => primitiveTypeCreate(classType, value));
                }
            });
        });

        Test.case('handles round-trip conversions', function() {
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

            testCases.forEach(function({ classType, value, expected }) {
                Assert.equal(isPrimitiveType(classType), true);
                const result = primitiveTypeCreate(classType, value);
                Assert.equal(result, expected);
            });
        });

        Test.case('handles edge case combinations', function() {
            // Test creating primitives from other primitive types
            Assert.contains(primitiveTypeCreate(String, Symbol('test')) as string, 'Symbol(test)');
            Assert.equal(primitiveTypeCreate(Number, '123'), 123);
            Assert.equal(primitiveTypeCreate(Boolean, 42), true);

            // Test BigInt edge cases
            Assert.equal(primitiveTypeCreate(bigIntConstructor, 0), 0n);
            Assert.equal(primitiveTypeCreate(bigIntConstructor, '0x10'), 16n);
        });
    });
});
