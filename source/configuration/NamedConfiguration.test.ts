// Dependencies - Nexus
import type { NamedConfigurationType } from '@nexus/source/configuration/NamedConfiguration';
import { DefaultConfigurationKey, namedConfigurationGetValue } from '@nexus/source/configuration/NamedConfiguration';

describe('NamedConfiguration', function() {
    describe('DefaultConfigurationKey', function() {
        test('should be "@default"', function() {
            expect(DefaultConfigurationKey).toBe('@default');
        });

        test('should be a string constant', function() {
            expect(typeof DefaultConfigurationKey).toBe('string');
        });

        test('should be immutable', function() {
            const originalValue = DefaultConfigurationKey;
            // In TypeScript/JavaScript, const variables cannot be reassigned
            // This test verifies the constant nature of the export
            expect(DefaultConfigurationKey).toBe(originalValue);
            expect(DefaultConfigurationKey).toBe('@default');
        });
    });

    describe('NamedConfiguration type', function() {
        test('should allow string keys with typed values', function() {
            const configuration: NamedConfigurationType<string> = {
                development: 'dev-value',
                production: 'prod-value',
                [DefaultConfigurationKey]: 'default-value',
            };

            expect(configuration.development).toBe('dev-value');
            expect(configuration.production).toBe('prod-value');
            expect(configuration[DefaultConfigurationKey]).toBe('default-value');
        });

        test('should allow undefined values', function() {
            const configuration: NamedConfigurationType<string> = {
                development: 'dev-value',
                production: undefined,
                [DefaultConfigurationKey]: 'default-value',
            };

            expect(configuration.development).toBe('dev-value');
            expect(configuration.production).toBeUndefined();
            expect(configuration[DefaultConfigurationKey]).toBe('default-value');
        });

        test('should work with complex object types', function() {
            interface DatabaseConfigurationInterface {
                host: string;
                port: number;
                database: string;
            }

            const configuration: NamedConfigurationType<DatabaseConfigurationInterface> = {
                development: {
                    host: 'localhost',
                    port: 5432,
                    database: 'dev_db',
                },
                production: {
                    host: 'prod.example.com',
                    port: 5432,
                    database: 'prod_db',
                },
                [DefaultConfigurationKey]: {
                    host: 'default.example.com',
                    port: 3306,
                    database: 'default_db',
                },
            };

            expect(configuration.development?.host).toBe('localhost');
            expect(configuration.production?.port).toBe(5432);
            expect(configuration[DefaultConfigurationKey]?.database).toBe('default_db');
        });

        test('should work with primitive types', function() {
            const numberConfiguration: NamedConfigurationType<number> = {
                development: 3000,
                production: 8080,
                [DefaultConfigurationKey]: 80,
            };

            const booleanConfiguration: NamedConfigurationType<boolean> = {
                development: true,
                production: false,
                [DefaultConfigurationKey]: true,
            };

            expect(numberConfiguration.development).toBe(3000);
            expect(booleanConfiguration.production).toBe(false);
        });

        test('should allow empty configuration', function() {
            const configuration: NamedConfigurationType<string> = {};
            expect(Object.keys(configuration)).toHaveLength(0);
        });

        test('should allow only default configuration', function() {
            const configuration: NamedConfigurationType<string> = {
                [DefaultConfigurationKey]: 'only-default',
            };

            expect(configuration[DefaultConfigurationKey]).toBe('only-default');
            expect(Object.keys(configuration)).toHaveLength(1);
        });
    });

    describe('namedConfigurationGetValue function', function() {
        describe('basic functionality', function() {
            test('should return environment-specific value when it exists', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'dev-value',
                    production: 'prod-value',
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                expect(result).toBe('dev-value');
            });

            test('should return default configuration value when environment not found', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'dev-value',
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, 'production');
                expect(result).toBe('default-value');
            });

            test('should return programmatic default when neither environment nor default config exists', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'dev-value',
                };

                const result = namedConfigurationGetValue(configuration, 'production', 'fallback-value');
                expect(result).toBe('fallback-value');
            });

            test('should return undefined when no values are available', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'dev-value',
                };

                const result = namedConfigurationGetValue(configuration, 'production');
                expect(result).toBeUndefined();
            });
        });

        describe('precedence rules', function() {
            test('should prefer environment value over default configuration', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'env-specific-value',
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                expect(result).toBe('env-specific-value');
            });

            test('should prefer environment value over programmatic default', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'env-specific-value',
                };

                const result = namedConfigurationGetValue(configuration, 'development', 'programmatic-default');
                expect(result).toBe('env-specific-value');
            });

            test('should prefer default configuration over programmatic default', function() {
                const configuration: NamedConfigurationType<string> = {
                    [DefaultConfigurationKey]: 'config-default',
                };

                const result = namedConfigurationGetValue(configuration, 'missing-env', 'programmatic-default');
                expect(result).toBe('config-default');
            });

            test('should handle all three values present correctly', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'env-value',
                    [DefaultConfigurationKey]: 'config-default',
                };

                // Environment value should win
                expect(namedConfigurationGetValue(configuration, 'development', 'prog-default')).toBe('env-value');

                // Default config should win over programmatic default
                expect(namedConfigurationGetValue(configuration, 'production', 'prog-default')).toBe('config-default');
            });
        });

        describe('undefined and null value handling', function() {
            test('should treat undefined environment values as missing', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: undefined,
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                expect(result).toBe('default-value');
            });

            test('should treat undefined default configuration as missing', function() {
                const configuration: NamedConfigurationType<string> = {
                    [DefaultConfigurationKey]: undefined,
                };

                const result = namedConfigurationGetValue(configuration, 'development', 'fallback');
                expect(result).toBe('fallback');
            });

            test('should return null values when explicitly set', function() {
                const configuration: NamedConfigurationType<string | null> = {
                    development: null,
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                expect(result).toBeNull();
            });

            test('should handle null in default configuration', function() {
                const configuration: NamedConfigurationType<string | null> = {
                    [DefaultConfigurationKey]: null,
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                expect(result).toBeNull();
            });
        });

        describe('type safety and generics', function() {
            test('should work with number types', function() {
                const configuration: NamedConfigurationType<number> = {
                    development: 3000,
                    production: 8080,
                    [DefaultConfigurationKey]: 80,
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                expect(result).toBe(3000);
                expect(typeof result).toBe('number');
            });

            test('should work with boolean types', function() {
                const configuration: NamedConfigurationType<boolean> = {
                    development: true,
                    production: false,
                    [DefaultConfigurationKey]: true,
                };

                const result = namedConfigurationGetValue(configuration, 'production');
                expect(result).toBe(false);
                expect(typeof result).toBe('boolean');
            });

            test('should work with complex object types', function() {
                interface ServerConfigurationInterface {
                    host: string;
                    port: number;
                }

                const configuration: NamedConfigurationType<ServerConfigurationInterface> = {
                    development: { host: 'localhost', port: 3000 },
                    [DefaultConfigurationKey]: { host: '0.0.0.0', port: 80 },
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                expect(result).toEqual({ host: 'localhost', port: 3000 });
                expect(result?.host).toBe('localhost');
            });

            test('should work with array types', function() {
                const configuration: NamedConfigurationType<string[]> = {
                    development: ['dev-server-1', 'dev-server-2'],
                    production: ['prod-server-1', 'prod-server-2', 'prod-server-3'],
                    [DefaultConfigurationKey]: ['default-server'],
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                expect(result).toEqual(['dev-server-1', 'dev-server-2']);
                expect(Array.isArray(result)).toBe(true);
            });

            test('should work with union types', function() {
                const configuration: NamedConfigurationType<string | number> = {
                    development: 'dev-string',
                    production: 42,
                    [DefaultConfigurationKey]: 'default-string',
                };

                expect(namedConfigurationGetValue(configuration, 'development')).toBe('dev-string');
                expect(namedConfigurationGetValue(configuration, 'production')).toBe(42);
            });
        });

        describe('edge cases and error conditions', function() {
            test('should handle empty configuration object', function() {
                const configuration: NamedConfigurationType<string> = {};
                const result = namedConfigurationGetValue(configuration, 'any-environment');
                expect(result).toBeUndefined();
            });

            test('should handle empty configuration with programmatic default', function() {
                const configuration: NamedConfigurationType<string> = {};
                const result = namedConfigurationGetValue(configuration, 'any-environment', 'fallback');
                expect(result).toBe('fallback');
            });

            test('should handle special characters in environment names', function() {
                const configuration: NamedConfigurationType<string> = {
                    'env-with-dashes': 'dash-value',
                    env_with_underscores: 'underscore-value',
                    'env.with.dots': 'dot-value',
                    'env with spaces': 'space-value',
                    '123numeric': 'numeric-value',
                    [DefaultConfigurationKey]: 'default-value',
                };

                expect(namedConfigurationGetValue(configuration, 'env-with-dashes')).toBe('dash-value');
                expect(namedConfigurationGetValue(configuration, 'env_with_underscores')).toBe('underscore-value');
                expect(namedConfigurationGetValue(configuration, 'env.with.dots')).toBe('dot-value');
                expect(namedConfigurationGetValue(configuration, 'env with spaces')).toBe('space-value');
                expect(namedConfigurationGetValue(configuration, '123numeric')).toBe('numeric-value');
            });

            test('should handle empty string as environment name', function() {
                const configuration: NamedConfigurationType<string> = {
                    '': 'empty-string-env',
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, '');
                expect(result).toBe('empty-string-env');
            });

            test('should handle default configuration key as environment name', function() {
                const configuration: NamedConfigurationType<string> = {
                    [DefaultConfigurationKey]: 'default-value',
                };

                // Requesting the default key as an environment should return its value
                const result = namedConfigurationGetValue(configuration, DefaultConfigurationKey);
                expect(result).toBe('default-value');
            });

            test('should handle large configuration objects', function() {
                const configuration: NamedConfigurationType<number> = {};

                // Add many environments
                for(let environmentIndex = 0; environmentIndex < 1000; environmentIndex++) {
                    configuration[`env-${environmentIndex}`] = environmentIndex;
                }
                configuration[DefaultConfigurationKey] = -1;

                expect(namedConfigurationGetValue(configuration, 'env-500')).toBe(500);
                expect(namedConfigurationGetValue(configuration, 'env-999')).toBe(999);
                expect(namedConfigurationGetValue(configuration, 'missing-env')).toBe(-1);
            });

            test('should handle configuration with special property names', function() {
                const configuration: NamedConfigurationType<string> = {
                    constructor: 'constructor-value',
                    toString: 'toString-value',
                    hasOwnProperty: 'hasOwnProperty-value',
                    [DefaultConfigurationKey]: 'default-value',
                };

                // These should work as regular property names
                expect(namedConfigurationGetValue(configuration, 'constructor')).toBe('constructor-value');
                expect(namedConfigurationGetValue(configuration, 'toString')).toBe('toString-value');
                expect(namedConfigurationGetValue(configuration, 'hasOwnProperty')).toBe('hasOwnProperty-value');
            });
        });

        describe('realistic usage scenarios', function() {
            test('should handle database configuration', function() {
                interface DatabaseConfigurationInterface {
                    host: string;
                    port: number;
                    database: string;
                    ssl: boolean;
                }

                const configuration: NamedConfigurationType<DatabaseConfigurationInterface> = {
                    development: {
                        host: 'localhost',
                        port: 5432,
                        database: 'myapp_dev',
                        ssl: false,
                    },
                    test: {
                        host: 'localhost',
                        port: 5432,
                        database: 'myapp_test',
                        ssl: false,
                    },
                    production: {
                        host: 'prod-db.example.com',
                        port: 5432,
                        database: 'myapp_prod',
                        ssl: true,
                    },
                    [DefaultConfigurationKey]: {
                        host: 'localhost',
                        port: 5432,
                        database: 'myapp',
                        ssl: false,
                    },
                };

                const devConfiguration = namedConfigurationGetValue(configuration, 'development');
                expect(devConfiguration?.host).toBe('localhost');
                expect(devConfiguration?.ssl).toBe(false);

                const prodConfiguration = namedConfigurationGetValue(configuration, 'production');
                expect(prodConfiguration?.host).toBe('prod-db.example.com');
                expect(prodConfiguration?.ssl).toBe(true);

                const stagingConfiguration = namedConfigurationGetValue(configuration, 'staging');
                expect(stagingConfiguration?.host).toBe('localhost'); // default
                expect(stagingConfiguration?.database).toBe('myapp'); // default
            });

            test('should handle API configuration with different base URLs', function() {
                interface ApiConfigurationInterface {
                    baseUrl: string;
                    timeout: number;
                    retries: number;
                }

                const configuration: NamedConfigurationType<ApiConfigurationInterface> = {
                    development: {
                        baseUrl: 'http://localhost:3001/api',
                        timeout: 10000,
                        retries: 1,
                    },
                    production: {
                        baseUrl: 'https://api.example.com',
                        timeout: 5000,
                        retries: 3,
                    },
                    [DefaultConfigurationKey]: {
                        baseUrl: 'https://api-staging.example.com',
                        timeout: 7500,
                        retries: 2,
                    },
                };

                expect(namedConfigurationGetValue(configuration, 'development')?.baseUrl).toBe(
                    'http://localhost:3001/api',
                );
                expect(namedConfigurationGetValue(configuration, 'production')?.retries).toBe(3);
                expect(namedConfigurationGetValue(configuration, 'staging')?.baseUrl).toBe(
                    'https://api-staging.example.com',
                );
            });

            test('should handle feature flags configuration', function() {
                interface FeatureFlagsInterface {
                    newDashboard: boolean;
                    betaFeatures: boolean;
                    debugMode: boolean;
                }

                const configuration: NamedConfigurationType<FeatureFlagsInterface> = {
                    development: {
                        newDashboard: true,
                        betaFeatures: true,
                        debugMode: true,
                    },
                    production: {
                        newDashboard: false,
                        betaFeatures: false,
                        debugMode: false,
                    },
                    [DefaultConfigurationKey]: {
                        newDashboard: false,
                        betaFeatures: false,
                        debugMode: false,
                    },
                };

                const devFlags = namedConfigurationGetValue(configuration, 'development');
                expect(devFlags?.debugMode).toBe(true);

                const prodFlags = namedConfigurationGetValue(configuration, 'production');
                expect(prodFlags?.newDashboard).toBe(false);

                const testFlags = namedConfigurationGetValue(configuration, 'test');
                expect(testFlags?.betaFeatures).toBe(false); // default
            });

            test('should handle logging level configuration', function() {
                type LogLevelType = 'debug' | 'info' | 'warn' | 'error';

                const configuration: NamedConfigurationType<LogLevelType> = {
                    development: 'debug',
                    test: 'warn',
                    production: 'error',
                    [DefaultConfigurationKey]: 'info',
                };

                expect(namedConfigurationGetValue(configuration, 'development')).toBe('debug');
                expect(namedConfigurationGetValue(configuration, 'production')).toBe('error');
                expect(namedConfigurationGetValue(configuration, 'staging')).toBe('info'); // default
            });
        });

        describe('integration with real-world patterns', function() {
            test('should work with environment variable-like usage', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'dev.example.com',
                    staging: 'staging.example.com',
                    production: 'example.com',
                    [DefaultConfigurationKey]: 'localhost',
                };

                // Simulate getting current environment from process.env or similar
                const environments = ['development', 'staging', 'production', 'test'];

                environments.forEach(function(env) {
                    const result = namedConfigurationGetValue(configuration, env);
                    if(env === 'test') {
                        expect(result).toBe('localhost'); // default
                    }
                    else {
                        expect(result).toBeDefined();
                        expect(typeof result).toBe('string');
                    }
                });
            });

            test('should work with configuration builder pattern', function() {
                interface AppConfigurationInterface {
                    port: number;
                    host: string;
                }

                function createConfiguration(): NamedConfigurationType<AppConfigurationInterface> {
                    return {
                        development: { port: 3000, host: 'localhost' },
                        production: { port: 80, host: '0.0.0.0' },
                        [DefaultConfigurationKey]: {
                            port: 8080,
                            host: '127.0.0.1',
                        },
                    };
                }

                const configuration = createConfiguration();
                const devConfiguration = namedConfigurationGetValue(configuration, 'development');

                expect(devConfiguration?.port).toBe(3000);
                expect(devConfiguration?.host).toBe('localhost');
            });

            test('should handle configuration merging scenarios', function() {
                const baseConfiguration: NamedConfigurationType<{
                    api: string;
                    database: string;
                }> = {
                    [DefaultConfigurationKey]: {
                        api: 'default-api',
                        database: 'default-db',
                    },
                };

                const envConfiguration: NamedConfigurationType<{
                    api: string;
                    database: string;
                }> = {
                    development: { api: 'dev-api', database: 'dev-db' },
                    production: { api: 'prod-api', database: 'prod-db' },
                };

                // Merge configurations
                const mergedConfiguration: NamedConfigurationType<{
                    api: string;
                    database: string;
                }> = {
                    ...baseConfiguration,
                    ...envConfiguration,
                };

                expect(namedConfigurationGetValue(mergedConfiguration, 'development')?.api).toBe('dev-api');
                expect(namedConfigurationGetValue(mergedConfiguration, 'staging')?.api).toBe('default-api');
            });
        });
    });
});
