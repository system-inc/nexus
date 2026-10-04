// Dependencies - Node
import assert from 'node:assert/strict';
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';
import { test } from 'node:test';

// Dependencies - Third-party
import { TSESLint as TypeScriptEsLintUtilities } from '@typescript-eslint/utils';
import EsLintPluginReact from 'eslint-plugin-react';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import { NexusReactPlugins } from '@nexus/code-quality/lint/NexusReactLintConfiguration';

/*
 * The subject is linted as a .tsx file with type information, through the react plugin consumers load or
 * through eslint-plugin-react's own, and the message ids it reports are returned.
 */
async function reportedMessageIds(source: string, options: object, unwrapped = false): Promise<unknown[]> {
    const directory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-button-type-'));
    try {
        NodeFileSystem.writeFileSync(
            NodePath.join(directory, 'tsconfig.json'),
            JSON.stringify({
                compilerOptions: { strict: true, target: 'ES2022', module: 'ESNext', jsx: 'preserve', types: [] },
            }),
        );
        NodeFileSystem.writeFileSync(NodePath.join(directory, 'Subject.tsx'), source);
        const esLint = new TypeScriptEsLintUtilities.ESLint({
            cwd: directory,
            overrideConfigFile: true,
            overrideConfig: [
                {
                    files: ['**/*.tsx'],
                    languageOptions: {
                        parser: TypeScriptEsLint.parser,
                        parserOptions: { projectService: true, tsconfigRootDir: directory },
                    },
                    plugins: { react: unwrapped ? EsLintPluginReact : NexusReactPlugins.react },
                    rules: { 'react/button-has-type': ['error', options] },
                },
            ],
        });
        const [result] = await esLint.lintFiles(['Subject.tsx']);
        assert.ok(result, 'ESLint returned no result for the subject file');
        assert.deepEqual(
            result.messages.filter(function(message) {
                return message.ruleId !== 'react/button-has-type';
            }),
            [],
            'the subject did not parse, or another rule spoke, so this row proves nothing',
        );
        // Read through `in`, because typescript-eslint's message type leaves out the id ESLint sets on it
        return result.messages.map(function(message): unknown {
            return 'messageId' in message ? message.messageId : undefined;
        });
    }
    finally {
        NodeFileSystem.rmSync(directory, { recursive: true, force: true });
    }
}

const properties = "interface ButtonProperties { type?: 'button' | 'submit' | 'reset'; }\n";

/*
 * The rows of cohere's TestButtonHasTypeTrustsAProvenType, the same sources with the same verdicts, so one
 * ruling is proved in both engines (#cn8sthd). Each silent row is also run through eslint-plugin-react's
 * own rule, which must report it, so the silence is the wrapper's doing.
 */
const silentRows: { name: string; source: string }[] = [
    {
        name: 'Button.tsx, a defaulted prop typed as the three literals',
        source:
            properties + "function Button({ type = 'button' }: ButtonProperties) { return <button type={type} />; }\n",
    },
    { name: 'a single literal const', source: "const kind = 'submit' as const;\nconst a = <button type={kind} />;\n" },
    {
        name: 'a typed branch of a ternary',
        source: "declare const condition: boolean;\ndeclare const kind: 'reset' | 'button';\nconst a = <button type={condition ? 'submit' : kind} />;\n",
    },
    {
        name: 'a string enum whose members are all valid',
        source: "enum Kind { Plain = 'button', Send = 'submit' }\ndeclare const kind: Kind;\nconst a = <button type={kind} />;\n",
    },
    {
        name: 'createElement with a typed shorthand',
        source: "declare const React: { createElement(...a: unknown[]): unknown };\ndeclare const type: 'button' | 'submit';\nReact.createElement('button', { type });\n",
    }, // The checker folds the template to the literal "button", so nothing can submit
    { name: 'a template the checker folds to a literal', source: `const a = <button type={\`bu\${''}tton\`}/>;\n` },
];

const reportingRows: { name: string; source: string; options: object }[] = [
    {
        name: 'the same prop with no default can be undefined',
        source: properties + 'function Button({ type }: ButtonProperties) { return <button type={type} />; }\n',
        options: {},
    },
    { name: 'a string', source: 'declare const kind: string;\nconst a = <button type={kind} />;\n', options: {} },
    {
        name: 'a union with one invalid member',
        source: "declare const kind: 'button' | 'foo';\nconst a = <button type={kind} />;\n",
        options: {},
    },
    { name: 'any', source: 'declare const kind: any;\nconst a = <button type={kind} />;\n', options: {} },
    {
        name: 'a valid union with a member the config forbids',
        source:
            properties + "function Button({ type = 'button' }: ButtonProperties) { return <button type={type} />; }\n",
        options: { reset: false },
    },
    {
        name: 'a string enum with one invalid member',
        source: "enum Kind { Plain = 'button', Odd = 'menu' }\ndeclare const kind: Kind;\nconst a = <button type={kind} />;\n",
        options: {},
    },
    {
        name: 'createElement with an untyped shorthand',
        source: "declare const React: { createElement(...a: unknown[]): unknown };\ndeclare const type: string;\nReact.createElement('button', { type });\n",
        options: {},
    },
];

void test('a type the checker proves permitted is trusted, as in cohere', async function() {
    await Promise.all(
        silentRows.map(async function(row) {
            assert.deepEqual(
                await reportedMessageIds(row.source, {}, true),
                ['complexType'],
                `${row.name}: eslint-plugin-react's own rule must report here, or the row proves nothing`,
            );
            assert.deepEqual(await reportedMessageIds(row.source, {}), [], row.name);
        }),
    );
});

void test('a type that could be anything else still reports', async function() {
    await Promise.all(
        reportingRows.map(async function(row) {
            assert.deepEqual(await reportedMessageIds(row.source, row.options), ['complexType'], row.name);
        }),
    );
});
