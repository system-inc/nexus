// Dependencies - Node
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Third-party
import { TSESLint as TypeScriptEsLintUtilities } from '@typescript-eslint/utils';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import { NexusJavaScriptAndTypeScriptPlugins } from '@nexus/code-quality/lint/NexusLintConfiguration';

// How many findings a rule reports on a .tsx source, as the house configures it
function reportCount(
    source: string,
    ruleName: string,
    options: unknown[] = ['always', { enforceForIfStatements: true }],
): number {
    const messages = new TypeScriptEsLintUtilities.Linter().verify(
        source,
        [
            {
                files: ['**/*.tsx'],
                languageOptions: {
                    parser: TypeScriptEsLint.parser,
                    parserOptions: { ecmaFeatures: { jsx: true } },
                },
                plugins: { nexus: NexusJavaScriptAndTypeScriptPlugins.nexus },
                rules: { [ruleName]: ['error', ...options] },
            },
        ],
        'Compiled.tsx',
    );
    assert.deepEqual(
        messages.filter(function(message) {
            return message.ruleId !== ruleName;
        }),
        [],
        'the subject did not parse, or another rule spoke, so this row proves nothing',
    );
    return messages.length;
}

/*
 * The rows of cohere's TestLogicalAssignmentOperatorsIsSilentInsideReactCompiledFunctions, the same sources
 * with the same verdicts, so one ruling is proved in both engines (#cn8sthd). Each row is also run through
 * the core rule, which must report it, so a quiet row is the twin's doing; outside a compiled function the
 * twin reports exactly what the core rule does.
 */
const rows: { name: string; source: string; compiled: boolean }[] = [
    {
        name: 'a callback inside a component, as UsersRolesPage',
        source: '\nexport function UsersRolesPage(properties: { assignments: { type?: string }[] }) {\n    const grouped = properties.assignments.reduce(function (groups: Record<string, unknown[]>, assignment) {\n        const type = assignment.type;\n        if(type) {\n            if(!groups[type]) groups[type] = [];\n            groups[type].push(assignment);\n        }\n        return groups;\n    }, {});\n    return <div>{Object.keys(grouped).length}</div>;\n}',
        compiled: true,
    },
    {
        name: 'a component body, as RestEndpointNodeContent',
        source: "\nexport function RestEndpointNodeContent(properties: { stored: unknown }) {\n    let apiKey = typeof properties.stored === 'string' ? properties.stored : null;\n    if(apiKey) apiKey = apiKey.trim();\n    return <div>{apiKey}</div>;\n}",
        compiled: true,
    },
    {
        name: 'an effect callback inside a provider, as WebSocketViaSharedWorkerProviderInternal',
        source: "\nimport React from 'react';\ndeclare function createMonitor(): object;\nexport function WebSocketProviderInternal(properties: { children: React.ReactNode }) {\n    const monitorReference = React.useRef<object | null>(null);\n    React.useEffect(function () {\n        if(!monitorReference.current) monitorReference.current = createMonitor();\n    }, []);\n    return <>{properties.children}</>;\n}",
        compiled: true,
    },
    {
        name: 'a hook body',
        source: "\nimport React from 'react';\nexport function useCount(initial: number | null) {\n    const [count] = React.useState(0);\n    let start = initial;\n    start = start ?? count;\n    return start;\n}",
        compiled: true,
    },
    {
        name: 'the assignment shape in a component',
        source: "\nexport function Badge(properties: { label?: string }) {\n    let label = properties.label;\n    label = label || 'none';\n    return <span>{label}</span>;\n}",
        compiled: true,
    },
    {
        name: 'a helper outside any component',
        source: "\nexport function normalizeKey(stored: unknown) {\n    let apiKey = typeof stored === 'string' ? stored : null;\n    if(apiKey) apiKey = apiKey.trim();\n    return apiKey;\n}",
        compiled: false,
    },
    {
        name: 'a component-named function with no JSX and no hooks',
        source: "\nexport function Defaults(properties: { label?: string }) {\n    let label = properties.label;\n    label = label || 'none';\n    return label;\n}",
        compiled: false,
    },
];

void test('a shorthand asked for inside a compiled function is dropped, as in cohere', function() {
    for(const row of rows) {
        const core = reportCount(row.source, 'logical-assignment-operators');
        assert.ok(core > 0, `${row.name}: the core rule must report here, or the row proves nothing`);
        assert.equal(reportCount(row.source, 'nexus/logical-assignment-operators'), row.compiled ? 0 : core, row.name);
    }
});

void test('never is not dropped: expanding a shorthand inside a component is what the compiler wants', function() {
    assert.equal(
        reportCount(
            "export function Badge(properties: { label?: string }) {\n    let label = properties.label;\n    label ||= 'none';\n    return <span>{label}</span>;\n}",
            'nexus/logical-assignment-operators',
            ['never'],
        ),
        1,
    );
});
