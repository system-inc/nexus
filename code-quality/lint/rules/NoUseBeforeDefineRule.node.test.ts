// Dependencies - Node
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Third-party
import { TSESLint as TypeScriptEsLintUtilities } from '@typescript-eslint/utils';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import { NexusJavaScriptAndTypeScriptPlugins } from '@nexus/code-quality/lint/NexusLintConfiguration';
import { esLintCoreRule } from '@nexus/code-quality/lint/utilities/EsLintCoreRuleUtilities';

// The message ids a rule reports on a source at its defaults: the twin through the plugin consumers load, or
// the core rule it runs, registered under a scratch plugin since a bare core name needs no plugin
function reportedMessageIds(source: string, twin: boolean): (string | undefined)[] {
    const ruleName = twin ? 'nexus/no-use-before-define' : 'core/no-use-before-define';
    const linter = new TypeScriptEsLintUtilities.Linter();
    const messages = linter.verify(
        source,
        [
            {
                files: ['**/*.ts'],
                languageOptions: { parser: TypeScriptEsLint.parser },
                plugins: {
                    nexus: NexusJavaScriptAndTypeScriptPlugins.nexus,
                    core: {
                        rules: {
                            'no-use-before-define': esLintCoreRule('no-use-before-define', 'core/no-use-before-define'),
                        },
                    },
                } as Record<string, TypeScriptEsLintUtilities.FlatConfig.Plugin>,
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
 * The rows of cohere's no_use_before_define_cycle_test.go, the same sources with the same verdicts, so one
 * ruling is proved in both engines (#p67vev4). Every row is reported by the core rule, so a quiet row is the
 * twin's doing and a reporting row is one the exemption must not reach.
 */
const exemptRows: { name: string; source: string }[] = [
    {
        name: 'two function declarations calling each other',
        source: '\nexport function collectSelections(node: { children: unknown[] }): number {\n    return visitSelection(node);\n}\nfunction visitSelection(node: { children: unknown[] }): number {\n    return node.children.length === 0 ? 0 : collectSelections({ children: [] });\n}\n',
    },
    {
        name: 'three function declarations in a ring',
        source: '\nexport function first(): number { return second(); }\nfunction second(): number { return third(); }\nfunction third(): number { return first(); }\n',
    },
    {
        name: 'two entities whose relation thunks name each other',
        source: "\ndeclare function OrmOneToMany(target: () => unknown, options?: object): (target: unknown, context: unknown) => void;\ndeclare function OrmManyToOne(target: () => unknown): (target: unknown, context: unknown) => void;\nexport class Author {\n    @OrmOneToMany(() => Post, { inverseSide: 'author' })\n    posts?: unknown;\n}\nexport class Post {\n    @OrmManyToOne(() => Author)\n    author?: unknown;\n}\n",
    },
    {
        name: 'the same pair declared inside a function body',
        source: '\ndeclare function OrmOneToMany(target: () => unknown): (target: unknown, context: unknown) => void;\nexport function buildSchema(): unknown[] {\n    class Author {\n        @OrmOneToMany(() => Post)\n        posts?: unknown;\n    }\n    class Post {\n        @OrmOneToMany(() => Author)\n        authors?: unknown;\n    }\n    return [Author, Post];\n}\n',
    },
];

const reportedRows: { name: string; source: string }[] = [
    {
        name: 'a function declaration called before it, with no cycle',
        source: '\nexport function run(): number { return helper(); }\nfunction helper(): number { return 1; }\n',
    },
    {
        name: 'a decorator thunk naming a class that does not name back',
        source: '\ndeclare function OrmOneToMany(target: () => unknown): (target: unknown, context: unknown) => void;\nexport class Author {\n    @OrmOneToMany(() => Post)\n    posts?: unknown;\n}\nexport class Post {}\n',
    },
    {
        name: 'a static initializer reading the other class of a cycle',
        source: '\nexport class Author {\n    static related = Post.name;\n}\nexport class Post {\n    static related = Author.name;\n}\n',
    },
    {
        name: 'a thunk passed to an ordinary call in a cycle',
        source: '\ndeclare function register(target: () => unknown): unknown;\nexport class Author {\n    static relation = register(() => Post);\n}\nexport class Post {\n    static relation = register(() => Author);\n}\n',
    },
    {
        name: 'a decorator callback with parameters in a cycle',
        source: '\ndeclare function OrmOneToMany(target: (kind: string) => unknown): (target: unknown, context: unknown) => void;\nexport class Author {\n    @OrmOneToMany((kind) => (kind.length > 0 ? Post : undefined))\n    posts?: unknown;\n}\nexport class Post {\n    @OrmOneToMany(() => Author)\n    authors?: unknown;\n}\n',
    },
    {
        name: 'an immediately invoked function in a cycle',
        source: '\nexport const first = (() => second)();\nexport const second = (): unknown => first;\n',
    },
];

void test('a forward reference in a cycle no ordering removes, that cannot run early, is quiet, as in cohere', function() {
    for(const row of exemptRows) {
        assert.ok(reportedMessageIds(row.source, false).length > 0, `${row.name}: the core rule must report here`);
        assert.deepEqual(reportedMessageIds(row.source, true), [], row.name);
    }
});

void test('a forward reference that can run early or be reordered still reports', function() {
    for(const row of reportedRows) {
        const core = reportedMessageIds(row.source, false);
        assert.ok(core.length > 0, `${row.name}: the core rule must report here`);
        assert.deepEqual(reportedMessageIds(row.source, true), core, row.name);
    }
});
