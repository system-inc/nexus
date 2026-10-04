// Dependencies - Node
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Third-party
import { TSESLint as TypeScriptEsLintUtilities } from '@typescript-eslint/utils';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import { NexusJavaScriptAndTypeScriptPlugins } from '@nexus/code-quality/lint/NexusLintConfiguration';

// How many comments the rule reports in a source, linted by ESLint through the plugin consumers load
function reportCount(source: string): number {
    const linter = new TypeScriptEsLintUtilities.Linter({ configType: 'flat' });
    const messages = linter.verify(
        source,
        [
            {
                files: ['**/*.ts'],
                languageOptions: { parser: TypeScriptEsLint.parser },
                plugins: { nexus: NexusJavaScriptAndTypeScriptPlugins.nexus },
                rules: { 'nexus/consistency-no-single-line-jsdoc': 'error' },
            },
        ],
        'Subject.ts',
    );
    assert.deepEqual(
        messages.filter(function(message) {
            return message.ruleId !== 'nexus/consistency-no-single-line-jsdoc';
        }),
        [],
        'the subject did not parse, so this row proves nothing',
    );
    return messages.length;
}

// The plain block header is cohere's own silent row (consistency_no_single_line_jsdoc_test.go), so both engines read the opening alike
const rows: { name: string; source: string; expected: number }[] = [
    { name: 'a one-line JSDoc', source: '/** Does the thing. */\nexport const value = 1;\n', expected: 1 },
    {
        name: 'a JSDoc whose one line of content spans three',
        source: '/**\n * Does the thing.\n */\nexport const value = 1;\n',
        expected: 1,
    },
    {
        name: 'a plain block header written with a star prefix',
        source: '/*\n * Does the thing.\n */\nexport const value = 1;\n',
        expected: 0,
    },
    {
        name: "a plain block header under 'use client'",
        source: "'use client';\n\n/*\n * Does the thing.\n */\nexport const value = 1;\n",
        expected: 0,
    },
    { name: 'a plain one-line block', source: '/* Does the thing. */\nexport const value = 1;\n', expected: 0 },
    {
        name: 'a JSDoc carrying a tag',
        source: '/**\n * Does the thing.\n * @deprecated use the other one\n */\nexport const value = 1;\n',
        expected: 0,
    },
    { name: 'an empty block', source: '/**/\nexport const value = 1;\n', expected: 0 },
];

for(const row of rows) {
    void test(`consistency-no-single-line-jsdoc on ${row.name}`, function() {
        assert.equal(reportCount(row.source), row.expected);
    });
}
