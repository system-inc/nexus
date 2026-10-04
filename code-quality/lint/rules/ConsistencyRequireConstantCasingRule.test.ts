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
 * The subject file is linted by ESLint with this one rule on, through the plugin consumers load, with type information or without it, beside
 * any other files the case gives, and what it reports is returned. cohere's port reads the same
 * heritage, and its fixtures are the same rows (#w26f1b0).
 */
async function reportedMessageIds(files: Record<string, string>, typed: boolean): Promise<string[]> {
    const directory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-constant-casing-'));
    try {
        NodeFileSystem.writeFileSync(
            NodePath.join(directory, 'tsconfig.json'),
            JSON.stringify({ compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', types: [] } }),
        );
        for(const [fileName, source] of Object.entries(files)) {
            NodeFileSystem.writeFileSync(NodePath.join(directory, fileName), source);
        }
        // typescript-eslint's typing of ESLint, whose plugin type is its own rule module's; ESLint's own
        // plugin type does not accept a typescript-eslint rule module as written.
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
                    rules: { 'nexus/consistency-require-constant-casing': 'error' },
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
        // typescript-eslint's LintMessage carries no messageId, so the instance clause is named by its own
        // text, which no other message of the rule has, and anything else keeps its rule and text.
        return result.messages.map(function(message) {
            if(message.message.includes('holds an instance and should be camelCase')) return 'requireCamelCaseInstance';
            return (message.ruleId ?? '') + ': ' + message.message;
        });
    }
    finally {
        NodeFileSystem.rmSync(directory, { recursive: true, force: true });
    }
}

const typedDocument =
    'export class TypedDocumentString<TResult, TVariables> extends String {\n' +
    '    constructor(private value: string) { super(value); }\n}\n';

// Each row runs typed and untyped: a class this file declares is read through scope either way.
const sameFileRows: { name: string; source: string; expected: string[] }[] = [
    {
        name: 'a same-file class extending String',
        source: typedDocument + "export const AccountDocument = new TypedDocumentString<1, 2>('query { a }');\n",
        expected: [],
    },
    {
        name: 'a same-file class extending Map',
        source: 'class Registry extends Map<string, number> {}\nexport const Registries = new Registry();\n',
        expected: [],
    },
    {
        name: 'a container reached through two classes',
        source: 'class Base extends Set<string> {}\nclass Tags extends Base {}\nexport const AllTags = new Tags();\n',
        expected: [],
    },
    {
        name: 'a class extending a class of ours',
        source: 'class Service {}\nclass NetworkService extends Service {}\nexport const NetworkServiceSingleton = new NetworkService();\n',
        expected: ['requireCamelCaseInstance'],
    },
    {
        name: 'a class extending nothing',
        source: 'class NetworkService {}\nexport const NetworkServiceSingleton = new NetworkService();\n',
        expected: ['requireCamelCaseInstance'],
    },
];

for(const row of sameFileRows) {
    void test('typed, ' + row.name, async function() {
        assert.deepEqual(await reportedMessageIds({ 'Subject.ts': row.source }, true), row.expected);
    });
    void test('untyped, ' + row.name, async function() {
        assert.deepEqual(await reportedMessageIds({ 'Subject.ts': row.source }, false), row.expected);
    });
}

const importingSubject =
    "import { TypedDocumentString } from './Documents';\n" +
    "export const AccountDocument = new TypedDocumentString<1, 2>('query { a }');\n";

/*
 * An imported class can only be followed through the checker. With types it is exempt like a same-file one;
 * without them the heritage cannot be read and the instance reports, which is a missed exemption, never an
 * invented finding.
 */
void test('an imported class extending String is exempt with types', async function() {
    assert.deepEqual(
        await reportedMessageIds({ 'Documents.ts': typedDocument, 'Subject.ts': importingSubject }, true),
        [],
    );
});

void test('an imported class extending String reports without types', async function() {
    assert.deepEqual(
        await reportedMessageIds({ 'Documents.ts': typedDocument, 'Subject.ts': importingSubject }, false),
        ['requireCamelCaseInstance'],
    );
});

void test('an imported class extending a class of ours reports with types', async function() {
    assert.deepEqual(
        await reportedMessageIds(
            {
                'Documents.ts':
                    'export class Service {}\nexport class TypedDocumentString<TResult, TVariables> extends Service {}\n',
                'Subject.ts': importingSubject,
            },
            true,
        ),
        ['requireCamelCaseInstance'],
    );
});
