// Dependencies - Node
import assert from 'node:assert/strict';
import { test } from 'node:test';

// Dependencies - Third-party
import { TSESLint as TypeScriptEsLintUtilities } from '@typescript-eslint/utils';
import TypeScriptEsLint from 'typescript-eslint';

// Dependencies - Nexus
import { NexusJavaScriptAndTypeScriptPlugins } from '@nexus/code-quality/lint/NexusLintConfiguration';

const ruleName = 'nexus/correctness-no-load-time-import-meta-path';

// The source text of each finding, through the plugin consumers load
function reportedTexts(source: string): string[] {
    const linter = new TypeScriptEsLintUtilities.Linter();
    const messages = linter.verify(
        source,
        [
            {
                files: ['**/*.ts'],
                languageOptions: { parser: TypeScriptEsLint.parser },
                plugins: { nexus: NexusJavaScriptAndTypeScriptPlugins.nexus },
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
    const lines = source.split('\n');
    return messages.map(function(message) {
        assert.equal(message.line, message.endLine, 'a finding spans one line in every row here');
        return (lines[message.line - 1] ?? '').slice(message.column - 1, (message.endColumn ?? 0) - 1);
    });
}

/*
 * The rows of cohere's TestCorrectnessNoLoadTimeImportMetaPathFires and StaysSilent, the same sources with
 * the same verdicts and the same reported text, so one ruling is proved in both engines (#ay7a8vx).
 */
const reportingRows: { name: string; source: string; reports: string[] }[] = [
    {
        name: 'a module-scope join',
        source: "import * as NodePath from 'node:path';\nconst directory = NodePath.join(import.meta.dirname, 'manifests');\n",
        reports: ['import.meta.dirname'],
    },
    {
        name: 'an exported constant',
        source: "import * as NodePath from 'node:path';\nexport const Generated = NodePath.join(import.meta.dirname, 'a.ts');\n",
        reports: ['import.meta.dirname'],
    },
    {
        name: 'a bare read into a constant',
        source: 'const directory = import.meta.dirname;\n',
        reports: ['import.meta.dirname'],
    },
    {
        name: 'filename into a constant',
        source: 'export const file = import.meta.filename;\n',
        reports: ['import.meta.filename'],
    },
    {
        name: "a top-level call's argument",
        source: 'console.log(import.meta.dirname);\n',
        reports: ['import.meta.dirname'],
    },
    {
        name: 'a top-level statement',
        source: 'if (import.meta.dirname) { run(); }\n',
        reports: ['import.meta.dirname'],
    },
    {
        name: 'an element access',
        source: "const directory = import.meta['dirname'];\n",
        reports: ["import.meta['dirname']"],
    },
    {
        name: 'parenthesized meta',
        source: 'const directory = (import.meta).dirname;\n',
        reports: ['(import.meta).dirname'],
    },
    {
        name: 'a function invoked on the spot',
        source: 'const directory = (() => import.meta.dirname)();\n',
        reports: ['import.meta.dirname'],
    },
    {
        name: 'a function expression invoked on the spot',
        source: 'const directory = (function() { return import.meta.dirname; })();\n',
        reports: ['import.meta.dirname'],
    },
    {
        name: 'a static field',
        source: 'class Paths { static root = import.meta.dirname; }\n',
        reports: ['import.meta.dirname'],
    },
    {
        name: 'a static block',
        source: 'class Paths { static { register(import.meta.dirname); } }\n',
        reports: ['import.meta.dirname'],
    },
    {
        name: 'a computed method name, evaluated when the class is defined',
        source: 'class Paths { [import.meta.filename]() {} }\n',
        reports: ['import.meta.filename'],
    },
    {
        name: "a decorator on a method's parameter, run when the class is defined",
        source: 'class Paths { method(@inject(import.meta.dirname) value: string) {} }\n',
        reports: ['import.meta.dirname'],
    },
    {
        name: 'a namespace body',
        source: 'namespace Paths { export const root = import.meta.dirname; }\n',
        reports: ['import.meta.dirname'],
    },
    {
        name: 'dirname compared with process.argv',
        source: 'if (process.argv[1] === import.meta.dirname) { main(); }\n',
        reports: ['import.meta.dirname'],
    },
    {
        name: 'filename compared with something else',
        source: 'if (import.meta.filename === entry) { main(); }\n',
        reports: ['import.meta.filename'],
    },
    {
        name: 'two reads in one statement',
        source: 'const both = [import.meta.dirname, import.meta.filename];\n',
        reports: ['import.meta.dirname', 'import.meta.filename'],
    },
];

const quietRows: { name: string; source: string }[] = [
    {
        name: 'a function body',
        source:
            "import * as NodePath from 'node:path';\n" +
            "export function suiteManifestDirectory(): string {\n    return NodePath.join(import.meta.dirname, 'manifests');\n}\n",
    },
    { name: 'an arrow body', source: 'const directory = () => import.meta.dirname;\n' },
    { name: 'a function expression', source: 'const directory = function() { return import.meta.dirname; };\n' },
    { name: 'a method', source: 'class Paths { root() { return import.meta.dirname; } }\n' },
    { name: 'an object method', source: 'const paths = { root() { return import.meta.dirname; } };\n' },
    { name: 'a getter', source: 'class Paths { get root() { return import.meta.dirname; } }\n' },
    {
        name: 'a constructor',
        source: 'class Paths { root: string; constructor() { this.root = import.meta.dirname; } }\n',
    },
    { name: 'an instance field', source: 'class Paths { root = import.meta.dirname; }\n' },
    { name: 'a parameter default', source: 'function root(directory = import.meta.dirname) { return directory; }\n' },
    { name: 'a callback passed along', source: "process.on('exit', () => console.log(import.meta.dirname));\n" },
    {
        name: 'a declared function called at load',
        source: 'function root() { return import.meta.dirname; }\nroot();\n',
    },
    {
        name: 'the main-module guard',
        source:
            "import * as NodePath from 'node:path';\n" +
            'if (process.argv[1] && NodePath.resolve(process.argv[1]) === import.meta.filename) {\n    main();\n}\n',
    },
    { name: 'the guard, plain', source: 'if (process.argv[1] === import.meta.filename) { main(); }\n' },
    { name: 'the guard, reversed', source: 'if (import.meta.filename !== process.argv[1]) { help(); }\n' },
    { name: 'the guard, loose equality', source: 'if (process.argv[1] == import.meta.filename) { main(); }\n' },
    {
        name: 'the guard, through realpath',
        source: 'if (realpathSync(process.argv[1]) === import.meta.filename) { main(); }\n',
    },
    { name: 'url, which a bundle keeps', source: "const here = new URL('.', import.meta.url);\n" },
    { name: 'another meta property', source: 'const environment = import.meta.env;\n' },
    { name: 'new.target is not import', source: 'function Paths() { return new.target; }\n' },
    { name: 'the name on another object', source: 'const directory = paths.dirname;\n' },
    { name: 'the words in a string', source: "const message = 'import.meta.dirname at module scope';\n" },
];

void test('a path read while the module loads is reported, with its exact text', function() {
    for(const row of reportingRows) {
        assert.deepEqual(reportedTexts(row.source), row.reports, row.name);
    }
});

void test('a path read when called, and the main-module guard, are quiet', function() {
    for(const row of quietRows) {
        assert.deepEqual(reportedTexts(row.source), [], row.name);
    }
});
