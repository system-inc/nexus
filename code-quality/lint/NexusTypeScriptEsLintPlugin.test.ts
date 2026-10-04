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
 * Each source is linted by ESLint with the five wrapped rules on and type information, as a consumer runs
 * them, and the rule ids it reports are compared. The quiet rows are cohere's exemption; the reporting
 * rows are what the exemption must not reach, so a filter wider than cohere's fails here. A source can be
 * linted as a .tsx file, and through typescript-eslint's own plugin in place of this one, which is how a
 * quiet row is shown to be the wrapper's doing rather than a shape the rule never reported.
 */
async function reportedRules(
    source: string,
    options: { fileName?: string; unwrapped?: boolean } = {},
): Promise<string[]> {
    const fileName = options.fileName ?? 'Subject.ts';
    const directory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-brand-'));
    try {
        NodeFileSystem.writeFileSync(
            NodePath.join(directory, 'tsconfig.json'),
            JSON.stringify({
                compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', jsx: 'preserve', types: [] },
            }),
        );
        NodeFileSystem.writeFileSync(NodePath.join(directory, fileName), source);
        const esLint = new ESLint({
            cwd: directory,
            overrideConfigFile: true,
            overrideConfig: [
                ...(options.unwrapped === true
                    ? TypeScriptEsLint.configs.recommended
                    : withNexusTypeScriptEsLintPlugin(TypeScriptEsLint.configs.recommended)),
                {
                    files: ['**/*.ts', '**/*.tsx'],
                    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: directory } },
                    rules: {
                        '@typescript-eslint/no-unused-vars': 'off',
                        '@typescript-eslint/no-unused-private-class-members': 'error',
                        '@typescript-eslint/no-unnecessary-type-parameters': 'error',
                        '@typescript-eslint/no-misused-spread': 'error',
                        '@typescript-eslint/no-confusing-void-expression': 'error',
                        '@typescript-eslint/prefer-nullish-coalescing': [
                            'error',
                            { ignoreTernaryTests: false, ignoreIfStatements: false },
                        ],
                    },
                },
            ],
        });
        const [result] = await esLint.lintFiles([fileName]);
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

/*
 * The rows cohere's prefer_nullish_coalescing_ternary_test.go runs, shared verbatim, so one table proves
 * the ruling in both engines (#cn8sthd). Each source holds one `if` the rule turns into `??=`, and
 * `compiled` says whether React Compiler compiles the function holding it. Three are the sites the
 * waves rewrote, in their long form; the rest pin where the compiled region ends.
 */
const compiledRows: { name: string; source: string; compiled: boolean }[] = [
    {
        name: 'a component',
        source: "export function Badge(properties: { label: string | null }) {\n    let label = properties.label;\n    if(label === null) label = 'none';\n    return <span>{label}</span>;\n}\n",
        compiled: true,
    },
    {
        name: 'an async callback inside a component, as SecretRow',
        source: "import React from 'react';\ndeclare function reveal(): Promise<string | null>;\nexport function SecretRow(properties: { revealed: string | null }) {\n    const onCopy = React.useCallback(async function() {\n        let value: string | null = properties.revealed;\n        if(value === null) {\n            value = await reveal();\n        }\n        return value;\n    }, [properties.revealed]);\n    return <button onClick={onCopy}>copy</button>;\n}\n",
        compiled: true,
    },
    {
        name: 'an effect callback inside a provider, as WebSocketViaSharedWorkerProviderInternal',
        source: "import React from 'react';\ndeclare function createMonitor(): object;\nexport function WebSocketProviderInternal(properties: { children: React.ReactNode }) {\n    const monitorReference: { current: object | null } = React.useRef(null);\n    React.useEffect(function() {\n        if(monitorReference.current === null) {\n            monitorReference.current = createMonitor();\n        }\n    }, []);\n    return <>{properties.children}</>;\n}\n",
        compiled: true,
    },
    {
        name: 'a hook body',
        source: "import React from 'react';\nexport function useStart(initial: number | null) {\n    const [count] = React.useState(0);\n    let start = initial;\n    if(start === null) start = count;\n    return start;\n}\n",
        compiled: true,
    },
    {
        name: 'a hook named with a digit after use',
        source: "import { useState } from 'react';\nexport function use2Things(initial: number | null) {\n    const [count] = useState(0);\n    let start = initial;\n    if(start === null) start = count;\n    return start;\n}\n",
        compiled: true,
    },
    {
        name: 'a component inside a component-named function with no evidence of its own',
        source: "export function Outer() {\n    const Inner = (properties: { label: string | null }) => {\n        let label = properties.label;\n        if(label === null) label = 'none';\n        return <span>{label}</span>;\n    };\n    return Inner;\n}\n",
        compiled: true,
    },
    {
        name: 'a component that takes a ref second',
        source: "export function Field(properties: { label: string | null }, forwardedRef: unknown) {\n    let label = properties.label;\n    if(label === null) label = 'none';\n    return <span ref={forwardedRef}>{label}</span>;\n}\n",
        compiled: true,
    },
    {
        name: 'a helper outside any component',
        source: "export function normalize(stored: string | null) {\n    let label = stored;\n    if(label === null) label = 'none';\n    return label;\n}\n",
        compiled: false,
    },
    {
        name: 'a hook-named function that calls no hook and writes no JSX',
        source: "export function useLabel(stored: string | null) {\n    let label = stored;\n    if(label === null) label = 'none';\n    return label;\n}\n",
        compiled: false,
    },
    {
        name: 'a component-named function with no JSX and no hooks',
        source: "export function Defaults(properties: { label: string | null }) {\n    let label = properties.label;\n    if(label === null) label = 'none';\n    return label;\n}\n",
        compiled: false,
    },
    {
        name: 'a component inside a bare block',
        source: "{\n    function Badge(properties: { label: string | null }) {\n        let label = properties.label;\n        if(label === null) label = 'none';\n        return <span>{label}</span>;\n    }\n    console.info(Badge);\n}\n",
        compiled: false,
    },
    {
        name: 'a component inside a function whose name claims nothing',
        source: "export function plainOuter() {\n    const Inner = (properties: { label: string | null }) => {\n        let label = properties.label;\n        if(label === null) label = 'none';\n        return <span>{label}</span>;\n    };\n    return Inner;\n}\n",
        compiled: false,
    },
    {
        name: 'a component wrapped in a call, which names nothing',
        source: "declare function memo<Type>(component: Type): Type;\nexport const Badge = memo(function(properties: { label: string | null }) {\n    let label = properties.label;\n    if(label === null) label = 'none';\n    return <span>{label}</span>;\n});\n",
        compiled: false,
    },
    {
        name: 'a component name with a non-ASCII capital',
        source: "export function Émile(properties: { label: string | null }) {\n    let label = properties.label;\n    if(label === null) label = 'none';\n    return <span>{label}</span>;\n}\n",
        compiled: false,
    },
    {
        name: 'a component whose props are annotated as a primitive',
        source: "export function Badge(text: string) {\n    let label: string | null = text.length > 0 ? text : null;\n    if(label === null) label = 'none';\n    return <span>{label}</span>;\n}\n",
        compiled: false,
    },
    {
        name: 'a component whose second parameter is not a ref',
        source: "export function Badge(properties: { label: string | null }, other: unknown) {\n    let label = properties.label;\n    if(label === null) label = 'none';\n    return <span>{label}{String(other)}</span>;\n}\n",
        compiled: false,
    },
    {
        name: 'a component whose only JSX is inside a closure',
        source: "export function Badge(properties: { label: string | null }) {\n    let label = properties.label;\n    if(label === null) label = 'none';\n    return () => <span>{label}</span>;\n}\n",
        compiled: false,
    },
];

void test('an if prefer-nullish would turn into ??= is quiet inside a compiled function, as in cohere', async function() {
    await Promise.all(
        compiledRows.map(async function(row) {
            assert.deepEqual(
                await reportedRules(row.source, { fileName: 'Subject.tsx', unwrapped: true }),
                ['@typescript-eslint/prefer-nullish-coalescing'],
                `${row.name}: typescript-eslint's own rule must report here, or the row proves nothing`,
            );
            assert.deepEqual(
                await reportedRules(row.source, { fileName: 'Subject.tsx' }),
                row.compiled ? [] : ['@typescript-eslint/prefer-nullish-coalescing'],
                row.name,
            );
        }),
    );
});

void test('a ternary prefer-nullish would turn into ?? still reports inside a component', async function() {
    assert.deepEqual(
        await reportedRules(
            "export function Badge(properties: { label: string | null }) {\n    const label = properties.label !== null ? properties.label : 'none';\n    return <span>{label}</span>;\n}\n",
            { fileName: 'Subject.tsx' },
        ),
        ['@typescript-eslint/prefer-nullish-coalescing'],
    );
});
