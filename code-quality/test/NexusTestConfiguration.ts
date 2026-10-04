/*
 * Nexus's own test gate: the Jest configuration its Jest-style suite runs under, so a Nexus change runs
 * Nexus's tests when it is made rather than weeks later inside a consumer's bump (#wrawfdb, #swqft4g).
 *
 * Nexus is vendored as pure source with no package.json, so it installs nothing. `ts-jest` and Jest
 * itself are named bare and resolve upward from wherever Nexus is checked out, through the consuming
 * project's node_modules, the way Base's own configuration does. Run it from the consumer's root:
 *
 *     jest --config <nexus>/code-quality/test/NexusTestConfiguration.ts
 *
 * Nexus holds two kinds of test, and this gate is half of it. The `node:test` files cannot load under
 * Jest's CommonJS emit (they read `import.meta`), so they run under node instead:
 *
 *     node --import tsx --test <nexus>/code-quality/**\/*.test.ts <nexus>/source/**\/*.node.test.ts
 *
 * Those are every test under code-quality/, which is why Jest's roots stop at source/, and any test in
 * source/ named `*.node.test.ts`, which is why that suffix is ignored below.
 */
const nexusTestConfiguration = {
    // This file's directory is code-quality/test, so Nexus's root is two levels up.
    rootDir: '../..',
    roots: ['<rootDir>/source'],
    testEnvironment: 'node',
    // Integration suites need a live harness and node:test files need node, so neither runs here.
    testPathIgnorePatterns: ['/node_modules/', '\\.integration\\.test\\.ts$', '\\.node\\.test\\.ts$'],
    transformIgnorePatterns: ['/node_modules/'],
    /*
     * The same transform Base gives Nexus inside api: ts-jest emitting CommonJS, transpile-only
     * (isolatedModules), with type-checking left to the consumer's compiler. The target is pinned to
     * Structure's, because ts-jest's default lowers what Nexus relies on: BigInt arithmetic stops being
     * BigInt (Decimal, MonetaryDecimal), and an async function stops being a native AsyncFunction
     * (Constructor's isConstructor cases).
     */
    transform: {
        '^.+\\.tsx?$': [
            'ts-jest',
            {
                tsconfig: {
                    target: 'es2022',
                    module: 'commonjs',
                    moduleResolution: 'node',
                    ignoreDeprecations: '6.0',
                    isolatedModules: true,
                    rootDir: '.',
                },
            },
        ],
    },
    // Jest's runtime mirror of the `@nexus/*` path every consumer's tsconfig maps to this directory.
    moduleNameMapper: {
        '^@nexus/(.*)$': '<rootDir>/$1',
    },
};

// Export - Default
export default nexusTestConfiguration;
