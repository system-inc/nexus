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
import { esLintCoreRule } from '@nexus/code-quality/lint/utilities/EsLintCoreRuleUtilities';

/*
 * The message ids a rule reports on a source, linted with type information: the twin through the plugin
 * consumers load, or the core rule it runs, registered under a scratch plugin
 */
async function reportedMessageIds(source: string, twin: boolean): Promise<unknown[]> {
    const ruleName = twin ? 'nexus/no-implicit-coercion' : 'core/no-implicit-coercion';
    const directory = NodeFileSystem.mkdtempSync(NodePath.join(NodeOperatingSystem.tmpdir(), 'nexus-coercion-'));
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
                        parserOptions: { projectService: true, tsconfigRootDir: directory },
                    },
                    plugins: {
                        nexus: NexusJavaScriptAndTypeScriptPlugins.nexus,
                        core: {
                            rules: {
                                'no-implicit-coercion': esLintCoreRule(
                                    'no-implicit-coercion',
                                    'core/no-implicit-coercion',
                                ),
                            },
                        },
                    } as Record<string, TypeScriptEsLintUtilities.FlatConfig.Plugin>,
                    rules: { [ruleName]: 'error' },
                },
            ],
        });
        const [result] = await esLint.lintFiles(['Subject.ts']);
        assert.ok(result, 'ESLint returned no result for the subject file');
        assert.deepEqual(
            result.messages.filter(function(message) {
                return message.ruleId !== ruleName;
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

// The declarations cohere's TestNoImplicitCoercionIsSilentWhenNothingIsCoerced prefixes every row with
const declarations = `declare const zoom: number;
declare const context: { lineWidth: number };
declare const level: 1 | 2 | 3;
declare const branded: number & { readonly unit: 'pixels' };
declare const big: bigint;
declare const text: string;
declare const maybe: number | undefined;
declare const loose: any;
declare const opaque: unknown;
declare const flag: boolean;
declare const yes: true | false;
declare const maybeFlag: boolean | null;
declare const maybeText: string | undefined;
declare const label: \`item-\${number}\`;
enum Size { Small = 1, Large = 2 }
declare const size: Size;
`;

/*
 * The rows of cohere's TestNoImplicitCoercionIsSilentWhenNothingIsCoerced, the same sources with the same
 * verdicts, so one ruling is proved in both engines (#p67vev4). Every row is reported by the core rule, so a
 * quiet row is the twin's doing and a reporting row is one the type proof must not reach.
 */
const rows: { name: string; source: string; reports: boolean }[] = [
    {
        name: 'Map.tsx:747, one times a number',
        source: 'context.lineWidth = 1 * zoom;',
        reports: false,
    },
    {
        name: 'MapDrawing.ts:220, one-point-zero times a number',
        source: 'const dotRadius = 1.0 * zoom;',
        reports: false,
    },
    {
        name: 'a number times one',
        source: 'const n = zoom * 1;',
        reports: false,
    },
    {
        name: 'unary plus on a number',
        source: 'const n = +zoom;',
        reports: false,
    },
    {
        name: 'double negation on a number',
        source: 'const n = -(-zoom);',
        reports: false,
    },
    {
        name: 'a number minus zero',
        source: 'const n = zoom - 0;',
        reports: false,
    },
    {
        name: 'a union of number literals',
        source: 'const n = 1 * level;',
        reports: false,
    },
    {
        name: 'a branded number',
        source: 'const n = +branded;',
        reports: false,
    },
    {
        name: 'a numeric enum',
        source: 'const n = 1 * size;',
        reports: false,
    },
    {
        name: 'double negation on a bigint',
        source: 'const n = -(-big);',
        reports: false,
    },
    {
        name: 'a constrained type parameter',
        source: 'function f<T extends number>(value: T) { return 1 * value; }',
        reports: false,
    },
    {
        name: 'one times a non-null-asserted number',
        source: 'const n = 1 * maybe!;',
        reports: false,
    },
    {
        name: 'one times a string',
        source: 'const n = 1 * text;',
        reports: true,
    },
    {
        name: 'unary plus on a string',
        source: 'const n = +text;',
        reports: true,
    },
    {
        name: 'double negation on a string',
        source: 'const n = -(-text);',
        reports: true,
    },
    {
        name: 'a string minus zero',
        source: 'const n = text - 0;',
        reports: true,
    },
    {
        name: 'unary plus on a possibly undefined number',
        source: 'const n = +maybe;',
        reports: true,
    },
    {
        name: 'one times any',
        source: 'const n = 1 * loose;',
        reports: true,
    },
    {
        name: 'unary plus on unknown',
        source: 'const n = +opaque;',
        reports: true,
    },
    {
        name: 'unary plus on a bigint',
        source: 'const n = +big;',
        reports: true,
    },
    {
        name: 'one times a bigint',
        source: 'const n = 1 * big;',
        reports: true,
    },
    {
        name: 'a bigint minus zero',
        source: 'const n = big - 0;',
        reports: true,
    },
    {
        name: 'an empty string plus a string',
        source: "const s = '' + text;",
        reports: false,
    },
    {
        name: 'a string plus an empty string',
        source: "const s = text + '';",
        reports: false,
    },
    {
        name: 'a string plus-equals an empty string',
        source: "let s = text;\ns += '';",
        reports: false,
    },
    {
        name: 'a template literal type plus an empty string',
        source: "const s = '' + label;",
        reports: false,
    },
    {
        name: 'double not on a boolean',
        source: 'const b = !!flag;',
        reports: false,
    },
    {
        name: 'double not on a boolean literal union',
        source: 'const b = !!yes;',
        reports: false,
    },
    {
        name: 'DialogRoot.tsx:175, double not on a boolean expression',
        source: 'const b = loose ?? !!(\n\ttext === undefined &&\n\tflag === undefined &&\n\t!flag\n);',
        reports: false,
    },
    {
        name: 'an empty string plus a possibly undefined string',
        source: "const s = '' + maybeText;",
        reports: true,
    },
    {
        name: 'an empty string plus a number',
        source: "const s = '' + zoom;",
        reports: true,
    },
    {
        name: 'a number plus-equals an empty string',
        source: "let n: number | string = zoom;\nn += '';",
        reports: true,
    },
    {
        name: 'an empty string plus any',
        source: "const s = '' + loose;",
        reports: true,
    },
    {
        name: 'double not on a nullable boolean',
        source: 'const b = !!maybeFlag;',
        reports: true,
    },
    {
        name: 'double not on a string',
        source: 'const b = !!text;',
        reports: true,
    },
    {
        name: 'double not on unknown',
        source: 'const b = !!opaque;',
        reports: true,
    },
];

void test('a value already of the type the shorthand would coerce it to is not reported, as in cohere', async function() {
    await Promise.all(
        rows.map(async function(row) {
            const core = await reportedMessageIds(declarations + row.source, false);
            assert.ok(core.length > 0, `${row.name}: the core rule must report here, or the row proves nothing`);
            assert.deepEqual(
                await reportedMessageIds(declarations + row.source, true),
                row.reports ? core : [],
                row.name,
            );
        }),
    );
});

void test("www's ColorSystem progression row is quiet, and the indexOf arm is never dropped", async function() {
    const progression = 'const stepAmount = 255 / 32;\nexport const value = Math.round(255 - stepAmount * 1);\n';
    assert.deepEqual(await reportedMessageIds(progression, false), ['implicitCoercion']);
    assert.deepEqual(await reportedMessageIds(progression, true), []);
    const membership = "declare const list: string[];\nexport const has = !!~list.indexOf('a');\n";
    const core = await reportedMessageIds(membership, false);
    assert.ok(core.length > 0, 'the core rule must report the tilde arm here');
    assert.deepEqual(await reportedMessageIds(membership, true), core);
});
