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
