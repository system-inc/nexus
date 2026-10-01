// Dependencies - Nexus
import { assert, required } from '@nexus/source/errors/Assert';

describe('Assert Utilities', function() {
    describe('assert', function() {
        test('should not throw when condition is true', function() {
            expect(function() {
                assert(true, 'True is true.');
            }).not.toThrow();
            expect(function() {
                assert(1 > 0, 'One is greater than zero.');
            }).not.toThrow();
            expect(function() {
                assert('hello'.startsWith('he'), 'The literal starts with he.');
            }).not.toThrow();
            expect(function() {
                assert([1, 2, 3].length === 3, 'The literal holds three numbers.');
            }).not.toThrow();
        });

        test('should throw with the message when condition is false', function() {
            expect(function() {
                assert(false, 'Custom error message');
            }).toThrow('Custom error message');
            expect(function() {
                assert(1 > 2, 'Math is broken');
            }).toThrow('Math is broken');
            expect(function() {
                assert(('world' as string) === 'hello', 'The strings differ');
            }).toThrow('The strings differ');
            expect(function() {
                assert([].length > 0, 'The array is empty');
            }).toThrow('The array is empty');
        });

        test('should fall back to a generic message when the message is empty', function() {
            expect(function() {
                assert(false, '');
            }).toThrow('Assertion failed');
        });

        test('should check truthiness of conditions that are not booleans', function() {
            expect(function() {
                assert('text', 'A non-empty string is truthy.');
            }).not.toThrow();
            expect(function() {
                assert({}, 'An object is truthy.');
            }).not.toThrow();
            expect(function() {
                assert(Infinity, 'Infinity is truthy.');
            }).not.toThrow();

            expect(function() {
                assert(0, 'Zero is falsy');
            }).toThrow('Zero is falsy');
            expect(function() {
                assert('', 'The empty string is falsy');
            }).toThrow('The empty string is falsy');
            expect(function() {
                assert(null, 'Null is falsy');
            }).toThrow('Null is falsy');
            expect(function() {
                assert(undefined, 'Undefined is falsy');
            }).toThrow('Undefined is falsy');
            expect(function() {
                assert(Number.NaN, 'Not a number is falsy');
            }).toThrow('Not a number is falsy');
        });

        test('should narrow a maybe-missing value to present', function() {
            const values: (string | undefined)[] = ['hello'];
            const firstValue = values[0];
            assert(firstValue !== undefined, 'The array literal above holds one string.');

            // This line compiles only because assert narrowed firstValue from `string | undefined` to `string`.
            const narrowedValue: string = firstValue;
            expect(narrowedValue.length).toBe(5);
        });

        test('should narrow a union through a type check', function() {
            const value: unknown = 'hello';
            assert(typeof value === 'string', 'The value above is a string literal.');

            // This line compiles only because assert narrowed value from `unknown` to `string`.
            const narrowedValue: string = value;
            expect(narrowedValue.toUpperCase()).toBe('HELLO');
        });

        test('should require a message', function() {
            // This line compiles only while the message parameter is required: an optional parameter
            // would admit undefined, and the conditional type would resolve to false.
            const messageIsRequired: undefined extends Parameters<typeof assert>[1] ? false : true = true;
            expect(messageIsRequired).toBe(true);
        });

        test('should throw Error instances with the message', function() {
            const customMessage = 'Custom assertion error';
            let caughtError: unknown;
            try {
                assert(false, customMessage);
            }
            catch(error: unknown) {
                caughtError = error;
            }
            expect(caughtError).toBeInstanceOf(Error);
            expect((caughtError as Error).message).toBe(customMessage);
        });

        test('should handle multiline and special character messages', function() {
            const multilineMessage = 'This is a multiline\nerror message\nwith details';
            expect(function() {
                assert(false, multilineMessage);
            }).toThrow(multilineMessage);

            const specialMessage = 'Error: assertion failed! @#$%^&*()';
            expect(function() {
                assert(false, specialMessage);
            }).toThrow(specialMessage);
        });

        test('should report the first failing assertion in a loop', function() {
            expect(function() {
                [1, 2, 3].forEach(function(numberValue) {
                    assert(numberValue > 0, `Number ${numberValue} should be positive`);
                });
            }).not.toThrow();

            expect(function() {
                [1, 2, -3, 4].forEach(function(numberValue) {
                    assert(numberValue > 0, `Number ${numberValue} should be positive`);
                });
            }).toThrow('Number -3 should be positive');
        });
    });

    describe('required', function() {
        test('should return the value when it is present', function() {
            expect(required('hello', 'The literal is a string.')).toBe('hello');
            expect(required(42, 'The literal is a number.')).toBe(42);

            const object = { name: 'test' };
            expect(required(object, 'The object literal is present.')).toBe(object);
        });

        test('should pass falsy values that are present', function() {
            expect(required(0, 'Zero is a present number.')).toBe(0);
            expect(required('', 'The empty string is a present string.')).toBe('');
            expect(required(false, 'False is a present boolean.')).toBe(false);
            expect(required(Number.NaN, 'Not a number is a present number.')).toBeNaN();
        });

        test('should throw with the message when the value is null or undefined', function() {
            expect(function() {
                required(null, 'The value was null');
            }).toThrow('The value was null');
            expect(function() {
                required(undefined, 'The value was undefined');
            }).toThrow('The value was undefined');

            const values: number[] = [];
            expect(function() {
                required(values[0], 'The array has no first element');
            }).toThrow('The array has no first element');
        });

        test('should fall back to a generic message when the message is empty', function() {
            expect(function() {
                required(undefined, '');
            }).toThrow('Required value was missing');
        });

        test('should throw Error instances with the message', function() {
            let caughtError: unknown;
            try {
                required(undefined, 'The map has no entry for this key');
            }
            catch(error: unknown) {
                caughtError = error;
            }
            expect(caughtError).toBeInstanceOf(Error);
            expect((caughtError as Error).message).toBe('The map has no entry for this key');
        });

        test('should narrow the returned value to present', function() {
            const parts = 'alpha-beta'.split('-');

            // This line compiles only because required returns `string`, not `string | undefined`.
            const firstPart: string = required(parts[0], 'Splitting a string always yields at least one part.');
            expect(firstPart).toBe('alpha');

            const lookup = new Map<string, number>([['one', 1]]);
            // This line compiles only because required strips undefined from the map lookup's type.
            const lookedUpValue: number = required(lookup.get('one'), 'The map literal above holds the key one.');
            expect(lookedUpValue).toBe(1);
        });

        test('should require a message', function() {
            // This line compiles only while the message parameter is required.
            const messageIsRequired: undefined extends Parameters<typeof required>[1] ? false : true = true;
            expect(messageIsRequired).toBe(true);
        });
    });
});
