// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Third-party
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { parseJsonc } from '@nexus/source/structured-text/json/Jsonc';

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

describe('parseJsonc', function() {
    it('reads every tracked .jsonc file as the TypeScript compiler does', function() {
        const filePaths = trackedJsoncFiles();
        // An empty listing would make this pass by checking nothing.
        expect(filePaths.length).toBeGreaterThan(0);

        for(const filePath of filePaths) {
            const text = NodeFileSystem.readFileSync(filePath, 'utf8');
            const parseOutcome = parseJsonc(text, filePath);
            expect({ filePath, parseOutcome }).toEqual({
                filePath,
                parseOutcome: { outcome: 'Parsed', value: parseWithCompiler(text) },
            });
        }
    });

    it.each([
        ['a // inside a string', '{ "url": "https://example.com//path" }'],
        ['a /* inside a string', '{ "glob": "src/*/index.ts", "note": "/* not a comment */" }'],
        ['an escaped quote before a comment', '{ "quoted": "say \\"hi\\" // still the string" } // a comment'],
        ['one escaped quote before a // in the same string', '{ "quoted": "one \\" quote // still the string" }'],
        ['an escaped backslash ending a string', '{ "path": "C:\\\\", "next": 1 }'],
        ['a comment after the last element', '{\n    "a": 1, // the last one\n}'],
        // Wrapped in an object: the oracle reads a tsconfig, whose root must be one.
        ['a block comment after the last element', '{ "list": [1, 2 /* two */,\n] }'],
        ['nested trailing commas', '{ "list": [1, [2, 3,], { "x": 4, },], }'],
        ['a trailing comma behind comments', '{ "a": 1, /* one */ // and done\n }'],
        ['an emoji before a block comment', '{ "face": "😀" /* a comment */, "b": 2 }'],
        ['line comments with carriage returns', '{\r\n    // a comment\r\n    "a": 1\r\n}\r\n'],
        ['a comma inside a string beside a bracket', '{ "a": ",]", "b": ",}" }'],
        ['a file of nothing but comments', '// emptied out\n/* nothing left */\n'],
        ['an empty file', ''],
    ])('reads %s as the compiler does', function(_description, text) {
        expect(parseJsonc(text, 'case')).toEqual({ outcome: 'Parsed', value: parseWithCompiler(text) });
    });

    it('names the context when the text is not JSONC', function() {
        const parseOutcome = parseJsonc('{ "a": }', 'ProjectSecrets.jsonc');
        expect(parseOutcome.outcome).toBe('Invalid');
        if(parseOutcome.outcome === 'Invalid') {
            expect(parseOutcome.message).toContain('ProjectSecrets.jsonc: not valid JSONC');
        }
    });

    it('refuses a block comment that never closes', function() {
        const parseOutcome = parseJsonc('{ "a": 1 /* never closed', 'unclosed.jsonc');
        expect(parseOutcome).toEqual({
            outcome: 'Invalid',
            message: 'unclosed.jsonc: not valid JSONC (a block comment never closes)',
        });
    });

    it('does not import the TypeScript compiler, which a container bootstrap cannot load', function() {
        const source = NodeFileSystem.readFileSync(NodePath.join(__dirname, 'Jsonc.ts'), 'utf8');
        expect(source).not.toMatch(/from 'typescript'|require\('typescript'\)/u);
    });
});
