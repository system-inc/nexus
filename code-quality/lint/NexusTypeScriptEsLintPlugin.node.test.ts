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

// Dependencies - Types
import type { Linter } from 'eslint';

/*
 * Each source is linted by ESLint with five of the wrapped rules on, and any others a row turns on, and type information, as a consumer runs
 * them, and the rule ids it reports are compared. The quiet rows are cohere's exemption; the reporting
 * rows are what the exemption must not reach, so a filter wider than cohere's fails here. A source can be
 * linted as a .tsx file, and through typescript-eslint's own plugin in place of this one, which is how a
 * quiet row is shown to be the wrapper's doing rather than a shape the rule never reported.
 */
async function reportedRules(
    source: string,
    options: { fileName?: string; unwrapped?: boolean; rules?: Linter.RulesRecord } = {},
): Promise<string[]> {
    const fileName = options.fileName ?? 'Subject.ts';
    const directory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-brand-'));
    try {
        NodeFileSystem.writeFileSync(
            NodePath.join(directory, 'tsconfig.json'),
            JSON.stringify({
                compilerOptions: {
                    strict: true,
                    target: 'ES2022',
                    module: 'ESNext',
                    jsx: 'preserve',
                    types: [],
                    experimentalDecorators: true,
                },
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
                        ...options.rules,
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

// The reports of one rule, so a row about that rule is not decided by another the source happens to trip
async function reportsOf(
    ruleId: string,
    source: string,
    options: { unwrapped?: boolean; rules?: Linter.RulesRecord } = {},
): Promise<string[]> {
    return (await reportedRules(source, options)).filter(function(reported) {
        return reported === ruleId;
    });
}

/*
 * The rows cohere's no_misused_spread_test.go runs for its complete-copy exemption (#ynneze5), shared
 * verbatim, so one table proves the ruling in both engines (#p67vev4). The quiet rows are fields-only
 * classes typescript-eslint reports; the reporting rows are each clause the exemption must not reach.
 */
const completeCopyRows: { name: string; source: string; reported: boolean }[] = [
    {
        name: 'upstream invalid 69',
        source: '\nclass A {\n  a = 1;\n  public b = 2;\n  private c = 3;\n  protected d = 4;\n  static e = 5;\n}\n\nexport const o = { ...new A() };\n',
        reported: false,
    },
    {
        name: 'upstream invalid 70',
        source: '\nclass A {\n  a = 1;\n}\n\nconst a = new A();\n\nexport const o = { ...a };\n',
        reported: false,
    },
    {
        name: 'upstream invalid 71',
        source: '\nclass A {\n  a = 1;\n}\n\ndeclare const a: A;\n\nexport const o = { ...a };\n',
        reported: false,
    },
    {
        name: 'upstream invalid 72',
        source: '\nclass A {\n  a = 1;\n}\n\ndeclare function getA(): A;\n\nexport const o = { ...getA() };\n',
        reported: false,
    },
    {
        name: 'upstream invalid 74',
        source: '\nclass A {\n  a = 1;\n}\n\nclass B extends A {}\n\nexport const o = { ...new B() };\n',
        reported: false,
    },
    {
        name: 'upstream invalid 75',
        source: '\nclass A {\n  a = 1;\n}\n\ndeclare const a: A | { b: string };\n\nexport const o = { ...a };\n',
        reported: false,
    },
    {
        name: 'upstream invalid 76',
        source: '\nclass A {\n  a = 1;\n}\n\ndeclare const a: A & { b: string };\n\nexport const o = { ...a };\n',
        reported: false,
    },
    {
        name: 'upstream invalid 83',
        source: '\nexport const a = { ...new (class A { static value = 1; })() };\n',
        reported: false,
    },
    {
        name: "a generic abstract base, as Base's PaginationResult",
        source: 'abstract class Page<T> {\n  abstract items: T[];\n  total = 0;\n}\nclass Users extends Page<string> {\n  items: string[] = [];\n}\ndeclare const page: Users;\nexport const o = { ...page, more: true };',
        reported: false,
    },
    {
        name: 'a static method lives on the constructor, which an instance never carried',
        source: 'class A {\n  a = 1;\n  static make(): A { return new A(); }\n}\nexport const o = { ...new A() };',
        reported: false,
    },
    {
        name: 'constructor parameter properties are own properties',
        source: "class A {\n  constructor(public a: number, readonly b: string) {}\n}\nexport const o = { ...new A(1, 'b') };",
        reported: false,
    },
    {
        name: 'decorators our own source declares, on the class, a field and a parameter',
        source: 'function Entity(): ClassDecorator { return () => {}; }\nfunction Field(): PropertyDecorator { return () => {}; }\nfunction Inject(): ParameterDecorator { return () => {}; }\n@Entity()\nclass A {\n  @Field() a = 1;\n  constructor(@Inject() public b: number) {}\n}\ndeclare const a: A;\nexport const o = { ...a };',
        reported: false,
    },
    {
        name: 'every class in a union is exempt',
        source: 'class A {\n  a = 1;\n}\nclass B {\n  b = 2;\n}\ndeclare const value: A | B;\nexport const o = { ...value };',
        reported: false,
    },
    { name: 'a method', source: 'class A {\n  a = 1;\n  m() {}\n}\nexport const o = { ...new A() };', reported: true },
    {
        name: 'a getter',
        source: 'class A {\n  a = 1;\n  get double() { return this.a * 2; }\n}\nexport const o = { ...new A() };',
        reported: true,
    },
    {
        name: 'a setter',
        source: 'class A {\n  a = 1;\n  set value(next: number) { this.a = next; }\n}\nexport const o = { ...new A() };',
        reported: true,
    },
    {
        name: 'an auto-accessor',
        source: 'class A {\n  accessor a = 1;\n}\nexport const o = { ...new A() };',
        reported: true,
    },
    {
        name: 'a #private field, which a spread does not copy',
        source: 'class A {\n  a = 1;\n  #secret = 2;\n}\nexport const o = { ...new A() };',
        reported: true,
    },
    {
        name: 'a method on a base class',
        source: 'class Base {\n  m() {}\n}\nclass A extends Base {\n  a = 1;\n}\nexport const o = { ...new A() };',
        reported: true,
    },
    {
        name: 'a base from a mixin, which has no class declaration to read',
        source: "type Constructor = new (...args: any[]) => object;\nfunction Tagged<T extends Constructor>(Base: T) { return class extends Base { tag = 'x'; }; }\nclass Plain {}\nclass A extends Tagged(Plain) {\n  a = 1;\n}\nexport const o = { ...new A() };",
        reported: true,
    },
    {
        name: 'an ambient class, whose prototype is not ours to read (upstream invalid 67)',
        source: 'declare class A {\n  a: number;\n}\ndeclare const a: A;\nexport const o = { ...a };',
        reported: true,
    },
    {
        name: 'an interface merged into the class, which may describe methods a mixin installs',
        source: 'interface A {\n  m(): void;\n}\nclass A {\n  a = 1;\n}\ndeclare const a: A;\nexport const o = { ...a };',
        reported: true,
    },
    {
        name: 'an ambient decorator, with no implementation in our source',
        source: 'declare function observable(target: object, key: string): void;\nclass A {\n  @observable a = 1;\n}\nexport const o = { ...new A() };',
        reported: true,
    },
    {
        name: 'an ambient decorator on the class alone',
        source: 'declare function sealed(target: Function): void;\n@sealed\nclass A {\n  a = 1;\n}\nexport const o = { ...new A() };',
        reported: true,
    },
    {
        name: 'an ambient decorator on a constructor parameter alone',
        source: 'declare function inject(target: object, key: string | symbol | undefined, index: number): void;\nclass A {\n  constructor(@inject public a: number) {}\n}\nexport const o = { ...new A(1) };',
        reported: true,
    },
    {
        name: 'one class in a union that is not exempt',
        source: 'class A {\n  a = 1;\n}\nclass B {\n  b = 2;\n  m() {}\n}\ndeclare const value: A | B;\nexport const o = { ...value };',
        reported: true,
    },
    {
        name: 'the class itself still reports as a declaration',
        source: 'class A {\n  static a = 1;\n}\nexport const o = { ...A };',
        reported: true,
    },
];

void test('a class instance whose copy loses nothing spreads quietly, as in cohere', async function() {
    await Promise.all(
        completeCopyRows.map(async function(row) {
            assert.deepEqual(
                await reportsOf('@typescript-eslint/no-misused-spread', row.source, { unwrapped: true }),
                ['@typescript-eslint/no-misused-spread'],
                `${row.name}: typescript-eslint's own rule must report here, or the row proves nothing`,
            );
            assert.deepEqual(
                await reportsOf('@typescript-eslint/no-misused-spread', row.source),
                row.reported ? ['@typescript-eslint/no-misused-spread'] : [],
                row.name,
            );
        }),
    );
});

// The registering decorators cohere's no_unused_vars_test.go declares for its decorator rows
const registeringDecorators =
    'declare const registry: string[];\n' +
    'function Table(name: string): ClassDecorator { return () => { registry.push(name); }; }\n' +
    'function Column(): PropertyDecorator { return () => {}; }\n' +
    'function Argument(name: string): ParameterDecorator { return () => { registry.push(name); }; }\n' +
    'export { Table, Column, Argument };\n';

/*
 * The rows cohere's no_unused_vars_test.go runs for its decorator exemption (#ynneze5), shared verbatim.
 * `unwrapped` is what typescript-eslint's own rule reports, so a quiet row is shown to be the wrapper's
 * doing; `wrapped` is what cohere reports
 */
const decoratedBindingRows: {
    name: string;
    source: string;
    allArguments?: boolean;
    unwrapped: number;
    wrapped: number;
}[] = [
    {
        name: 'a class declared only so its class decorator runs',
        source: "export function check(): void {\n    @Table('conflict')\n    class TwoFlags {}\n}\n",
        unwrapped: 1,
        wrapped: 0,
    },
    {
        name: 'the same class without the decorator still reports',
        source: 'export function check(): void {\n    class TwoFlags {}\n}\n',
        unwrapped: 1,
        wrapped: 1,
    },
    {
        name: 'a decorator on a member does not make the class used',
        source: 'export function check(): void {\n    class TwoFlags {\n        @Column() declare a: string;\n    }\n}\n',
        unwrapped: 1,
        wrapped: 1,
    },
    {
        name: 'a parameter declared only so its decorator records it',
        source: "export class Resolver {\n    tickets(@Argument('pagination') pagination: number): string { return 'ok'; }\n}\n",
        unwrapped: 1,
        wrapped: 0,
    },
    {
        name: 'the same parameter without the decorator still reports',
        source: "export class Resolver {\n    tickets(pagination: number): string { return 'ok'; }\n}\n",
        unwrapped: 1,
        wrapped: 1,
    },
    {
        name: 'a decorated parameter does not exempt the undecorated one after it',
        source: "export class Resolver {\n    tickets(@Argument('pagination') pagination: number, extra: string): string { return 'ok'; }\n}\n",
        unwrapped: 2,
        wrapped: 1,
    },
    {
        name: 'a decorated parameter shields the undecorated ones before it',
        source: "export class Resolver {\n    tickets(input: string, first: number, @Argument('context') context: object): string { return 'ok'; }\n}\n",
        unwrapped: 3,
        wrapped: 0,
    },
    {
        name: 'under args all, the undecorated ones before it still report',
        source: "export class Resolver {\n    tickets(input: string, @Argument('context') context: object): string { return 'ok'; }\n}\n",
        allArguments: true,
        unwrapped: 2,
        wrapped: 1,
    },
    {
        name: 'a decorated parameter is used even under args all',
        source: "export class Resolver {\n    tickets(@Argument('pagination') pagination: number, used: string): string { return used; }\n}\n",
        allArguments: true,
        unwrapped: 1,
        wrapped: 0,
    },
];

void test('a decorated class or parameter is used, and shields the parameters before it, as in cohere', async function() {
    await Promise.all(
        decoratedBindingRows.map(async function(row) {
            const rules: Linter.RulesRecord = {
                '@typescript-eslint/no-unused-vars': row.allArguments === true ? ['error', { args: 'all' }] : 'error',
            };
            const source = registeringDecorators + row.source;
            assert.equal(
                (await reportsOf('@typescript-eslint/no-unused-vars', source, { unwrapped: true, rules: rules }))
                    .length,
                row.unwrapped,
                `${row.name}: typescript-eslint's own rule`,
            );
            assert.deepEqual(
                await reportsOf('@typescript-eslint/no-unused-vars', source, { rules: rules }),
                Array.from({ length: row.wrapped }, function() {
                    return '@typescript-eslint/no-unused-vars';
                }),
                row.name,
            );
        }),
    );
});

// The constructor slots cohere's no_extraneous_class_test.go declares for its load-bearing rows
const constructorSlots =
    'type Constructor = new (...args: any[]) => object;\n' +
    'declare function register(target: Constructor): void;\n' +
    'declare function key<Target extends new () => object>(target: Target): void;\n' +
    'declare const scope: ReadonlySet<new () => object>;\n';

/*
 * The rows cohere's no_extraneous_class_test.go runs for its load-bearing exemption (#ynneze5), verbatim.
 * typescript-eslint reports each source's one empty class, except where `upstream` counts more
 */
const loadBearingRows: { name: string; source: string; reported: boolean; upstream?: number }[] = [
    {
        name: 'a base another class extends',
        source: 'class Base {}\nclass Child extends Base {\n  value = 1;\n}\nnew Child();\n',
        reported: false,
    },
    {
        name: 'a constructor-typed parameter',
        source: constructorSlots + 'class Token {}\nregister(Token);\n',
        reported: false,
    },
    {
        name: 'a set of constructors',
        source: constructorSlots + 'class Unrelated {}\nscope.has(Unrelated);\n',
        reported: false,
    },
    {
        name: 'every one of several uses is a constructor slot',
        source: constructorSlots + 'class Token {}\nregister(Token);\nscope.has(Token);\n',
        reported: false,
    },
    {
        name: 'a use as a type does not count against it',
        source: constructorSlots + 'class Token {}\nregister(Token);\ndeclare const typed: Token;\n',
        reported: false,
    },
    {
        name: 'a class expression inline where a constructor is expected',
        source: 'declare function snapshot(entry: { target: new () => object }): void;\nsnapshot({ target: class Target {} });\n',
        reported: false,
    },
    {
        name: 'a const-bound class expression handed only to constructor slots',
        source: constructorSlots + 'const token = class Token {};\nregister(token);\n',
        reported: false,
    },
    { name: 'nothing references it', source: 'class Foo {}\n', reported: true },
    { name: 'a value use that wants no constructor', source: 'class Token {}\nconsole.log(Token);\n', reported: true },
    {
        name: 'one use in a constructor slot and one that is not',
        source: constructorSlots + 'class Token {}\nregister(Token);\nconst alias = Token;\nconsole.log(alias);\n',
        reported: true,
    },
    { name: 'instantiated, which needs no class', source: 'class Foo {}\nconsole.log(new Foo());\n', reported: true },
    {
        name: 'exported, so uses elsewhere decide it',
        source: constructorSlots + 'export class Token {}\nregister(Token);\n',
        reported: true,
    },
    {
        name: 'exported by a specifier',
        source: constructorSlots + 'class Token {}\nregister(Token);\nexport { Token };\n',
        reported: true,
    },
    {
        name: 'extended by an interface, which uses it only as a type',
        source: 'class Shape {}\ninterface Square extends Shape {\n  side: number;\n}\ndeclare const square: Square;\nconsole.log(square);\n',
        reported: true,
    },
    {
        name: 'a let-bound class expression that is reassigned, since the write wants no constructor',
        source: constructorSlots + 'let token = class Token {};\nregister(token);\ntoken = class Other {};\n',
        reported: true,
        upstream: 2,
    },
    {
        name: 'a const-bound class expression also used otherwise',
        source: constructorSlots + 'const token = class {};\nregister(token);\nconsole.log(token);\n',
        reported: true,
    },
    {
        name: 'a class expression inline where no constructor is expected',
        source: 'console.log(class {});\n',
        reported: true,
    },
    {
        name: 'an exported const-bound class expression',
        source: constructorSlots + 'export const token = class {};\nregister(token);\n',
        reported: true,
    },
    {
        name: 'a generic parameter, whose contextual type is inferred from the class itself',
        source:
            constructorSlots +
            "declare function rename<Target>(target: Target, name: string): Target;\nclass Token {}\nrename(Token, 'renamed');\n",
        reported: true,
    },
    {
        name: "a generic constrained to a constructor, which inference can't tell apart",
        source: constructorSlots + 'class Token {}\nkey(Token);\n',
        reported: true,
    },
    {
        name: 'implemented rather than extended',
        source: 'class Shape {}\nclass Square implements Shape {\n  side = 1;\n}\nnew Square();\n',
        reported: true,
    },
];

void test('an empty class that is a base, or only ever a constructor, is load-bearing, as in cohere', async function() {
    const rules: Linter.RulesRecord = {
        '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
    };
    await Promise.all(
        loadBearingRows.map(async function(row) {
            assert.deepEqual(
                (
                    await reportsOf('@typescript-eslint/no-extraneous-class', row.source, {
                        unwrapped: true,
                        rules: rules,
                    })
                ).length,
                row.upstream ?? 1,
                `${row.name}: typescript-eslint's own rule must report here, or the row proves nothing`,
            );
            assert.deepEqual(
                await reportsOf('@typescript-eslint/no-extraneous-class', row.source, { rules: rules }),
                row.reported ? ['@typescript-eslint/no-extraneous-class'] : [],
                row.name,
            );
        }),
    );
});
