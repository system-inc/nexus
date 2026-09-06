// Dependencies - Nexus
import { assert } from '@nexus/source/errors/Assert';

describe('Assert Utilities', function() {
    describe('assert', function() {
        test('should not throw when condition is true', function() {
            expect(function() {
                assert(true);
            }).not.toThrow();
            expect(function() {
                assert(1 > 0);
            }).not.toThrow();
            expect(function() {
                assert('hello' === 'hello');
            }).not.toThrow();
            expect(function() {
                assert([1, 2, 3].length === 3);
            }).not.toThrow();
        });

        test('should throw with default message when condition is false', function() {
            expect(function() {
                assert(false);
            }).toThrow('Assertion failed');
            expect(function() {
                assert(1 > 2);
            }).toThrow('Assertion failed');
            expect(function() {
                assert(('world' as string) === 'hello');
            }).toThrow('Assertion failed');
            expect(function() {
                assert([].length > 0);
            }).toThrow('Assertion failed');
        });

        test('should throw with custom message when provided', function() {
            expect(function() {
                assert(false, 'Custom error message');
            }).toThrow('Custom error message');
            expect(function() {
                assert(1 > 2, 'Math is broken');
            }).toThrow('Math is broken');
            expect(function() {
                assert(false, 'Value should not be null');
            }).toThrow('Value should not be null');
        });

        test('should handle truthy expressions correctly', function() {
            expect(function() {
                assert(1 > 0);
            }).not.toThrow();
            expect(function() {
                assert('test'.length > 0);
            }).not.toThrow();
            expect(function() {
                assert([1].length > 0);
            }).not.toThrow();
            expect(function() {
                assert(typeof {} === 'object');
            }).not.toThrow();
            expect(function() {
                assert(Infinity > 0);
            }).not.toThrow();
            expect(function() {
                assert(-1 < 0);
            }).not.toThrow();
        });

        test('should handle falsy expressions correctly', function() {
            expect(function() {
                assert(0 > 1);
            }).toThrow('Assertion failed');
            expect(function() {
                assert(''.length > 0);
            }).toThrow('Assertion failed');

            const nullValue: null | string = null;
            const undefinedValue: undefined | string = undefined;
            expect(function() {
                assert(nullValue === 'test');
            }).toThrow('Assertion failed');
            expect(function() {
                assert(undefinedValue === 'test');
            }).toThrow('Assertion failed');
            expect(function() {
                assert(!isNaN(Number('hello')));
            }).toThrow('Assertion failed');
        });

        test('should handle boolean expressions', function() {
            const object = { value: 42 };

            expect(function() {
                assert(object.value === 42);
            }).not.toThrow();
            expect(function() {
                assert(object.value !== 42);
            }).toThrow();
            expect(function() {
                assert(object.value > 40);
            }).not.toThrow();
            expect(function() {
                assert(object.value < 40);
            }).toThrow();
        });

        test('should handle undefined message parameter', function() {
            expect(function() {
                assert(false, undefined);
            }).toThrow('Assertion failed');
        });

        test('should handle empty string message', function() {
            expect(function() {
                assert(false, '');
            }).toThrow('Assertion failed');
        });

        test('should handle multiline custom messages', function() {
            const multilineMessage = 'This is a multiline\nerror message\nwith details';
            expect(function() {
                assert(false, multilineMessage);
            }).toThrow(multilineMessage);
        });

        test('should handle special characters in custom messages', function() {
            const specialMessage = 'Error: assertion failed! @#$%^&*()';
            expect(function() {
                assert(false, specialMessage);
            }).toThrow(specialMessage);
        });

        test('should throw Error instances', function() {
            try {
                assert(false);
            }
            catch(error: unknown) {
                expect(error).toBeInstanceOf(Error);
                expect((error as Error).message).toBe('Assertion failed');
            }
        });

        test('should throw Error instances with custom message', function() {
            const customMessage = 'Custom assertion error';
            try {
                assert(false, customMessage);
            }
            catch(error: unknown) {
                expect(error).toBeInstanceOf(Error);
                expect((error as Error).message).toBe(customMessage);
            }
        });

        test('should work with complex boolean expressions', function() {
            const array = [1, 2, 3, 4, 5];

            expect(function() {
                assert(array.includes(3));
            }).not.toThrow();
            expect(function() {
                assert(array.includes(10));
            }).toThrow();
            expect(function() {
                assert(array.every((x) => x > 0));
            }).not.toThrow();
            expect(function() {
                assert(array.every((x) => x > 3));
            }).toThrow();
            expect(function() {
                assert(array.some((x) => x > 3));
            }).not.toThrow();
            expect(function() {
                assert(array.some((x) => x > 10));
            }).toThrow();
        });

        test('should work with function calls returning booleans', function() {
            const isEven = (value: number) => value % 2 === 0;
            const isPositive = (value: number) => value > 0;

            expect(function() {
                assert(isEven(4));
            }).not.toThrow();
            expect(function() {
                assert(isEven(3));
            }).toThrow();
            expect(function() {
                assert(isPositive(5));
            }).not.toThrow();
            expect(function() {
                assert(isPositive(-1));
            }).toThrow();
        });

        test('should handle assertions in loops and iterations', function() {
            const numbers = [1, 2, 3, 4, 5];

            expect(function() {
                numbers.forEach(function(numberValue) {
                    assert(numberValue > 0, `Number ${numberValue} should be positive`);
                });
            }).not.toThrow();

            expect(function() {
                [1, 2, -3, 4].forEach(function(numberValue) {
                    assert(numberValue > 0, `Number ${numberValue} should be positive`);
                });
            }).toThrow('Number -3 should be positive');
        });

        test('should work with type guards and type checking', function() {
            const value: unknown = 'hello';

            expect(function() {
                assert(typeof value === 'string');
            }).not.toThrow();
            expect(function() {
                assert(typeof value === 'number');
            }).toThrow();

            const object: Record<string, unknown> = { name: 'test' };
            expect(function() {
                assert('name' in object);
            }).not.toThrow();
            expect(function() {
                assert('age' in object);
            }).toThrow();
        });

        test('should handle promise-related assertions (synchronous)', function() {
            const promise = Promise.resolve(42);

            expect(function() {
                assert(promise instanceof Promise);
            }).not.toThrow();
            expect(function() {
                assert(typeof promise.then === 'function');
            }).not.toThrow();
        });

        test('should work with regex and pattern matching', function() {
            const email = 'test@example.com';
            const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

            expect(function() {
                assert(emailPattern.test(email));
            }).not.toThrow();
            expect(function() {
                assert(emailPattern.test('invalid-email'));
            }).toThrow();
        });

        test('should handle nested object property assertions', function() {
            const user = {
                profile: {
                    settings: {
                        notifications: true,
                    },
                },
            };

            expect(function() {
                assert(user.profile.settings.notifications);
            }).not.toThrow();
            expect(function() {
                assert(!user.profile.settings.notifications);
            }).toThrow();
        });

        test('should work in practical scenarios', function() {
            // Configuration validation
            const configuration = { apiUrl: 'https://api.example.com', timeout: 5000 };
            expect(function() {
                assert(configuration.apiUrl.startsWith('https://'), 'API URL must use HTTPS');
                assert(configuration.timeout > 0, 'Timeout must be positive');
            }).not.toThrow();

            // Array bounds checking
            const items = ['a', 'b', 'c'];
            const index = 1;
            expect(function() {
                assert(index >= 0 && index < items.length, `Index ${index} out of bounds`);
            }).not.toThrow();

            // State validation
            const state = { isLoading: false, data: [1, 2, 3] };
            expect(function() {
                assert(!state.isLoading, 'Cannot access data while loading');
                assert(state.data.length > 0, 'Data should not be empty');
            }).not.toThrow();
        });
    });
});
