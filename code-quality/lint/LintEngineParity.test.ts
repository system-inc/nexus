// Dependencies - Node
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Nexus
import type { LintEngineFileParityInterface } from '@nexus/code-quality/lint/LintEngineParity';
import { applyStatedReasons, isLintEngineDifferenceReason } from '@nexus/code-quality/lint/LintEngineParity';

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
