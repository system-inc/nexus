// Dependencies - Nexus
import type {
    DictionaryType,
    PartialDictionaryType,
    PartialRestrictedDictionaryType,
    RestrictedDictionaryType,
} from '@nexus/source/collections/Dictionary';
import { dictionaryFrom } from '@nexus/source/collections/Dictionary';
import { assert } from '@nexus/source/errors/Assert';
import { isObjectRecord } from '@nexus/source/validation/Guard';

describe('Dictionary', function() {
    describe('Type Definitions', function() {
        describe('Dictionary<T> type', function() {
            test('should accept string-to-string mappings', function() {
                const stringDict: DictionaryType<string> = {
                    key1: 'value1',
                    key2: 'value2',
                    key3: 'value3',
                };

                expect(stringDict.key1).toBe('value1');
                expect(stringDict.key2).toBe('value2');
                expect(stringDict.key3).toBe('value3');
            });

            test('should accept string-to-number mappings', function() {
                const numberDict: DictionaryType<number> = {
                    first: 1,
                    second: 2,
                    third: 3,
                };

                expect(numberDict.first).toBe(1);
                expect(numberDict.second).toBe(2);
                expect(numberDict.third).toBe(3);
            });

            test('should accept string-to-boolean mappings', function() {
                const booleanDict: DictionaryType<boolean> = {
                    enabled: true,
                    disabled: false,
                    active: true,
                };

                expect(booleanDict.enabled).toBe(true);
                expect(booleanDict.disabled).toBe(false);
                expect(booleanDict.active).toBe(true);
            });

            test('should accept string-to-object mappings', function() {
                interface UserInterface {
                    name: string;
                    age: number;
                }

                const userDict: DictionaryType<UserInterface> = {
                    user1: { name: 'Alice', age: 30 },
                    user2: { name: 'Bob', age: 25 },
                };

                expect(userDict.user1).toEqual({ name: 'Alice', age: 30 });
                expect(userDict.user2).toEqual({ name: 'Bob', age: 25 });
            });

            test('should accept string-to-array mappings', function() {
                const arrayDict: DictionaryType<string[]> = {
                    fruits: ['apple', 'banana', 'orange'],
                    colors: ['red', 'green', 'blue'],
                };

                expect(arrayDict.fruits).toEqual(['apple', 'banana', 'orange']);
                expect(arrayDict.colors).toEqual(['red', 'green', 'blue']);
            });

            test('should accept mixed value types with union types', function() {
                const mixedDict: DictionaryType<string | number | boolean> = {
                    name: 'test',
                    count: 42,
                    enabled: true,
                };

                expect(mixedDict.name).toBe('test');
                expect(mixedDict.count).toBe(42);
                expect(mixedDict.enabled).toBe(true);
            });

            test('should allow empty dictionaries', function() {
                const emptyDict: DictionaryType<string> = {};
                expect(Object.keys(emptyDict)).toHaveLength(0);
            });
        });

        describe('PartialDictionary<T> type', function() {
            test('should allow optional values', function() {
                const partialDict: PartialDictionaryType<string> = {
                    key1: 'value1',
                    key2: undefined,
                };

                expect(partialDict.key1).toBe('value1');
                expect(partialDict.key2).toBeUndefined();
            });

            test('should allow missing keys', function() {
                const partialDict: PartialDictionaryType<number> = {
                    present: 42,
                };

                expect(partialDict.present).toBe(42);
                expect(partialDict.missing).toBeUndefined();
            });

            test('should work with object values', function() {
                interface ConfigInterface {
                    enabled: boolean;
                    timeout: number;
                }

                const configurationDict: PartialDictionaryType<ConfigInterface> = {
                    production: { enabled: true, timeout: 5000 },
                    development: undefined,
                };

                expect(configurationDict.production?.enabled).toBe(true);
                expect(configurationDict.production?.timeout).toBe(5000);
                expect(configurationDict.development).toBeUndefined();
            });

            test('should allow completely empty dictionaries', function() {
                const emptyPartialDict: PartialDictionaryType<string> = {};
                expect(Object.keys(emptyPartialDict)).toHaveLength(0);
            });
        });

        describe('RestrictedDictionary<T, K> type', function() {
            test('should enforce specific keys with string literal types', function() {
                type ColorsType = 'red' | 'green' | 'blue';
                const colorDict: RestrictedDictionaryType<string, ColorsType> = {
                    red: '#FF0000',
                    green: '#00FF00',
                    blue: '#0000FF',
                };

                expect(colorDict.red).toBe('#FF0000');
                expect(colorDict.green).toBe('#00FF00');
                expect(colorDict.blue).toBe('#0000FF');
            });

            test('should work with different value types', function() {
                type MetricKeysType = 'cpu' | 'memory' | 'disk';
                const metricsDict: RestrictedDictionaryType<number, MetricKeysType> = {
                    cpu: 85.5,
                    memory: 67.2,
                    disk: 45.0,
                };

                expect(metricsDict.cpu).toBe(85.5);
                expect(metricsDict.memory).toBe(67.2);
                expect(metricsDict.disk).toBe(45.0);
            });

            test('should work with object values', function() {
                type ConfigKeysType = 'database' | 'cache';
                interface ConnectionConfigurationInterface {
                    host: string;
                    port: number;
                }

                const configurationDict: RestrictedDictionaryType<ConnectionConfigurationInterface, ConfigKeysType> = {
                    database: { host: 'localhost', port: 5432 },
                    cache: { host: 'redis-server', port: 6379 },
                };

                expect(configurationDict.database.host).toBe('localhost');
                expect(configurationDict.database.port).toBe(5432);
                expect(configurationDict.cache.host).toBe('redis-server');
                expect(configurationDict.cache.port).toBe(6379);
            });

            test('should work with single key type', function() {
                const singleKeyDict: RestrictedDictionaryType<boolean, 'enabled'> = {
                    enabled: true,
                };

                expect(singleKeyDict.enabled).toBe(true);
            });
        });

        describe('PartialRestrictedDictionary<T, K> type', function() {
            test('should allow optional values for specific keys', function() {
                type FeatureFlagsType = 'featureA' | 'featureB' | 'featureC';
                const flagsDict: PartialRestrictedDictionaryType<boolean, FeatureFlagsType> = {
                    featureA: true,
                    featureB: undefined,
                };

                expect(flagsDict.featureA).toBe(true);
                expect(flagsDict.featureB).toBeUndefined();
                expect(flagsDict.featureC).toBeUndefined();
            });

            test('should work with object values', function() {
                type ServiceKeysType = 'auth' | 'billing' | 'analytics';
                interface ServiceConfigurationInterface {
                    endpoint: string;
                    timeout: number;
                }

                const servicesDict: PartialRestrictedDictionaryType<ServiceConfigurationInterface, ServiceKeysType> = {
                    auth: { endpoint: '/auth', timeout: 3000 },
                    billing: undefined,
                };

                expect(servicesDict.auth?.endpoint).toBe('/auth');
                expect(servicesDict.auth?.timeout).toBe(3000);
                expect(servicesDict.billing).toBeUndefined();
                expect(servicesDict.analytics).toBeUndefined();
            });

            test('should allow completely empty dictionaries', function() {
                type KeysType = 'a' | 'b' | 'c';
                const emptyDict: PartialRestrictedDictionaryType<string, KeysType> = {};
                expect(Object.keys(emptyDict)).toHaveLength(0);
            });

            test('should work with union value types', function() {
                type StatusKeysType = 'success' | 'error' | 'pending';
                const statusDict: PartialRestrictedDictionaryType<string | number, StatusKeysType> = {
                    success: 'OK',
                    error: 500,
                };

                expect(statusDict.success).toBe('OK');
                expect(statusDict.error).toBe(500);
                expect(statusDict.pending).toBeUndefined();
            });
        });
    });

    describe('dictionaryFrom function', function() {
        describe('basic functionality', function() {
            test('should convert simple object to dictionary', function() {
                const input = { a: 1, b: 2, c: 3 };
                const result = dictionaryFrom(input);

                expect(result).toEqual({ a: 1, b: 2, c: 3 });
                expect(typeof result).toBe('object');
            });

            test('should handle empty objects', function() {
                const input = {};
                const result = dictionaryFrom(input);

                expect(result).toEqual({});
                expect(Object.keys(result)).toHaveLength(0);
            });

            test('should handle objects with string values', function() {
                const input = {
                    name: 'John',
                    city: 'New York',
                    country: 'USA',
                };
                const result = dictionaryFrom<string>(input);

                expect(result.name).toBe('John');
                expect(result.city).toBe('New York');
                expect(result.country).toBe('USA');
            });

            test('should handle objects with number values', function() {
                const input = { width: 100, height: 200, depth: 50 };
                const result = dictionaryFrom<number>(input);

                expect(result.width).toBe(100);
                expect(result.height).toBe(200);
                expect(result.depth).toBe(50);
            });

            test('should handle objects with boolean values', function() {
                const input = { enabled: true, visible: false, active: true };
                const result = dictionaryFrom<boolean>(input);

                expect(result.enabled).toBe(true);
                expect(result.visible).toBe(false);
                expect(result.active).toBe(true);
            });

            test('should handle objects with mixed value types', function() {
                const input = {
                    name: 'test',
                    count: 42,
                    enabled: true,
                    data: null,
                };
                const result = dictionaryFrom(input);

                expect(result.name).toBe('test');
                expect(result.count).toBe(42);
                expect(result.enabled).toBe(true);
                expect(result.data).toBe(null);
            });
        });

        describe('complex value types', function() {
            test('should handle objects with array values', function() {
                const input = {
                    fruits: ['apple', 'banana'],
                    numbers: [1, 2, 3],
                };
                const result = dictionaryFrom(input);

                expect(result.fruits).toEqual(['apple', 'banana']);
                expect(result.numbers).toEqual([1, 2, 3]);
            });

            test('should handle objects with object values', function() {
                const input = {
                    user: { name: 'Alice', age: 30 },
                    configuration: { timeout: 5000, retries: 3 },
                };
                const result = dictionaryFrom(input);

                expect(result.user).toEqual({ name: 'Alice', age: 30 });
                expect(result.configuration).toEqual({ timeout: 5000, retries: 3 });
            });

            test('should handle nested objects', function() {
                const input = {
                    level1: {
                        level2: {
                            value: 'deep',
                        },
                    },
                };
                const result = dictionaryFrom(input);

                expect(result.level1).toEqual({
                    level2: {
                        value: 'deep',
                    },
                });
            });

            test('should handle objects with function values', function() {
                const input = {
                    handler: () => 'hello',
                    processor: function(x: number) {
                        return x * 2;
                    },
                };
                const result = dictionaryFrom(input);

                expect(typeof result.handler).toBe('function');
                expect(typeof result.processor).toBe('function');
                expect((result.handler as () => string)()).toBe('hello');
                expect((result.processor as (x: number) => number)(5)).toBe(10);
            });

            test('should handle objects with undefined and null values', function() {
                const input = {
                    defined: 'value',
                    undefined,
                    null: null,
                };
                const result = dictionaryFrom(input);

                expect(result.defined).toBe('value');
                expect(result.undefined).toBeUndefined();
                expect(result.null).toBe(null);
            });
        });

        describe('edge cases', function() {
            test('should handle objects with symbol keys (filtered out)', function() {
                const symbolKey = Symbol('key');
                const input = {
                    stringKey: 'value',
                    [symbolKey]: 'symbolValue',
                };
                const result = dictionaryFrom(input);

                expect(result.stringKey).toBe('value');
                expect(result[symbolKey as unknown as keyof typeof result]).toBeUndefined();
                expect(Object.keys(result)).toEqual(['stringKey']);
            });

            test('should handle objects with non-enumerable properties (filtered out)', function() {
                const input = { visible: 'value' };
                Object.defineProperty(input, 'hidden', {
                    value: 'hiddenValue',
                    enumerable: false,
                });

                const result = dictionaryFrom(input);

                expect(result.visible).toBe('value');
                expect((result as Record<string, unknown>).hidden).toBeUndefined();
                expect(Object.keys(result)).toEqual(['visible']);
            });

            test('should handle objects with getters and setters', function() {
                const input = {
                    _value: 'internal',
                    get value() {
                        return this._value;
                    },
                    set value(value: string) {
                        this._value = value;
                    },
                    regularProperty: 'regular',
                };

                const result = dictionaryFrom(input);

                expect(result._value).toBe('internal');
                expect(result.value).toBe('internal');
                expect(result.regularProperty).toBe('regular');
            });

            test('should handle objects created with Object.create(null)', function() {
                const input: unknown = Object.create(null);
                assert(isObjectRecord(input), 'Object.create(null) always returns an object');
                input.key1 = 'value1';
                input.key2 = 'value2';

                const result = dictionaryFrom(input);

                expect(result.key1).toBe('value1');
                expect(result.key2).toBe('value2');
                expect(Object.keys(result)).toEqual(['key1', 'key2']);
            });

            test('should handle frozen objects', function() {
                const input = Object.freeze({
                    frozen: 'value',
                    another: 'test',
                });
                const result = dictionaryFrom(input);

                expect(result.frozen).toBe('value');
                expect(result.another).toBe('test');
                expect(Object.keys(result)).toEqual(['frozen', 'another']);
            });

            test('should handle sealed objects', function() {
                const input = Object.seal({ sealed: 'value', test: 123 });
                const result = dictionaryFrom(input);

                expect(result.sealed).toBe('value');
                expect(result.test).toBe(123);
                expect(Object.keys(result)).toEqual(['sealed', 'test']);
            });
        });

        describe('class instances and special objects', function() {
            test('should handle class instances', function() {
                class TestClass {
                    public prop1 = 'value1';
                    public prop2 = 42;

                    constructor(public dynamicProperty: string) {}

                    method() {
                        return 'method result';
                    }
                }

                const instance = new TestClass('dynamic');
                const result = dictionaryFrom(instance);

                expect(result.prop1).toBe('value1');
                expect(result.prop2).toBe(42);
                expect(result.dynamicProperty).toBe('dynamic');
                // Methods are not enumerable, so they won't be included
                expect((result as Record<string, unknown>).method).toBeUndefined();
                expect(Object.keys(result)).toEqual(['dynamicProperty', 'prop1', 'prop2']);
            });

            test('should handle Date objects', function() {
                const date = new Date('2023-01-01T00:00:00Z');
                const result = dictionaryFrom(date);

                // Date objects don't have enumerable properties by default
                expect(Object.keys(result)).toHaveLength(0);
            });

            test('should handle Arrays (though not recommended)', function() {
                const array = ['a', 'b', 'c'];
                const result = dictionaryFrom(array);

                expect(result['0']).toBe('a');
                expect(result['1']).toBe('b');
                expect(result['2']).toBe('c');
                expect(Object.keys(result)).toEqual(['0', '1', '2']);
            });

            test('should handle RegExp objects', function() {
                const regex = /test/gi;
                const result = dictionaryFrom(regex);

                // RegExp objects don't have enumerable properties by default
                expect(Object.keys(result)).toHaveLength(0);
            });

            test('should handle Error objects', function() {
                const error = new Error('Test error');
                const result = dictionaryFrom(error);

                // Error objects may have enumerable properties depending on the environment
                // We just check that it doesn't throw
                expect(typeof result).toBe('object');
            });
        });

        describe('return value properties', function() {
            test('should return a new object (not the same reference)', function() {
                const input = { a: 1, b: 2 };
                const result = dictionaryFrom(input);

                expect(result).not.toBe(input);
                expect(result).toEqual(input);
            });

            test('should maintain deep equality for nested objects', function() {
                const input = {
                    nested: { value: 'test' },
                    array: [1, 2, 3],
                };
                const result = dictionaryFrom(input);

                expect(result.nested).toBe(input.nested); // Same reference for nested objects
                expect(result.array).toBe(input.array); // Same reference for arrays
            });

            test('should have Object.prototype as prototype', function() {
                const input = { test: 'value' };
                const result = dictionaryFrom(input);

                expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
                expect(result.hasOwnProperty).toBeDefined();
                expect(result.toString).toBeDefined();
            });

            test('should be extensible', function() {
                const input = { existing: 'value' };
                const result = dictionaryFrom(input);

                result.newProp = 'new value';
                expect(result.newProp).toBe('new value');
                expect(Object.isExtensible(result)).toBe(true);
            });
        });

        describe('type safety', function() {
            test('should work with explicit generic type parameter', function() {
                interface UserInterface {
                    name: string;
                    age: number;
                }

                const input = {
                    user1: { name: 'Alice', age: 30 },
                    user2: { name: 'Bob', age: 25 },
                };

                const result = dictionaryFrom<UserInterface>(input);

                expect(result.user1).toEqual({ name: 'Alice', age: 30 });
                expect(result.user2).toEqual({ name: 'Bob', age: 25 });
            });

            test('should work without explicit generic type parameter', function() {
                const input = { mixed: 'value', number: 42, bool: true };
                const result = dictionaryFrom(input);

                expect(result.mixed).toBe('value');
                expect(result.number).toBe(42);
                expect(result.bool).toBe(true);
            });

            test('should work with unknown value type', function() {
                const input = { anything: 'can be here', even: [1, 2, 3] };
                const result = dictionaryFrom<unknown>(input);

                expect(result.anything).toBe('can be here');
                expect(result.even).toEqual([1, 2, 3]);
            });
        });
    });

    describe('Integration tests', function() {
        test('should work with all dictionary types together', function() {
            // Create data using dictionaryFrom
            const sourceData = { name: 'test', value: 42, enabled: true };
            const dict = dictionaryFrom<string | number | boolean>(sourceData);

            // Use as Dictionary type
            const typedDict: DictionaryType<string | number | boolean> = dict;
            expect(typedDict.name).toBe('test');
            expect(typedDict.value).toBe(42);
            expect(typedDict.enabled).toBe(true);

            // Convert to partial dictionary
            const partialDict: PartialDictionaryType<string | number | boolean> = {
                ...dict,
                optional: undefined,
            };
            expect(partialDict.name).toBe('test');
            expect(partialDict.optional).toBeUndefined();
        });

        test('should work in practical scenarios', function() {
            // Configuration management scenario
            type ConfigKeysType = 'database' | 'cache' | 'logging';

            interface ConfigValueInterface {
                host: string;
                port: number;
                enabled: boolean;
            }

            const rawConfiguration = {
                database: { host: 'localhost', port: 5432, enabled: true },
                cache: { host: 'redis', port: 6379, enabled: true },
                logging: { host: 'logserver', port: 514, enabled: false },
            };

            // Convert to dictionary
            const configurationDict = dictionaryFrom<ConfigValueInterface>(rawConfiguration);

            // Use as restricted dictionary
            const restrictedConfiguration: RestrictedDictionaryType<ConfigValueInterface, ConfigKeysType> =
                configurationDict as RestrictedDictionaryType<ConfigValueInterface, ConfigKeysType>;

            expect(restrictedConfiguration.database.host).toBe('localhost');
            expect(restrictedConfiguration.cache.port).toBe(6379);
            expect(restrictedConfiguration.logging.enabled).toBe(false);

            // Create partial version for overrides
            const overrides: PartialRestrictedDictionaryType<ConfigValueInterface, ConfigKeysType> = {
                database: { host: 'prod-db', port: 5432, enabled: true },
            };

            expect(overrides.database?.host).toBe('prod-db');
            expect(overrides.cache).toBeUndefined();
        });

        test('should handle complex transformation pipelines', function() {
            // Start with complex object
            const complexInput = {
                users: {
                    admin: {
                        name: 'Admin',
                        permissions: ['read', 'write', 'delete'],
                    },
                    user: { name: 'User', permissions: ['read'] },
                },
                settings: {
                    theme: 'dark',
                    notifications: true,
                    timeout: 30000,
                },
            };

            // Transform to dictionary
            const dict = dictionaryFrom(complexInput);

            // Verify structure is preserved
            expect((dict.users as Record<string, unknown>).admin).toEqual({
                name: 'Admin',
                permissions: ['read', 'write', 'delete'],
            });
            expect((dict.users as Record<string, unknown>).user).toEqual({
                name: 'User',
                permissions: ['read'],
            });
            expect(dict.settings).toEqual({
                theme: 'dark',
                notifications: true,
                timeout: 30000,
            });

            // Can be used as different dictionary types
            const typedDict: DictionaryType<unknown> = dict;
            const partialDict: PartialDictionaryType<unknown> = {
                ...dict,
                extra: undefined,
            };

            expect(Object.keys(typedDict)).toEqual(['users', 'settings']);
            expect(partialDict.extra).toBeUndefined();
        });
    });
});
