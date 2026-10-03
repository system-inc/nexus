// Dependencies - Node
import assert from 'node:assert/strict';
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';
import { test } from 'node:test';

// Dependencies - Third-party
import { ESLint } from 'eslint';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import { withNexusTypeScriptEsLintPlugin } from '@nexus/code-quality/lint/NexusTypeScriptEsLintPlugin';

/*
 * Each source is linted by ESLint with the two wrapped rules on and type information, as a consumer runs
 * them, and the rule ids it reports are compared. The quiet rows are cohere's exemption; the reporting
 * rows are what the exemption must not reach, so a filter wider than cohere's fails here.
 */
async function reportedRules(source: string): Promise<string[]> {
    const directory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-brand-'));
    try {
        NodeFileSystem.writeFileSync(
            NodePath.join(directory, 'tsconfig.json'),
            JSON.stringify({ compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', types: [] } }),
        );
        NodeFileSystem.writeFileSync(NodePath.join(directory, 'Subject.ts'), source);
        const esLint = new ESLint({
            cwd: directory,
            overrideConfigFile: true,
            overrideConfig: [
                ...withNexusTypeScriptEsLintPlugin(TypeScriptEsLint.configs.recommended),
                {
                    files: ['**/*.ts'],
                    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: directory } },
                    rules: {
                        '@typescript-eslint/no-unused-vars': 'off',
                        '@typescript-eslint/no-unused-private-class-members': 'error',
                        '@typescript-eslint/no-unnecessary-type-parameters': 'error',
                    },
                },
            ],
        });
        const [result] = await esLint.lintFiles(['Subject.ts']);
        assert.ok(result, 'ESLint returned no result for the subject file');
        assert.deepEqual(
            result.messages.filter(function(message) {
                return message.ruleId === null;
            }),
            [],
            'the subject did not parse, so this row proves nothing',
        );
        return result.messages.map(function(message) {
            return message.ruleId ?? '';
        });
    }
    finally {
        NodeFileSystem.rmSync(directory, { recursive: true, force: true });
    }
}

void test('a declare brand and the type parameter it carries are quiet, as in cohere', async function() {
    assert.deepEqual(
        await reportedRules(
            'export class WorkerQueueBinding<MessageType> {\n    declare private readonly __brand: MessageType;\n    constructor(readonly name: string) {}\n}\n',
        ),
        [],
    );
    assert.deepEqual(
        await reportedRules('export class DatabaseBinding {\n    declare private readonly __database: \'Database\';\n}\n'),
        [],
    );
});

void test('an ordinary unused private member still reports', async function() {
    assert.deepEqual(
        await reportedRules('export class Holder {\n    private readonly unused = 1;\n}\n'),
        ['@typescript-eslint/no-unused-private-class-members'],
    );
});

void test('a type parameter an ordinary property carries still reports', async function() {
    assert.deepEqual(
        await reportedRules('export class Holder<ValueType> {\n    readonly value: ValueType | undefined = undefined;\n}\n'),
        ['@typescript-eslint/no-unnecessary-type-parameters'],
    );
});

void test('a function type parameter used once still reports', async function() {
    assert.deepEqual(
        await reportedRules('export function show<ValueType>(value: ValueType): void {\n    console.info(value);\n}\n'),
        ['@typescript-eslint/no-unnecessary-type-parameters'],
    );
});

void test('a declare field whose type declares its own parameter of the same name does not carry the class one', async function() {
    assert.deepEqual(
        await reportedRules(
            'export class Holder<ValueType> {\n    declare readonly make: <ValueType>(value: ValueType) => ValueType;\n}\n',
        ),
        ['@typescript-eslint/no-unnecessary-type-parameters'],
    );
});
