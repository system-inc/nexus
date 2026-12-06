// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Third-party
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { parseJsonc } from '@nexus/source/structured-text/json/Jsonc';
import { Test } from '@nexus/source/testing/Test';

/*
 * The TypeScript compiler's JSONC reader, which parseJsonc replaced, kept here as the oracle: whatever
 * it reads a text as, parseJsonc must read it as too.
 */
function parseWithCompiler(text: string): unknown {
    const result = TypeScript.parseConfigFileTextToJson('oracle.jsonc', text);
    if(result.error) {
        throw new Error(TypeScript.flattenDiagnosticMessageText(result.error.messageText, '\n'));
    }
    return result.config;
}

function gitOutput(gitArguments: string[], directory: string): string {
    return NodeChildProcess.spawnSync('git', gitArguments, { cwd: directory, encoding: 'utf8' }).stdout.trim();
}

/*
 * The outermost repository the tests run inside. Nexus is checked out as a submodule of the project
 * that consumes it, and tracks no `.jsonc` file of its own, so the listing starts from the top of the
 * consumer however deep in it the run began.
 */
function outermostRepositoryRoot(): string {
    let repositoryRoot = gitOutput(['rev-parse', '--show-toplevel'], process.cwd());
    let superprojectRoot = gitOutput(['rev-parse', '--show-superproject-working-tree'], repositoryRoot);
    while(superprojectRoot !== '') {
        repositoryRoot = superprojectRoot;
        superprojectRoot = gitOutput(['rev-parse', '--show-superproject-working-tree'], repositoryRoot);
    }
    return repositoryRoot;
}

// Every `.jsonc` file the outermost repository tracks, submodules included, as absolute paths.
function trackedJsoncFiles(): string[] {
    const repositoryRoot = outermostRepositoryRoot();
    return gitOutput(['ls-files', '--recurse-submodules', '-z', '*.jsonc'], repositoryRoot)
        .split('\0')
        .filter((filePath) => filePath.length > 0)
        .map((filePath) => NodePath.join(repositoryRoot, filePath));
}

Test.group('parseJsonc', function() {
    Test.case('reads every tracked .jsonc file as the TypeScript compiler does', function() {
        const filePaths = trackedJsoncFiles();
        // An empty listing would make this pass by checking nothing.
        Assert.true(filePaths.length > 0);

        for(const filePath of filePaths) {
            const text = NodeFileSystem.readFileSync(filePath, 'utf8');
            const parseOutcome = parseJsonc(text, filePath);
            Assert.equal(
                { filePath, parseOutcome },
                {
                    filePath,
                    parseOutcome: { outcome: 'Parsed', value: parseWithCompiler(text) },
                },
            );
        }
    });

    Test.table(
        'reads each sample as the compiler does',
        [
            { name: 'a // inside a string', text: '{ "url": "https://example.com//path" }' },
            { name: 'a /* inside a string', text: '{ "glob": "src/*/index.ts", "note": "/* not a comment */" }' },
            {
                name: 'an escaped quote before a comment',
                text: '{ "quoted": "say \\"hi\\" // still the string" } // a comment',
            },
            {
                name: 'one escaped quote before a // in the same string',
                text: '{ "quoted": "one \\" quote // still the string" }',
            },
            { name: 'an escaped backslash ending a string', text: '{ "path": "C:\\\\", "next": 1 }' },
            { name: 'a comment after the last element', text: '{\n    "a": 1, // the last one\n}' },
            // Wrapped in an object: the oracle reads a tsconfig, whose root must be one.
            { name: 'a block comment after the last element', text: '{ "list": [1, 2 /* two */,\n] }' },
            { name: 'nested trailing commas', text: '{ "list": [1, [2, 3,], { "x": 4, },], }' },
            { name: 'a trailing comma behind comments', text: '{ "a": 1, /* one */ // and done\n }' },
            { name: 'an emoji before a block comment', text: '{ "face": "😀" /* a comment */, "b": 2 }' },
            { name: 'line comments with carriage returns', text: '{\r\n    // a comment\r\n    "a": 1\r\n}\r\n' },
            { name: 'a comma inside a string beside a bracket', text: '{ "a": ",]", "b": ",}" }' },
            { name: 'a file of nothing but comments', text: '// emptied out\n/* nothing left */\n' },
            { name: 'an empty file', text: '' },
        ],
        function(testContext, row) {
            Assert.equal(parseJsonc(row.text, 'case'), { outcome: 'Parsed', value: parseWithCompiler(row.text) });
        },
    );

    Test.case('names the context when the text is not JSONC', function() {
        const parseOutcome = parseJsonc('{ "a": }', 'ProjectSecrets.jsonc');
        Assert.equal(parseOutcome.outcome, 'Invalid');
        if(parseOutcome.outcome === 'Invalid') {
            Assert.contains(parseOutcome.message, 'ProjectSecrets.jsonc: not valid JSONC');
        }
    });

    Test.case('refuses a block comment that never closes', function() {
        const parseOutcome = parseJsonc('{ "a": 1 /* never closed', 'unclosed.jsonc');
        Assert.equal(parseOutcome, {
            outcome: 'Invalid',
            message: 'unclosed.jsonc: not valid JSONC (a block comment never closes)',
        });
    });

    Test.case('does not import the TypeScript compiler, which a container bootstrap cannot load', function() {
        const source = NodeFileSystem.readFileSync(NodePath.join(import.meta.dirname, 'Jsonc.ts'), 'utf8');
        Assert.false(/from 'typescript'|require\('typescript'\)/u.test(source));
    });
});
