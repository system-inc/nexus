// Dependencies - Node
import assert from 'node:assert/strict';
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';
import { test } from 'node:test';

// Dependencies - Third-party
import { ESLint } from 'eslint';

// Dependencies - Nexus
import type { LintEngineFileParityInterface } from '@nexus/code-quality/lint/LintEngineParity';
import {
    applyStatedReasons,
    isLintEngineDifferenceReason,
    filesPatternForExactlyTheFile,
    findDirectivesNamingTheCoreRule,
    formatLintEngineParity,
    pairEslintTwins,
} from '@nexus/code-quality/lint/LintEngineParity';

/*
 * Stated reasons, scoped and unscoped (#na0hgjz). A scoped reason names the files it covers and is stale
 * when one of them agrees. An unscoped one is stale only when no file differs. Each row builds the files
 * fresh, because applying reasons writes into the differences it is handed.
 */
function fileDiffering(filePath: string, ruleNames: string[]): LintEngineFileParityInterface {
    return {
        filePath,
        agreeingRuleCount: 0,
        differences: ruleNames.map(function(ruleName) {
            return {
                ruleName,
                kind: 'CohereHasNoImplementation' as const,
                eslint: [2],
                cohere: undefined,
                settings: undefined,
                rejection: undefined,
                reason: undefined,
            };
        }),
        directivesNamingTheCoreRule: [],
    };
}

const javaScriptOnly = { files: ['**/*.{js,mjs,cjs}'], reason: 'the type checker answers it on JavaScript' };

void test('a scoped reason explains a difference on a file it covers', function() {
    const files = [fileDiffering('command-line/Loader.mjs', ['no-undef'])];
    assert.deepEqual(applyStatedReasons(files, { 'no-undef': javaScriptOnly }), []);
    assert.equal(files[0]?.differences[0]?.reason, javaScriptOnly.reason);
});

void test('a scoped reason does not explain a difference on a file outside it', function() {
    const files = [fileDiffering('source/Thing.ts', ['no-undef'])];
    assert.deepEqual(applyStatedReasons(files, { 'no-undef': javaScriptOnly }), []);
    assert.equal(files[0]?.differences[0]?.reason, undefined);
});

void test('a scoped reason is stale when a file it covers agrees', function() {
    const files = [fileDiffering('command-line/Loader.mjs', ['no-undef']), fileDiffering('Other.cjs', [])];
    assert.deepEqual(applyStatedReasons(files, { 'no-undef': javaScriptOnly }), ['no-undef']);
});

void test('a scoped reason with none of its files in the run is neither applied nor stale', function() {
    const files = [fileDiffering('source/Thing.ts', [])];
    assert.deepEqual(applyStatedReasons(files, { 'no-undef': javaScriptOnly }), []);
});

void test('an unscoped reason is stale only when no file differs on its rule', function() {
    const reason = "cohere's own rule";
    const differing = [fileDiffering('a.ts', []), fileDiffering('b.ts', ['nexus/own'])];
    assert.deepEqual(applyStatedReasons(differing, { 'nexus/own': reason }), []);
    assert.equal(differing[1]?.differences[0]?.reason, reason);

    const agreeing = [fileDiffering('a.ts', []), fileDiffering('b.ts', [])];
    assert.deepEqual(applyStatedReasons(agreeing, { 'nexus/own': reason }), ['nexus/own']);
});

void test('a configuration module states reasons in either form, and nothing else', function() {
    assert.equal(isLintEngineDifferenceReason('why'), true);
    assert.equal(isLintEngineDifferenceReason(javaScriptOnly), true);
    assert.equal(isLintEngineDifferenceReason({ files: '**/*.js', reason: 'why' }), false);
    assert.equal(isLintEngineDifferenceReason({ files: ['**/*.js'] }), false);
    assert.equal(isLintEngineDifferenceReason(1), false);
});

/*
 * The check resolves ESLint's configuration for one file by giving ESLint a pattern that matches only
 * that file. A route path such as `app/api/[entityKey]/route.ts` read as a pattern holds a character
 * class and matches nothing, so the check resolved no configuration for every Next.js dynamic route.
 */
void test('the exact-file pattern resolves paths holding glob characters, which the bare path does not', async function() {
    const projectRoot = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'lint-engine-parity-'));

    async function resolvesRule(filePath: string, pattern: string): Promise<boolean> {
        const eslint = new ESLint({
            cwd: projectRoot,
            overrideConfigFile: true,
            overrideConfig: [{ files: [pattern], rules: { 'no-console': 'error' } }],
        });
        const configuration: unknown = await eslint.calculateConfigForFile(filePath);
        return (
            typeof configuration === 'object' &&
            configuration !== null &&
            'rules' in configuration &&
            typeof configuration.rules === 'object' &&
            configuration.rules !== null &&
            'no-console' in configuration.rules
        );
    }

    await Promise.all(
        [
            'app/(group)/api/[entityKey]/route.ts',
            'app/{brace,set}/page.ts',
            'app/star*/question?/page.ts',
            'app/!negated/+plus/@at/page.ts',
        ].map(async function(relativePath) {
            const filePath = NodePath.join(projectRoot, relativePath);
            NodeFileSystem.mkdirSync(NodePath.dirname(filePath), { recursive: true });
            NodeFileSystem.writeFileSync(filePath, 'export const value = 1;\n');
            // A sibling in the same folder is not matched: the pattern names one file.
            const siblingPath = NodePath.join(NodePath.dirname(filePath), 'other.ts');
            NodeFileSystem.writeFileSync(siblingPath, 'export const value = 1;\n');

            const pattern = filesPatternForExactlyTheFile(projectRoot, filePath);
            assert.equal(await resolvesRule(filePath, pattern), true, relativePath);
            assert.equal(await resolvesRule(siblingPath, pattern), false, relativePath);
        }),
    );

    // The control: the bracketed route named by its bare path resolves no rule, the defect under test.
    const routePath = NodePath.join(projectRoot, 'app/(group)/api/[entityKey]/route.ts');
    assert.equal(await resolvesRule(routePath, NodePath.relative(projectRoot, routePath)), false);
});

/*
 * A twin's entry stands for the cohere rule it pairs with (#cn8sthd). The pair is read only by its name, so
 * each row checks one thing the comparison must still see: the twin carried over, the twin off, and the core
 * rule turned back on beside it.
 */
void test("a twin's entry is compared as ESLint's entry for the cohere rule it pairs with", function() {
    const paired = pairEslintTwins({ 'require-await': [0], 'nexus/require-await': [2], eqeqeq: [2, 'always'] });
    assert.deepEqual(paired.rules, { 'require-await': [2], eqeqeq: [2, 'always'] });
    assert.deepEqual(paired.differences, []);
});

void test("a twin's options travel with it, so options that differ from cohere's still differ", function() {
    const paired = pairEslintTwins({ 'nexus/require-await': [2, { planted: true }] });
    assert.deepEqual(paired.rules['require-await'], [2, { planted: true }]);
});

void test('a twin turned off leaves the cohere rule off in ESLint, so a cohere rule that is on differs', function() {
    const paired = pairEslintTwins({ 'require-await': [0], 'nexus/require-await': [0] });
    assert.deepEqual(paired.rules['require-await'], [0]);
    assert.equal('nexus/require-await' in paired.rules, false);
    assert.deepEqual(pairEslintTwins({}).rules, {});
});

void test('the core rule enabled beside its twin is a difference of its own', function() {
    const paired = pairEslintTwins({ 'require-await': [2], 'nexus/require-await': [2] });
    assert.deepEqual(
        paired.differences.map(function(difference) {
            return [difference.ruleName, difference.kind];
        }),
        [['require-await', 'EslintRunsTheOriginalBesideItsTwin']],
    );
});

/*
 * A directive naming a twinned rule's core id, where ESLint runs the twin, silences nothing in ESLint
 * (#004vj72). cohere honors both spellings, so only this check sees the mismatch. Each row reads one file's
 * text against ESLint's resolved rules, the twin on as in every house repo, or off as in a project with
 * no Nexus.
 */
const twinRunning = {
    'no-use-before-define': [0],
    'nexus/no-use-before-define': [2],
    'require-await': [0],
    'nexus/require-await': [2],
};

function namedDirectives(sourceText: string, eslintRules: Record<string, unknown[]> = twinRunning): string[] {
    return findDirectivesNamingTheCoreRule('Thing.ts', sourceText, eslintRules).map(function(directive) {
        return `${directive.line} ${directive.named} -> ${directive.twin}`;
    });
}

void test('a core-spelled directive is reported where ESLint runs the twin, with the twin id to write', function() {
    const sourceText =
        'export function run() {\n    // eslint-disable-next-line no-use-before-define -- the cycle cannot run early\n    return later();\n}\n';
    assert.deepEqual(namedDirectives(sourceText), ['2 no-use-before-define -> nexus/no-use-before-define']);
});

void test('a twin-spelled directive is not reported', function() {
    const sourceText =
        'export function run() {\n    // eslint-disable-next-line nexus/no-use-before-define -- the cycle cannot run early\n    return later();\n}\n';
    assert.deepEqual(namedDirectives(sourceText), []);
});

void test('without the twin running, as in a project with no Nexus, a core-spelled directive is right', function() {
    const sourceText = '// eslint-disable-next-line no-use-before-define\nlater();\n';
    assert.deepEqual(namedDirectives(sourceText, { 'no-use-before-define': [2] }), []);
    assert.deepEqual(namedDirectives(sourceText, { 'nexus/no-use-before-define': [0] }), []);
});

void test("each rule a directive names is read by ESLint's grammar", function() {
    // Several rules, a description that names a rule, a same-line directive, and a block one.
    assert.deepEqual(
        namedDirectives('later(); // eslint-disable-line eqeqeq, require-await -- not no-use-before-define\n'),
        ['1 require-await -> nexus/require-await'],
    );
    assert.deepEqual(namedDirectives('/* eslint-disable no-use-before-define */\nlater();\n'), [
        '1 no-use-before-define -> nexus/no-use-before-define',
    ]);
    // A bare disable in a line comment is no directive to ESLint.
    assert.deepEqual(namedDirectives('// eslint-disable no-use-before-define\nlater();\n'), []);
    // Nor is the word without its prefix.
    assert.deepEqual(namedDirectives('// disable-next-line no-use-before-define\nlater();\n'), []);
});

void test('a directive-shaped string or template is not a comment', function() {
    assert.deepEqual(
        namedDirectives(
            "const text = '// eslint-disable-next-line no-use-before-define';\nconst other = `/* eslint-disable require-await */`;\n",
        ),
        [],
    );
});

void test('a directive inside an empty block is read', function() {
    assert.deepEqual(namedDirectives('function run() {\n    /* eslint-disable require-await */\n}\n'), [
        '2 require-await -> nexus/require-await',
    ]);
});

void test('a directive ESLint ignores fails the comparison and names the twin id to write', function() {
    const report = formatLintEngineParity({
        files: [
            {
                filePath: 'Thing.ts',
                agreeingRuleCount: 1,
                differences: [],
                directivesNamingTheCoreRule: [
                    { line: 2, named: 'no-use-before-define', twin: 'nexus/no-use-before-define' },
                ],
            },
        ],
        unusedReasons: [],
    });
    assert.equal(report.passes, false);
    assert.ok(
        report.lines.includes(
            '   line 2: a directive names no-use-before-define, which ESLint runs here as nexus/no-use-before-define, ' +
                'so ESLint ignores it: write nexus/no-use-before-define',
        ),
        report.lines.join('\n'),
    );
    assert.equal(
        formatLintEngineParity({
            files: [{ filePath: 'Thing.ts', agreeingRuleCount: 1, differences: [], directivesNamingTheCoreRule: [] }],
            unusedReasons: [],
        }).passes,
        true,
    );
});
