// Dependencies - Node
import assert from 'node:assert/strict';
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';
import { test } from 'node:test';

// Dependencies - Third-party
import { TSESLint as TypeScriptEsLintUtilities } from '@typescript-eslint/utils';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import importRequirePathAliasRule from '@nexus/code-quality/lint/rules/ImportRequirePathAliasRule';

/*
 * aliasesFromTsconfigPaths, proved on the rows of cohere's import_require_path_alias_paths_test.go, so one
 * ruling holds in both engines (#x6q0dw8).
 *
 * The fixture is shaped like a Structure project: its tsconfig only extends one two directories down, and
 * that one writes `paths` relative to itself. Resolving the targets against the project's tsconfig, or the
 * process, would put every alias two levels above the repository and suggest nothing, so the firing rows
 * fail on that defect rather than passing around it.
 */

const structurePaths = {
    '@structure/*': ['../../libraries/structure/*'],
    '@nexus/*': ['../../libraries/structure/libraries/nexus/*'],
    '@project/*': ['../../*'],
};

const importer = 'app/features/orders/Thing.ts';

interface FixtureInterface {
    readonly paths: Record<string, string[]>;
    readonly source: string;
    readonly options: object;
    // The repository root, relative to the fixture, when it is not the fixture itself
    readonly root?: string;
}

// The messages the rule reports on the importer, after checking nothing else spoke
async function reportedMessages(fixture: FixtureInterface): Promise<string[]> {
    const directory = NodeFileSystem.realpathSync(
        NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-path-alias-')),
    );
    try {
        const files: Record<string, string> = {
            'tsconfig.json': JSON.stringify({ extends: './libraries/structure/TypeScriptConfiguration.json' }),
            'libraries/structure/TypeScriptConfiguration.json': JSON.stringify({
                compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', types: [], paths: fixture.paths },
                include: ['../../**/*.ts'],
            }),
            [importer]: fixture.source,
        };
        for(const [name, contents] of Object.entries(files)) {
            NodeFileSystem.mkdirSync(NodePath.dirname(NodePath.join(directory, name)), { recursive: true });
            NodeFileSystem.writeFileSync(NodePath.join(directory, name), contents);
        }

        const esLint = new TypeScriptEsLintUtilities.ESLint({
            cwd: NodePath.join(directory, fixture.root ?? '.'),
            overrideConfigFile: true,
            overrideConfig: [
                {
                    files: ['**/*.ts'],
                    languageOptions: {
                        parser: TypeScriptEsLint.parser,
                        parserOptions: {
                            project: NodePath.join(directory, 'tsconfig.json'),
                            tsconfigRootDir: directory,
                        },
                    },
                    plugins: { nexus: { rules: { 'import-require-path-alias': importRequirePathAliasRule } } },
                    rules: { 'nexus/import-require-path-alias': ['error', fixture.options] },
                },
            ],
        });
        const [result] = await esLint.lintFiles([NodePath.join(directory, importer)]);
        assert.ok(result, 'ESLint returned no result for the importer');
        assert.deepEqual(
            result.messages.filter(function(message) {
                return message.ruleId !== 'nexus/import-require-path-alias';
            }),
            [],
            'the importer did not parse, or another rule spoke, so this row proves nothing',
        );
        return result.messages.map(function(message) {
            return message.message;
        });
    }
    finally {
        NodeFileSystem.rmSync(directory, { recursive: true, force: true });
    }
}

const derived = { aliasesFromTsconfigPaths: true };

void test('the aliases come from paths written two directories down, the nested one winning', async function() {
    const messages = await reportedMessages({
        paths: structurePaths,
        source:
            "import { Helper } from '../../../libraries/structure/source/Helper';\n" +
            "import { Tool } from '../../../libraries/structure/libraries/nexus/source/Tool';\n" +
            "import { Shared } from '../../shared/Shared';\n" +
            "import { Sibling } from './Sibling';\n" +
            'export const all = [Helper, Tool, Shared, Sibling];\n',
        options: derived,
    });
    assert.equal(messages.length, 3, messages.join('\n'));
    assert.match(messages[0] ?? '', /'@structure\/source\/Helper'/u);
    assert.match(messages[1] ?? '', /'@nexus\/source\/Tool'/u);
    assert.match(messages[2] ?? '', /'@project\/app\/shared\/Shared'/u);
});

void test('a written alias wins a tie with a derived one on the same directory', async function() {
    const messages = await reportedMessages({
        paths: structurePaths,
        source: "import { Helper } from '../../../libraries/structure/source/Helper';\nexport const all = [Helper];\n",
        options: { ...derived, aliases: [{ directory: 'libraries/structure', alias: '@written' }] },
    });
    assert.equal(messages.length, 1, messages.join('\n'));
    assert.match(messages[0] ?? '', /'@written\/source\/Helper'/u);
});

void test('nothing is derived unless asked, beside a firing control', async function() {
    const source =
        "import { Helper } from '../../../libraries/structure/source/Helper';\nexport const all = [Helper];\n";
    assert.equal((await reportedMessages({ paths: structurePaths, source, options: derived })).length, 1);
    assert.deepEqual(await reportedMessages({ paths: structurePaths, source, options: {} }), []);
});

void test('only a wildcard mapped onto one wildcard target names a directory', async function() {
    const paths = {
        '@kept/*': ['../../kept/*'],
        '@settings': ['../../settings/Settings.ts'],
        '@fallback/*': ['../../first/*', '../../second/*'],
        'legacy-*': ['../../legacy/*'],
    };
    // The control, so a derivation that dropped everything fails here rather than passing every silent row
    const kept = await reportedMessages({
        paths,
        source: "import { Kept } from '../../../kept/Kept';\nexport const all = [Kept];\n",
        options: derived,
    });
    assert.equal(kept.length, 1, kept.join('\n'));
    assert.match(kept[0] ?? '', /'@kept\/Kept'/u);

    const destinations = ['settings/Settings', 'first/First', 'second/Second', 'legacy/Legacy'];
    const silences = await Promise.all(
        destinations.map(function(destination) {
            return reportedMessages({
                paths,
                source: `import { Subject } from '../../../${destination}';\nexport const all = [Subject];\n`,
                options: derived,
            });
        }),
    );
    destinations.forEach(function(destination, index) {
        assert.deepEqual(silences[index], [], destination);
    });
});

/*
 * A target outside the repository suggests nothing. In cohere that takes a check, since an outside path
 * would read as the root and claim every file; here no check can be mutated away, because the directory is
 * spelled with a leading `..` that no repository path matches. The row holds the verdict both engines give.
 */
void test('a target outside the repository is not one of its directories', async function() {
    assert.deepEqual(
        await reportedMessages({
            paths: {
                '@structure/*': ['../../libraries/structure/*'],
                '@nexus/*': ['../../libraries/structure/libraries/nexus/*'],
                '@outside/*': ['../../../*'],
            },
            source: "import { Shared } from '../../shared/Shared';\nexport const all = [Shared];\n",
            options: derived,
            // Rooted at app/, so every alias lands outside it
            root: 'app',
        }),
        [],
    );
});
