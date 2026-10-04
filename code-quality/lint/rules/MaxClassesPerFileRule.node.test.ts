// Dependencies - Node
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Third-party
import { TSESLint as TypeScriptEsLintUtilities } from '@typescript-eslint/utils';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import { NexusJavaScriptAndTypeScriptPlugins } from '@nexus/code-quality/lint/NexusLintConfiguration';

// The message ids the rule reports on a source, through the plugin consumers load, at the core default
function reportedMessageIds(source: string, ruleName = 'nexus/max-classes-per-file'): (string | undefined)[] {
    const linter = new TypeScriptEsLintUtilities.Linter();
    const messages = linter.verify(
        source,
        [
            {
                files: ['**/*.ts'],
                languageOptions: { parser: TypeScriptEsLint.parser },
                plugins: { nexus: NexusJavaScriptAndTypeScriptPlugins.nexus },
                rules: { [ruleName]: 'error' },
            },
        ],
        'Subject.ts',
    );
    assert.deepEqual(
        messages.filter(function(message) {
            return message.ruleId !== ruleName;
        }),
        [],
        'the subject did not parse, or another rule spoke, so this row proves nothing',
    );
    return messages.map(function(message) {
        return message.messageId;
    });
}

/*
 * The rows of cohere's TestMaxClassesPerFileDoesNotCountAClassDeclaredInsideAFunction, the same sources with
 * the same verdicts, so one ruling is proved in both engines (#cn8sthd). Each quiet row is also run through
 * the core rule, which reports it, so the quiet is the twin's doing.
 */
const rows: { name: string; source: string; reports: boolean }[] = [
    { name: "a class nested in another class's method", source: 'class A { m() { class B {} } }', reports: false },
    { name: 'a class inside a function', source: 'function f(){ class A {} }\nclass B {}', reports: false },
    {
        name: 'classes inside a test callback, as the nexus type tests write them',
        source: "describe('x', () => {\n    class A {}\n    class B {}\n    it('y', () => { class C {} });\n});",
        reports: false,
    },
    {
        name: 'a class inside an arrow beside a top-level one',
        source: 'class A {}\nconst f = () => { class B {} };',
        reports: false,
    },
    { name: 'a class in a namespace still counts', source: 'class A {}\nnamespace N { class B {} }', reports: true },
    { name: 'a class in a bare block still counts', source: 'class A {}\n{ class B {} }', reports: true },
    { name: 'a class in a static block still counts', source: 'class A { static { class B {} } }', reports: true },
    {
        name: 'an expression inside a function still counts without ignoreExpressions',
        source: 'class A {}\nfunction f() { return class {}; }',
        reports: true,
    },
    {
        name: 'two top-level classes beside a nested one still report',
        source: 'class A {}\nclass B {}\nfunction f() { class C {} }',
        reports: true,
    },
    {
        name: 'two top-level classes after a function still report',
        source: 'function f() { class C {} }\nclass A {}\nclass B {}',
        reports: true,
    },
];

void test('a class declared inside a function is not counted, as in cohere', function() {
    for(const row of rows) {
        assert.deepEqual(reportedMessageIds(row.source), row.reports ? ['maximumExceeded'] : [], row.name);
    }
});

void test("each quiet row is one the core rule reports, so the quiet is the twin's", function() {
    const linter = new TypeScriptEsLintUtilities.Linter();
    for(const row of rows.filter(function(candidate) {
        return !candidate.reports;
    })) {
        const messages = linter.verify(
            row.source,
            [
                {
                    files: ['**/*.ts'],
                    languageOptions: { parser: TypeScriptEsLint.parser },
                    rules: { 'max-classes-per-file': 'error' },
                },
            ],
            'Subject.ts',
        );
        assert.deepEqual(
            messages.map(function(message) {
                return message.messageId;
            }),
            ['maximumExceeded'],
            row.name,
        );
    }
});

void test('the core options pass through: a maximum of two, and ignoreExpressions', function() {
    const linter = new TypeScriptEsLintUtilities.Linter();
    const verify = function(source: string, options: unknown): number {
        return linter.verify(
            source,
            [
                {
                    files: ['**/*.ts'],
                    languageOptions: { parser: TypeScriptEsLint.parser },
                    plugins: { nexus: NexusJavaScriptAndTypeScriptPlugins.nexus },
                    rules: { 'nexus/max-classes-per-file': ['error', options] },
                },
            ],
            'Subject.ts',
        ).length;
    };
    assert.equal(verify('class A {}\nclass B {}', 2), 0);
    assert.equal(verify('class A {}\nclass B {}\nclass C {}', { max: 2 }), 1);
    assert.equal(verify('class A {}\nconst b = class {};', { ignoreExpressions: true }), 0);
    assert.equal(verify('class A {}\nconst b = class {};', { ignoreExpressions: false }), 1);
});
