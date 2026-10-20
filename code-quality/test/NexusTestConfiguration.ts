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
 *     node --import tsx --test <nexus>/**\/*.node.test.ts
 *
 * A test that imports `node:test` is named `*.node.test.ts`, wherever in Nexus it lives. The suffix is
 * the whole contract: Jest ignores it below, and a consumer whose Jest walks into Nexus needs that one
 * pattern and nothing that names a directory.
 */
const nexusTestConfiguration = {
    // This file's directory is code-quality/test, so Nexus's root is two levels up.
    // eslint-disable-next-line nexus/consistency-no-abbreviated-identifier -- Jest's option, which Jest's own Config type would declare, but Nexus installs nothing and ahra has no Jest
    rootDir: '../..',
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
                    // eslint-disable-next-line nexus/consistency-no-abbreviated-identifier -- the tsconfig compiler option ts-jest passes through, spelled as tsconfig.json spells it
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
