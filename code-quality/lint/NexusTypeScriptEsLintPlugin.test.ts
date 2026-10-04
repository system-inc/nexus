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
 * Each source is linted by ESLint with the four wrapped rules on and type information, as a consumer runs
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
                        '@typescript-eslint/no-misused-spread': 'error',
                        '@typescript-eslint/no-confusing-void-expression': 'error',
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
        await reportedRules(
            "export class DatabaseBinding {\n    declare private readonly __database: 'Database';\n}\n",
        ),
        [],
    );
});

void test('an ordinary unused private member still reports', async function() {
    assert.deepEqual(await reportedRules('export class Holder {\n    private readonly unused = 1;\n}\n'), [
        '@typescript-eslint/no-unused-private-class-members',
    ]);
});

void test('a type parameter an ordinary property carries still reports', async function() {
    assert.deepEqual(
        await reportedRules(
            'export class Holder<ValueType> {\n    readonly value: ValueType | undefined = undefined;\n}\n',
        ),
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

void test('a private member its own class reads through another instance is quiet, as in cohere', async function() {
    assert.deepEqual(
        await reportedRules(
            'export class Outer {\n    private secret = 1;\n\n    make(): object {\n        return class {\n            read(): number {\n                const outer = new Outer();\n                return outer.secret;\n            }\n        };\n    }\n}\n',
        ),
        [],
    );
    assert.deepEqual(
        await reportedRules(
            "export class Amount {\n    private padded(): string {\n        return '0';\n    }\n\n    static render(): string {\n        const rounded = new Amount();\n        return rounded.padded();\n    }\n}\n",
        ),
        [],
    );
});

void test('a private member only written through another instance still reports', async function() {
    assert.deepEqual(
        await reportedRules(
            'export class Box {\n    private value = 0;\n\n    static reset(other: Box): void {\n        other.value = 1;\n    }\n}\n',
        ),
        ['@typescript-eslint/no-unused-private-class-members'],
    );
    assert.deepEqual(
        await reportedRules(
            'export class Outer {\n    private secret = 1;\n\n    make(): object {\n        return class {\n            secret = 2;\n            read(): number {\n                return this.secret;\n            }\n        };\n    }\n}\n',
        ),
        ['@typescript-eslint/no-unused-private-class-members'],
    );
});

void test('a type witness is quiet, as in cohere: typeOnly and the exact type-equality idiom', async function() {
    assert.deepEqual(
        await reportedRules('export function typeOnly<Shape>(): Shape {\n    return null as unknown as Shape;\n}\n'),
        [],
    );
    assert.deepEqual(
        await reportedRules(
            'export type IsExactlyType<LeftType, RightType> =\n    (<T>() => T extends LeftType ? 1 : 2) extends <T>() => T extends RightType ? 1 : 2 ? true : false;\n',
        ),
        [],
    );
});

void test('a return-only type parameter that can be a cast still reports', async function() {
    assert.deepEqual(
        await reportedRules(
            'declare const raw: unknown;\nexport function fromEnvironment<CredentialsType>(): CredentialsType {\n    return raw as CredentialsType;\n}\n',
        ),
        ['@typescript-eslint/no-unnecessary-type-parameters'],
    );
    assert.deepEqual(
        await reportedRules(
            'export class Holder {\n    read<ValueType>(): ValueType {\n        return null as unknown as ValueType;\n    }\n}\n',
        ),
        ['@typescript-eslint/no-unnecessary-type-parameters'],
    );
    assert.deepEqual(
        await reportedRules(
            'export function make<ValueType>(input: string): ValueType {\n    console.info(input);\n    return null as unknown as ValueType;\n}\n',
        ),
        ['@typescript-eslint/no-unnecessary-type-parameters'],
    );
});

void test('a string spread is quiet, as in cohere: into an array and into a call', async function() {
    assert.deepEqual(
        await reportedRules(
            "export function latin(text: string): string {\n    return [...text].filter(function(character) {\n        return character.charCodeAt(0) <= 0xff;\n    }).join('');\n}\n",
        ),
        [],
    );
    assert.deepEqual(
        await reportedRules('export function show(text: string): void {\n    console.info(...text);\n}\n'),
        [],
    );
});

void test('a spread that loses data still reports: a Map and a Promise into an object', async function() {
    assert.deepEqual(
        await reportedRules(
            'export function copy(values: Map<string, number>): object {\n    return { ...values };\n}\n',
        ),
        ['@typescript-eslint/no-misused-spread'],
    );
    assert.deepEqual(
        await reportedRules(
            'export function copy(pending: Promise<number>): object {\n    return { ...pending };\n}\n',
        ),
        ['@typescript-eslint/no-misused-spread'],
    );
});

void test('an undefined-typed expression in a value position is quiet, as in cohere', async function() {
    assert.deepEqual(
        await reportedRules(
            'declare function first<ItemType>(values: ItemType[]): ItemType | undefined;\ndeclare function nothing(): undefined;\nexport async function probe(pending: Promise<undefined>): Promise<unknown[]> {\n    const firstValue = first([]);\n    const settled = await pending;\n    const empty = nothing();\n    return [firstValue, settled, empty];\n}\n',
        ),
        [],
    );
});

void test('a void-typed expression in a value position still reports, a constrained type parameter included', async function() {
    assert.deepEqual(
        await reportedRules(
            'declare function sideEffect(): void;\nexport function control(): unknown {\n    const result = sideEffect();\n    return result;\n}\n',
        ),
        ['@typescript-eslint/no-confusing-void-expression'],
    );
    assert.deepEqual(
        await reportedRules(
            'export function run<ResultType extends void>(make: () => ResultType, fallback: ResultType): unknown {\n    const result = make();\n    return [result, fallback];\n}\n',
        ),
        ['@typescript-eslint/no-confusing-void-expression'],
    );
    assert.deepEqual(
        await reportedRules(
            'export async function settle(pending: Promise<void>): Promise<unknown> {\n    const settled = await pending;\n    return settled;\n}\n',
        ),
        ['@typescript-eslint/no-confusing-void-expression'],
    );
});
