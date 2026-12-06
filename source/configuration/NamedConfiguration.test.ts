// Dependencies - Nexus
import type { NamedConfigurationType } from '@nexus/source/configuration/NamedConfiguration';
import { DefaultConfigurationKey, namedConfigurationGetValue } from '@nexus/source/configuration/NamedConfiguration';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';

Test.group('NamedConfiguration', function() {
    Test.group('DefaultConfigurationKey', function() {
        Test.case('is "@default"', function() {
            Assert.equal(DefaultConfigurationKey, '@default');
        });

        Test.case('is a string constant', function() {
            Assert.equal(typeof DefaultConfigurationKey, 'string');
        });

        Test.case('is immutable', function() {
            const originalValue = DefaultConfigurationKey;
            // In TypeScript/JavaScript, const variables cannot be reassigned
            // This test verifies the constant nature of the export
            Assert.equal(DefaultConfigurationKey, originalValue);
            Assert.equal(DefaultConfigurationKey, '@default');
        });
    });

    Test.group('NamedConfiguration type', function() {
        Test.case('allows string keys with typed values', function() {
            const configuration: NamedConfigurationType<string> = {
                development: 'dev-value',
                production: 'prod-value',
                [DefaultConfigurationKey]: 'default-value',
            };

            Assert.equal(configuration.development, 'dev-value');
            Assert.equal(configuration.production, 'prod-value');
            Assert.equal(configuration[DefaultConfigurationKey], 'default-value');
        });

        Test.case('allows undefined values', function() {
            const configuration: NamedConfigurationType<string> = {
                development: 'dev-value',
                production: undefined,
                [DefaultConfigurationKey]: 'default-value',
            };

            Assert.equal(configuration.development, 'dev-value');
            Assert.missing(configuration.production);
            Assert.equal(configuration[DefaultConfigurationKey], 'default-value');
        });

        Test.case('works with complex object types', function() {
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

            Assert.equal(configuration.development?.host, 'localhost');
            Assert.equal(configuration.production?.port, 5432);
            Assert.equal(configuration[DefaultConfigurationKey]?.database, 'default_db');
        });

        Test.case('works with primitive types', function() {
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

            Assert.equal(numberConfiguration.development, 3000);
            Assert.equal(booleanConfiguration.production, false);
        });

        Test.case('allows empty configuration', function() {
            const configuration: NamedConfigurationType<string> = {};
            Assert.count(Object.keys(configuration), 0);
        });

        Test.case('allows only default configuration', function() {
            const configuration: NamedConfigurationType<string> = {
                [DefaultConfigurationKey]: 'only-default',
            };

            Assert.equal(configuration[DefaultConfigurationKey], 'only-default');
            Assert.count(Object.keys(configuration), 1);
        });
    });

    Test.group('namedConfigurationGetValue function', function() {
        Test.group('basic functionality', function() {
            Test.case('returns environment-specific value when it exists', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'dev-value',
                    production: 'prod-value',
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                Assert.equal(result, 'dev-value');
            });

            Test.case('returns default configuration value when environment not found', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'dev-value',
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, 'production');
                Assert.equal(result, 'default-value');
            });

            Test.case('returns programmatic default when neither environment nor default config exists', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'dev-value',
                };

                const result = namedConfigurationGetValue(configuration, 'production', 'fallback-value');
                Assert.equal(result, 'fallback-value');
            });

            Test.case('returns undefined when no values are available', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'dev-value',
                };

                const result = namedConfigurationGetValue(configuration, 'production');
                Assert.missing(result);
            });
        });

        Test.group('precedence rules', function() {
            Test.case('prefers environment value over default configuration', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'env-specific-value',
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                Assert.equal(result, 'env-specific-value');
            });

            Test.case('prefers environment value over programmatic default', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'env-specific-value',
                };

                const result = namedConfigurationGetValue(configuration, 'development', 'programmatic-default');
                Assert.equal(result, 'env-specific-value');
            });

            Test.case('prefers default configuration over programmatic default', function() {
                const configuration: NamedConfigurationType<string> = {
                    [DefaultConfigurationKey]: 'config-default',
                };

                const result = namedConfigurationGetValue(configuration, 'missing-env', 'programmatic-default');
                Assert.equal(result, 'config-default');
            });

            Test.case('handles all three values present correctly', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: 'env-value',
                    [DefaultConfigurationKey]: 'config-default',
                };

                // Environment value should win
                Assert.equal(namedConfigurationGetValue(configuration, 'development', 'prog-default'), 'env-value');

                // Default config should win over programmatic default
                Assert.equal(namedConfigurationGetValue(configuration, 'production', 'prog-default'), 'config-default');
            });
        });

        Test.group('undefined and null value handling', function() {
            Test.case('treats undefined environment values as missing', function() {
                const configuration: NamedConfigurationType<string> = {
                    development: undefined,
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                Assert.equal(result, 'default-value');
            });

            Test.case('treats undefined default configuration as missing', function() {
                const configuration: NamedConfigurationType<string> = {
                    [DefaultConfigurationKey]: undefined,
                };

                const result = namedConfigurationGetValue(configuration, 'development', 'fallback');
                Assert.equal(result, 'fallback');
            });

            Test.case('returns null values when explicitly set', function() {
                const configuration: NamedConfigurationType<string | null> = {
                    development: null,
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                Assert.equal(result, null);
            });

            Test.case('handles null in default configuration', function() {
                const configuration: NamedConfigurationType<string | null> = {
                    [DefaultConfigurationKey]: null,
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                Assert.equal(result, null);
            });
        });

        Test.group('type safety and generics', function() {
            Test.case('works with number types', function() {
                const configuration: NamedConfigurationType<number> = {
                    development: 3000,
                    production: 8080,
                    [DefaultConfigurationKey]: 80,
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                Assert.equal(result, 3000);
                Assert.equal(typeof result, 'number');
            });

            Test.case('works with boolean types', function() {
                const configuration: NamedConfigurationType<boolean> = {
                    development: true,
                    production: false,
                    [DefaultConfigurationKey]: true,
                };

                const result = namedConfigurationGetValue(configuration, 'production');
                Assert.equal(result, false);
                Assert.equal(typeof result, 'boolean');
            });

            Test.case('works with complex object types', function() {
                interface ServerConfigurationInterface {
                    host: string;
                    port: number;
                }

                const configuration: NamedConfigurationType<ServerConfigurationInterface> = {
                    development: { host: 'localhost', port: 3000 },
                    [DefaultConfigurationKey]: { host: '0.0.0.0', port: 80 },
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                Assert.equal(result, { host: 'localhost', port: 3000 });
                Assert.equal(result?.host, 'localhost');
            });

            Test.case('works with array types', function() {
                const configuration: NamedConfigurationType<string[]> = {
                    development: ['dev-server-1', 'dev-server-2'],
                    production: ['prod-server-1', 'prod-server-2', 'prod-server-3'],
                    [DefaultConfigurationKey]: ['default-server'],
                };

                const result = namedConfigurationGetValue(configuration, 'development');
                Assert.equal(result, ['dev-server-1', 'dev-server-2']);
                Assert.equal(Array.isArray(result), true);
            });

            Test.case('works with union types', function() {
                const configuration: NamedConfigurationType<string | number> = {
                    development: 'dev-string',
                    production: 42,
                    [DefaultConfigurationKey]: 'default-string',
                };

                Assert.equal(namedConfigurationGetValue(configuration, 'development'), 'dev-string');
                Assert.equal(namedConfigurationGetValue(configuration, 'production'), 42);
            });
        });

        Test.group('edge cases and error conditions', function() {
            Test.case('handles empty configuration object', function() {
                const configuration: NamedConfigurationType<string> = {};
                const result = namedConfigurationGetValue(configuration, 'any-environment');
                Assert.missing(result);
            });

            Test.case('handles empty configuration with programmatic default', function() {
                const configuration: NamedConfigurationType<string> = {};
                const result = namedConfigurationGetValue(configuration, 'any-environment', 'fallback');
                Assert.equal(result, 'fallback');
            });

            Test.case('handles special characters in environment names', function() {
                const configuration: NamedConfigurationType<string> = {
                    'env-with-dashes': 'dash-value',
                    env_with_underscores: 'underscore-value',
                    'env.with.dots': 'dot-value',
                    'env with spaces': 'space-value',
                    '123numeric': 'numeric-value',
                    [DefaultConfigurationKey]: 'default-value',
                };

                Assert.equal(namedConfigurationGetValue(configuration, 'env-with-dashes'), 'dash-value');
                Assert.equal(namedConfigurationGetValue(configuration, 'env_with_underscores'), 'underscore-value');
                Assert.equal(namedConfigurationGetValue(configuration, 'env.with.dots'), 'dot-value');
                Assert.equal(namedConfigurationGetValue(configuration, 'env with spaces'), 'space-value');
                Assert.equal(namedConfigurationGetValue(configuration, '123numeric'), 'numeric-value');
            });

            Test.case('handles empty string as environment name', function() {
                const configuration: NamedConfigurationType<string> = {
                    '': 'empty-string-env',
                    [DefaultConfigurationKey]: 'default-value',
                };

                const result = namedConfigurationGetValue(configuration, '');
                Assert.equal(result, 'empty-string-env');
            });

            Test.case('handles default configuration key as environment name', function() {
                const configuration: NamedConfigurationType<string> = {
                    [DefaultConfigurationKey]: 'default-value',
                };

                // Requesting the default key as an environment should return its value
                const result = namedConfigurationGetValue(configuration, DefaultConfigurationKey);
                Assert.equal(result, 'default-value');
            });

            Test.case('handles large configuration objects', function() {
                const configuration: NamedConfigurationType<number> = {};

                // Add many environments
                for(let environmentIndex = 0; environmentIndex < 1000; environmentIndex++) {
                    configuration[`env-${environmentIndex}`] = environmentIndex;
                }
                configuration[DefaultConfigurationKey] = -1;

                Assert.equal(namedConfigurationGetValue(configuration, 'env-500'), 500);
                Assert.equal(namedConfigurationGetValue(configuration, 'env-999'), 999);
                Assert.equal(namedConfigurationGetValue(configuration, 'missing-env'), -1);
            });

            Test.case('handles configuration with special property names', function() {
                const configuration: NamedConfigurationType<string> = {
                    constructor: 'constructor-value',
                    toString: 'toString-value',
                    hasOwnProperty: 'hasOwnProperty-value',
                    [DefaultConfigurationKey]: 'default-value',
                };

                // These should work as regular property names
                Assert.equal(namedConfigurationGetValue(configuration, 'constructor'), 'constructor-value');
                Assert.equal(namedConfigurationGetValue(configuration, 'toString'), 'toString-value');
                Assert.equal(namedConfigurationGetValue(configuration, 'hasOwnProperty'), 'hasOwnProperty-value');
            });
        });

        Test.group('realistic usage scenarios', function() {
            Test.case('handles database configuration', function() {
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
                Assert.equal(devConfiguration?.host, 'localhost');
                Assert.equal(devConfiguration?.ssl, false);

                const prodConfiguration = namedConfigurationGetValue(configuration, 'production');
                Assert.equal(prodConfiguration?.host, 'prod-db.example.com');
                Assert.equal(prodConfiguration?.ssl, true);

                const stagingConfiguration = namedConfigurationGetValue(configuration, 'staging');
                Assert.equal(stagingConfiguration?.host, 'localhost'); // default
                Assert.equal(stagingConfiguration?.database, 'myapp'); // default
            });

            Test.case('handles API configuration with different base URLs', function() {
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

                Assert.equal(
                    namedConfigurationGetValue(configuration, 'development')?.baseUrl,
                    'http://localhost:3001/api',
                );
                Assert.equal(namedConfigurationGetValue(configuration, 'production')?.retries, 3);
                Assert.equal(
                    namedConfigurationGetValue(configuration, 'staging')?.baseUrl,
                    'https://api-staging.example.com',
                );
            });

            Test.case('handles feature flags configuration', function() {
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
                Assert.equal(devFlags?.debugMode, true);

                const prodFlags = namedConfigurationGetValue(configuration, 'production');
                Assert.equal(prodFlags?.newDashboard, false);

                const testFlags = namedConfigurationGetValue(configuration, 'test');
                Assert.equal(testFlags?.betaFeatures, false); // default
            });

            Test.case('handles logging level configuration', function() {
                type LogLevelType = 'debug' | 'info' | 'warn' | 'error';

                const configuration: NamedConfigurationType<LogLevelType> = {
                    development: 'debug',
                    test: 'warn',
                    production: 'error',
                    [DefaultConfigurationKey]: 'info',
                };

                Assert.equal(namedConfigurationGetValue(configuration, 'development'), 'debug');
                Assert.equal(namedConfigurationGetValue(configuration, 'production'), 'error');
                Assert.equal(namedConfigurationGetValue(configuration, 'staging'), 'info'); // default
            });
        });

        Test.group('integration with real-world patterns', function() {
            Test.case('works with environment variable-like usage', function() {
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
                        Assert.equal(result, 'localhost'); // default
                    }
                    else {
                        Assert.notEqual(result, undefined);
                        Assert.equal(typeof result, 'string');
                    }
                });
            });

            Test.case('works with configuration builder pattern', function() {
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

                Assert.equal(devConfiguration?.port, 3000);
                Assert.equal(devConfiguration?.host, 'localhost');
            });

            Test.case('handles configuration merging scenarios', function() {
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

                Assert.equal(namedConfigurationGetValue(mergedConfiguration, 'development')?.api, 'dev-api');
                Assert.equal(namedConfigurationGetValue(mergedConfiguration, 'staging')?.api, 'default-api');
            });
        });
    });
});
