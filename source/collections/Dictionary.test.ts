// Dependencies - Nexus
import type {
    DictionaryType,
    PartialDictionaryType,
    PartialRestrictedDictionaryType,
    RestrictedDictionaryType,
} from '@nexus/source/collections/Dictionary';
import { dictionaryFrom } from '@nexus/source/collections/Dictionary';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { isObjectRecord } from '@nexus/source/validation/Guard';

Test.group('Dictionary', function() {
    Test.group('Type Definitions', function() {
        Test.group('Dictionary<T> type', function() {
            Test.case('accepts string-to-string mappings', function() {
                const stringDict: DictionaryType<string> = {
                    key1: 'value1',
                    key2: 'value2',
                    key3: 'value3',
                };

                Assert.equal(stringDict.key1, 'value1');
                Assert.equal(stringDict.key2, 'value2');
                Assert.equal(stringDict.key3, 'value3');
            });

            Test.case('accepts string-to-number mappings', function() {
                const numberDict: DictionaryType<number> = {
                    first: 1,
                    second: 2,
                    third: 3,
                };

                Assert.equal(numberDict.first, 1);
                Assert.equal(numberDict.second, 2);
                Assert.equal(numberDict.third, 3);
            });

            Test.case('accepts string-to-boolean mappings', function() {
                const booleanDict: DictionaryType<boolean> = {
                    enabled: true,
                    disabled: false,
                    active: true,
                };

                Assert.equal(booleanDict.enabled, true);
                Assert.equal(booleanDict.disabled, false);
                Assert.equal(booleanDict.active, true);
            });

            Test.case('accepts string-to-object mappings', function() {
                interface UserInterface {
                    name: string;
                    age: number;
                }

                const userDict: DictionaryType<UserInterface> = {
                    user1: { name: 'Alice', age: 30 },
                    user2: { name: 'Bob', age: 25 },
                };

                Assert.equal(userDict.user1, { name: 'Alice', age: 30 });
                Assert.equal(userDict.user2, { name: 'Bob', age: 25 });
            });

            Test.case('accepts string-to-array mappings', function() {
                const arrayDict: DictionaryType<string[]> = {
                    fruits: ['apple', 'banana', 'orange'],
                    colors: ['red', 'green', 'blue'],
                };

                Assert.equal(arrayDict.fruits, ['apple', 'banana', 'orange']);
                Assert.equal(arrayDict.colors, ['red', 'green', 'blue']);
            });

            Test.case('accepts mixed value types with union types', function() {
                const mixedDict: DictionaryType<string | number | boolean> = {
                    name: 'test',
                    count: 42,
                    enabled: true,
                };

                Assert.equal(mixedDict.name, 'test');
                Assert.equal(mixedDict.count, 42);
                Assert.equal(mixedDict.enabled, true);
            });

            Test.case('allows empty dictionaries', function() {
                const emptyDict: DictionaryType<string> = {};
                Assert.count(Object.keys(emptyDict), 0);
            });
        });

        Test.group('PartialDictionary<T> type', function() {
            Test.case('allows optional values', function() {
                const partialDict: PartialDictionaryType<string> = {
                    key1: 'value1',
                    key2: undefined,
                };

                Assert.equal(partialDict.key1, 'value1');
                Assert.missing(partialDict.key2);
            });

            Test.case('allows missing keys', function() {
                const partialDict: PartialDictionaryType<number> = {
                    present: 42,
                };

                Assert.equal(partialDict.present, 42);
                Assert.missing(partialDict.missing);
            });

            Test.case('works with object values', function() {
                interface ConfigInterface {
                    enabled: boolean;
                    timeout: number;
                }

                const configurationDict: PartialDictionaryType<ConfigInterface> = {
                    production: { enabled: true, timeout: 5000 },
                    development: undefined,
                };

                Assert.equal(configurationDict.production?.enabled, true);
                Assert.equal(configurationDict.production?.timeout, 5000);
                Assert.missing(configurationDict.development);
            });

            Test.case('allows completely empty dictionaries', function() {
                const emptyPartialDict: PartialDictionaryType<string> = {};
                Assert.count(Object.keys(emptyPartialDict), 0);
            });
        });

        Test.group('RestrictedDictionary<T, K> type', function() {
            Test.case('enforces specific keys with string literal types', function() {
                type ColorsType = 'red' | 'green' | 'blue';
                const colorDict: RestrictedDictionaryType<string, ColorsType> = {
                    red: '#FF0000',
                    green: '#00FF00',
                    blue: '#0000FF',
                };

                Assert.equal(colorDict.red, '#FF0000');
                Assert.equal(colorDict.green, '#00FF00');
                Assert.equal(colorDict.blue, '#0000FF');
            });

            Test.case('works with different value types', function() {
                type MetricKeysType = 'cpu' | 'memory' | 'disk';
                const metricsDict: RestrictedDictionaryType<number, MetricKeysType> = {
                    cpu: 85.5,
                    memory: 67.2,
                    disk: 45.0,
                };

                Assert.equal(metricsDict.cpu, 85.5);
                Assert.equal(metricsDict.memory, 67.2);
                Assert.equal(metricsDict.disk, 45.0);
            });

            Test.case('works with object values', function() {
                type ConfigKeysType = 'database' | 'cache';
                interface ConnectionConfigurationInterface {
                    host: string;
                    port: number;
                }

                const configurationDict: RestrictedDictionaryType<ConnectionConfigurationInterface, ConfigKeysType> = {
                    database: { host: 'localhost', port: 5432 },
                    cache: { host: 'redis-server', port: 6379 },
                };

                Assert.equal(configurationDict.database.host, 'localhost');
                Assert.equal(configurationDict.database.port, 5432);
                Assert.equal(configurationDict.cache.host, 'redis-server');
                Assert.equal(configurationDict.cache.port, 6379);
            });

            Test.case('works with single key type', function() {
                const singleKeyDict: RestrictedDictionaryType<boolean, 'enabled'> = {
                    enabled: true,
                };

                Assert.equal(singleKeyDict.enabled, true);
            });
        });

        Test.group('PartialRestrictedDictionary<T, K> type', function() {
            Test.case('allows optional values for specific keys', function() {
                type FeatureFlagsType = 'featureA' | 'featureB' | 'featureC';
                const flagsDict: PartialRestrictedDictionaryType<boolean, FeatureFlagsType> = {
                    featureA: true,
                    featureB: undefined,
                };

                Assert.equal(flagsDict.featureA, true);
                Assert.missing(flagsDict.featureB);
                Assert.missing(flagsDict.featureC);
            });

            Test.case('works with object values', function() {
                type ServiceKeysType = 'auth' | 'billing' | 'analytics';
                interface ServiceConfigurationInterface {
                    endpoint: string;
                    timeout: number;
                }

                const servicesDict: PartialRestrictedDictionaryType<ServiceConfigurationInterface, ServiceKeysType> = {
                    auth: { endpoint: '/auth', timeout: 3000 },
                    billing: undefined,
                };

                Assert.equal(servicesDict.auth?.endpoint, '/auth');
                Assert.equal(servicesDict.auth?.timeout, 3000);
                Assert.missing(servicesDict.billing);
                Assert.missing(servicesDict.analytics);
            });

            Test.case('allows completely empty dictionaries', function() {
                type KeysType = 'a' | 'b' | 'c';
                const emptyDict: PartialRestrictedDictionaryType<string, KeysType> = {};
                Assert.count(Object.keys(emptyDict), 0);
            });

            Test.case('works with union value types', function() {
                type StatusKeysType = 'success' | 'error' | 'pending';
                const statusDict: PartialRestrictedDictionaryType<string | number, StatusKeysType> = {
                    success: 'OK',
                    error: 500,
                };

                Assert.equal(statusDict.success, 'OK');
                Assert.equal(statusDict.error, 500);
                Assert.missing(statusDict.pending);
            });
        });
    });

    Test.group('dictionaryFrom function', function() {
        Test.group('basic functionality', function() {
            Test.case('converts simple object to dictionary', function() {
                const input = { a: 1, b: 2, c: 3 };
                const result = dictionaryFrom(input);

                Assert.equal(result, { a: 1, b: 2, c: 3 });
                Assert.equal(typeof result, 'object');
            });

            Test.case('handles empty objects', function() {
                const input = {};
                const result = dictionaryFrom(input);

                Assert.equal(result, {});
                Assert.count(Object.keys(result), 0);
            });

            Test.case('handles objects with string values', function() {
                const input = {
                    name: 'John',
                    city: 'New York',
                    country: 'USA',
                };
                const result = dictionaryFrom<string>(input);

                Assert.equal(result.name, 'John');
                Assert.equal(result.city, 'New York');
                Assert.equal(result.country, 'USA');
            });

            Test.case('handles objects with number values', function() {
                const input = { width: 100, height: 200, depth: 50 };
                const result = dictionaryFrom<number>(input);

                Assert.equal(result.width, 100);
                Assert.equal(result.height, 200);
                Assert.equal(result.depth, 50);
            });

            Test.case('handles objects with boolean values', function() {
                const input = { enabled: true, visible: false, active: true };
                const result = dictionaryFrom<boolean>(input);

                Assert.equal(result.enabled, true);
                Assert.equal(result.visible, false);
                Assert.equal(result.active, true);
            });

            Test.case('handles objects with mixed value types', function() {
                const input = {
                    name: 'test',
                    count: 42,
                    enabled: true,
                    data: null,
                };
                const result = dictionaryFrom(input);

                Assert.equal(result.name, 'test');
                Assert.equal(result.count, 42);
                Assert.equal(result.enabled, true);
                Assert.equal(result.data, null);
            });
        });

        Test.group('complex value types', function() {
            Test.case('handles objects with array values', function() {
                const input = {
                    fruits: ['apple', 'banana'],
                    numbers: [1, 2, 3],
                };
                const result = dictionaryFrom(input);

                Assert.equal(result.fruits, ['apple', 'banana']);
                Assert.equal(result.numbers, [1, 2, 3]);
            });

            Test.case('handles objects with object values', function() {
                const input = {
                    user: { name: 'Alice', age: 30 },
                    configuration: { timeout: 5000, retries: 3 },
                };
                const result = dictionaryFrom(input);

                Assert.equal(result.user, { name: 'Alice', age: 30 });
                Assert.equal(result.configuration, { timeout: 5000, retries: 3 });
            });

            Test.case('handles nested objects', function() {
                const input = {
                    level1: {
                        level2: {
                            value: 'deep',
                        },
                    },
                };
                const result = dictionaryFrom(input);

                Assert.equal(result.level1, {
                    level2: {
                        value: 'deep',
                    },
                });
            });

            Test.case('handles objects with function values', function() {
                const input = {
                    handler: () => 'hello',
                    processor: function(x: number) {
                        return x * 2;
                    },
                };
                const result = dictionaryFrom(input);

                Assert.equal(typeof result.handler, 'function');
                Assert.equal(typeof result.processor, 'function');
                Assert.equal((result.handler as () => string)(), 'hello');
                Assert.equal((result.processor as (x: number) => number)(5), 10);
            });

            Test.case('handles objects with undefined and null values', function() {
                const input = {
                    defined: 'value',
                    undefined,
                    null: null,
                };
                const result = dictionaryFrom(input);

                Assert.equal(result.defined, 'value');
                Assert.equal(result.undefined, undefined);
                Assert.equal(result.null, null);
            });
        });

        Test.group('edge cases', function() {
            Test.case('handles objects with symbol keys (filtered out)', function() {
                const symbolKey = Symbol('key');
                const input = {
                    stringKey: 'value',
                    [symbolKey]: 'symbolValue',
                };
                const result = dictionaryFrom(input);

                Assert.equal(result.stringKey, 'value');
                Assert.equal(result[symbolKey as unknown as keyof typeof result], undefined);
                Assert.equal(Object.keys(result), ['stringKey']);
            });

            Test.case('handles objects with non-enumerable properties (filtered out)', function() {
                const input = { visible: 'value' };
                Object.defineProperty(input, 'hidden', {
                    value: 'hiddenValue',
                    enumerable: false,
                });

                const result = dictionaryFrom(input);

                Assert.equal(result.visible, 'value');
                Assert.equal((result as Record<string, unknown>).hidden, undefined);
                Assert.equal(Object.keys(result), ['visible']);
            });

            Test.case('handles objects with getters and setters', function() {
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

                Assert.equal(result._value, 'internal');
                Assert.equal(result.value, 'internal');
                Assert.equal(result.regularProperty, 'regular');
            });

            Test.case('handles objects created with Object.create(null)', function() {
                const input: unknown = Object.create(null);
                Assert.true(isObjectRecord(input), 'Object.create(null) always returns an object');
                input.key1 = 'value1';
                input.key2 = 'value2';

                const result = dictionaryFrom(input);

                Assert.equal(result.key1, 'value1');
                Assert.equal(result.key2, 'value2');
                Assert.equal(Object.keys(result), ['key1', 'key2']);
            });

            Test.case('handles frozen objects', function() {
                const input = Object.freeze({
                    frozen: 'value',
                    another: 'test',
                });
                const result = dictionaryFrom(input);

                Assert.equal(result.frozen, 'value');
                Assert.equal(result.another, 'test');
                Assert.equal(Object.keys(result), ['frozen', 'another']);
            });

            Test.case('handles sealed objects', function() {
                const input = Object.seal({ sealed: 'value', test: 123 });
                const result = dictionaryFrom(input);

                Assert.equal(result.sealed, 'value');
                Assert.equal(result.test, 123);
                Assert.equal(Object.keys(result), ['sealed', 'test']);
            });
        });

        Test.group('class instances and special objects', function() {
            Test.case('handles class instances', function() {
                class TestClass {
                    public dynamicProperty: string;
                    public prop1 = 'value1';
                    public prop2 = 42;

                    constructor(dynamicProperty: string) {
                        this.dynamicProperty = dynamicProperty;
                    }

                    method() {
                        return 'method result';
                    }
                }

                const instance = new TestClass('dynamic');
                const result = dictionaryFrom(instance);

                Assert.equal(result.prop1, 'value1');
                Assert.equal(result.prop2, 42);
                Assert.equal(result.dynamicProperty, 'dynamic');
                // Methods are not enumerable, so they won't be included
                Assert.equal((result as Record<string, unknown>).method, undefined);
                Assert.equal(Object.keys(result), ['dynamicProperty', 'prop1', 'prop2']);
            });

            Test.case('handles Date objects', function() {
                const date = new Date('2023-01-01T00:00:00Z');
                const result = dictionaryFrom(date);

                // Date objects don't have enumerable properties by default
                Assert.count(Object.keys(result), 0);
            });

            Test.case('handles Arrays (though not recommended)', function() {
                const array = ['a', 'b', 'c'];
                const result = dictionaryFrom(array);

                Assert.equal(result['0'], 'a');
                Assert.equal(result['1'], 'b');
                Assert.equal(result['2'], 'c');
                Assert.equal(Object.keys(result), ['0', '1', '2']);
            });

            Test.case('handles RegExp objects', function() {
                const regex = /test/gi;
                const result = dictionaryFrom(regex);

                // RegExp objects don't have enumerable properties by default
                Assert.count(Object.keys(result), 0);
            });

            Test.case('handles Error objects', function() {
                const error = new Error('Test error');
                const result = dictionaryFrom(error);

                // Error objects may have enumerable properties depending on the environment
                // We just check that it doesn't throw
                Assert.equal(typeof result, 'object');
            });
        });

        Test.group('return value properties', function() {
            Test.case('returns a new object (not the same reference)', function() {
                const input = { a: 1, b: 2 };
                const result = dictionaryFrom(input);

                Assert.notSame(result, input);
                Assert.equal(result, input);
            });

            Test.case('maintains deep equality for nested objects', function() {
                const input = {
                    nested: { value: 'test' },
                    array: [1, 2, 3],
                };
                const result = dictionaryFrom(input);

                Assert.equal(result.nested, input.nested); // Same reference for nested objects
                Assert.equal(result.array, input.array); // Same reference for arrays
            });

            Test.case('has Object.prototype as prototype', function() {
                const input = { test: 'value' };
                const result = dictionaryFrom(input);

                Assert.equal(Object.getPrototypeOf(result), Object.prototype);
                Assert.notEqual(result.hasOwnProperty, undefined);
                Assert.notEqual(result.toString, undefined);
            });

            Test.case('is extensible', function() {
                const input = { existing: 'value' };
                const result = dictionaryFrom(input);

                result.newProp = 'new value';
                Assert.equal(result.newProp, 'new value');
                Assert.equal(Object.isExtensible(result), true);
            });
        });

        Test.group('type safety', function() {
            Test.case('works with explicit generic type parameter', function() {
                interface UserInterface {
                    name: string;
                    age: number;
                }

                const input = {
                    user1: { name: 'Alice', age: 30 },
                    user2: { name: 'Bob', age: 25 },
                };

                const result = dictionaryFrom<UserInterface>(input);

                Assert.equal(result.user1, { name: 'Alice', age: 30 });
                Assert.equal(result.user2, { name: 'Bob', age: 25 });
            });

            Test.case('works without explicit generic type parameter', function() {
                const input = { mixed: 'value', number: 42, bool: true };
                const result = dictionaryFrom(input);

                Assert.equal(result.mixed, 'value');
                Assert.equal(result.number, 42);
                Assert.equal(result.bool, true);
            });

            Test.case('works with unknown value type', function() {
                const input = { anything: 'can be here', even: [1, 2, 3] };
                const result = dictionaryFrom<unknown>(input);

                Assert.equal(result.anything, 'can be here');
                Assert.equal(result.even, [1, 2, 3]);
            });
        });
    });

    Test.group('Integration tests', function() {
        Test.case('works with all dictionary types together', function() {
            // Create data using dictionaryFrom
            const sourceData = { name: 'test', value: 42, enabled: true };
            const dict = dictionaryFrom<string | number | boolean>(sourceData);

            // Use as Dictionary type
            const typedDict: DictionaryType<string | number | boolean> = dict;
            Assert.equal(typedDict.name, 'test');
            Assert.equal(typedDict.value, 42);
            Assert.equal(typedDict.enabled, true);

            // Convert to partial dictionary
            const partialDict: PartialDictionaryType<string | number | boolean> = {
                ...dict,
                optional: undefined,
            };
            Assert.equal(partialDict.name, 'test');
            Assert.missing(partialDict.optional);
        });

        Test.case('works in practical scenarios', function() {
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

            Assert.equal(restrictedConfiguration.database.host, 'localhost');
            Assert.equal(restrictedConfiguration.cache.port, 6379);
            Assert.equal(restrictedConfiguration.logging.enabled, false);

            // Create partial version for overrides
            const overrides: PartialRestrictedDictionaryType<ConfigValueInterface, ConfigKeysType> = {
                database: { host: 'prod-db', port: 5432, enabled: true },
            };

            Assert.equal(overrides.database?.host, 'prod-db');
            Assert.missing(overrides.cache);
        });

        Test.case('handles complex transformation pipelines', function() {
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
            Assert.equal((dict.users as Record<string, unknown>).admin, {
                name: 'Admin',
                permissions: ['read', 'write', 'delete'],
            });
            Assert.equal((dict.users as Record<string, unknown>).user, {
                name: 'User',
                permissions: ['read'],
            });
            Assert.equal(dict.settings, {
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

            Assert.equal(Object.keys(typedDict), ['users', 'settings']);
            Assert.equal(partialDict.extra, undefined);
        });
    });
});
