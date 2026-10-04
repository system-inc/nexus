// Dependencies - Node
import assert from 'node:assert/strict';
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';
import { test } from 'node:test';

// Dependencies - Third-party
import { TSESLint as TypeScriptEsLintUtilities } from '@typescript-eslint/utils';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import { NexusJavaScriptAndTypeScriptPlugins } from '@nexus/code-quality/lint/NexusLintConfiguration';

/*
 * The subject file is linted by ESLint with nexus/require-await on, through the plugin consumers load,
 * with type information or without it, and how many functions it reports is returned. The rows are the
 * fixtures of cohere's core/require_await_test.go, the same sources with the same verdicts, so one ruling
 * is proved in both engines (#cn8sthd).
 */
async function reportCount(source: string, typed: boolean): Promise<number> {
    const directory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-require-await-'));
    try {
        NodeFileSystem.writeFileSync(
            NodePath.join(directory, 'tsconfig.json'),
            JSON.stringify({ compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', types: [] } }),
        );
        NodeFileSystem.writeFileSync(NodePath.join(directory, 'Subject.ts'), source);
        const esLint = new TypeScriptEsLintUtilities.ESLint({
            cwd: directory,
            overrideConfigFile: true,
            overrideConfig: [
                {
                    files: ['**/*.ts'],
                    languageOptions: {
                        parser: TypeScriptEsLint.parser,
                        parserOptions: typed ? { projectService: true, tsconfigRootDir: directory } : {},
                    },
                    plugins: { nexus: NexusJavaScriptAndTypeScriptPlugins.nexus },
                    rules: { 'nexus/require-await': 'error' },
                },
            ],
        });
        const [result] = await esLint.lintFiles(['Subject.ts']);
        assert.ok(result, 'ESLint returned no result for the subject file');
        assert.deepEqual(
            result.messages.filter(function(message) {
                return message.ruleId !== 'nexus/require-await';
            }),
            [],
            'the subject did not parse, or another rule spoke, so this row proves nothing',
        );
        return result.messages.length;
    }
    finally {
        NodeFileSystem.rmSync(directory, { recursive: true, force: true });
    }
}

const useMemoPrelude =
    'function useMemo<T>(factory: () => T, dependencies: unknown[]): T {\n' +
    '    void dependencies;\n    return factory();\n}\nfunction exportFile(): void {}\n';

// Positions whose declared type demands a promise: silent with type information, reported without it
const contractRows: { name: string; source: string }[] = [
    {
        name: 'collectors in a map typed => Promise',
        source:
            'type CollectorType = (key: string) => Promise<number>;\n' +
            'const collectors: Record<string, CollectorType> = {\n' +
            '    wired: async function (key: string): Promise<number> { return Promise.resolve(key.length); },\n' +
            '    notWiredYet: async function (key: string): Promise<number> { return 0; },\n};\nvoid collectors;\n',
    },
    {
        name: 'a function expression assigned to a Promise-typed const, as AdsRegistry writes it',
        source:
            'type SpendCollectorType = (options: { days: number }) => Promise<number[]>;\n' +
            'const collectLinkedInSpend: SpendCollectorType = async function(options) {\n' +
            '    void options;\n    return [];\n};\nvoid collectLinkedInSpend;\n',
    },
    {
        name: 'an async callback passed where the declared parameter returns a promise',
        source:
            'async function withClient<T>(callback: (client: { name: string }) => Promise<T>): Promise<T> {\n' +
            '    return await callback({ name: "client" });\n}\n' +
            'void withClient(async function (client) { return client.name; });\n',
    },
    {
        name: 'a constraint that demands a promise',
        source:
            'function runTask<T extends () => Promise<void>>(task: T): T { return task; }\n' +
            'void runTask(async function () { return; });\n',
    },
    {
        name: 'an instantiated interface method',
        source:
            'interface RegistryInterface<T> { register(handler: T): void; }\n' +
            'declare const registry: RegistryInterface<() => Promise<number>>;\n' +
            'registry.register(async () => { return 1; });\n',
    },
    {
        name: 'explicit type arguments',
        source:
            'function identity<T>(value: T): T { return value; }\n' +
            'const handler = identity<() => Promise<number>>(async () => { return 1; });\nvoid handler;\n',
    },
    {
        name: 'a generic return read from its typed position',
        source:
            useMemoPrelude +
            'const items: { label: string; onSelected: () => Promise<void> }[] = useMemo(function () {\n' +
            '    return [{ label: "Export", onSelected: async function () { exportFile(); } }];\n}, []);\nvoid items;\n',
    },
    {
        name: 'a factory whose return type is annotated',
        source:
            useMemoPrelude +
            'const items = useMemo(function (): { onSelected: () => Promise<void> }[] {\n' +
            '    return [{ onSelected: async function () { exportFile(); } }];\n}, []);\nvoid items;\n',
    },
    {
        name: 'a class method implementing an interface member that returns a promise',
        source:
            'interface AdapterInterface { fetchBalances: () => Promise<number[]>; }\n' +
            'class ScaffoldedAdapter implements AdapterInterface {\n' +
            '    async fetchBalances(): Promise<number[]> { return []; }\n}\nvoid ScaffoldedAdapter;\n',
    },
    {
        name: 'a class method overriding one that returns a promise',
        source:
            'class Base { async run(): Promise<number> { await 0; return 1; } }\n' +
            'class Derived extends Base { async run() { return 1; } }\nvoid Derived;\n',
    },
    {
        name: 'satisfies a promise-returning type',
        source: 'type F = () => Promise<number>;\nconst f = (async () => 1) satisfies F;\nvoid f;\n',
    },
    {
        name: 'a default parameter typed => Promise',
        source: 'function g(f: () => Promise<number> = async () => 1) { void f; }\nvoid g;\n',
    },
    {
        name: 'returned from a function typed => Promise',
        source: 'function make(): () => Promise<number> { return async () => 1; }\nvoid make;\n',
    },
];

// No position demands a promise: reported with type information or without it
const reportingRows: { name: string; source: string }[] = [
    {
        name: 'a declaration, which has no position',
        source: 'async function notWiredYet(key: string): Promise<number> { return 0; }\nvoid notWiredYet;\n',
    },
    {
        name: 'a contract that accepts a value or a promise',
        source:
            'type EitherType = (key: string) => number | Promise<number>;\n' +
            'const handler: EitherType = async function (key: string): Promise<number> { return key.length; };\n' +
            'void handler;\n',
    },
    {
        name: 'a contract that does not mention a promise',
        source: 'const handler: () => unknown = async () => { return 1; };\nvoid handler;\n',
    },
    {
        name: 'Array.map, whose U the callback itself inferred',
        source: 'function sync(): number { return 1; }\nconst values = [1, 2].map(async (n) => n + sync());\nvoid values;\n',
    },
    {
        name: 'identity, whose T the callback itself inferred',
        source: 'function identity<T>(value: T): T { return value; }\nconst handler = identity(async () => { return 1; });\nvoid handler;\n',
    },
    {
        name: 'useMemo over an object literal, whose T the callback itself inferred',
        source:
            useMemoPrelude +
            'const items = useMemo(function () {\n' +
            '    return [{ label: "Export", onSelected: async function () { exportFile(); } }];\n}, []);\nvoid items;\n',
    },
    {
        name: 'a typed position that does not declare the member',
        source:
            useMemoPrelude +
            'const items: { label: string }[] = useMemo(function () {\n' +
            '    return [{ label: "Export", onSelected: async function () { exportFile(); } }];\n}, []);\nvoid items;\n',
    },
    {
        name: 'a class method with no interface',
        source: 'class PlainAdapter {\n    async fetchBalances(): Promise<number[]> { return []; }\n}\nvoid PlainAdapter;\n',
    },
    {
        name: "an object literal's method, which has no contextual type of its own",
        source: 'const x: { run(): Promise<number> } = { async run() { return 1; } };\nvoid x;\n',
    },
];

for(const row of contractRows) {
    void test(`nexus/require-await is silent on ${row.name}`, async function() {
        assert.equal(await reportCount(row.source, true), 0);
    });
    void test(`nexus/require-await without type information reports ${row.name}, as the core rule does`, async function() {
        assert.ok((await reportCount(row.source, false)) > 0);
    });
}

for(const row of reportingRows) {
    void test(`nexus/require-await reports ${row.name}`, async function() {
        assert.ok((await reportCount(row.source, true)) > 0);
    });
}
