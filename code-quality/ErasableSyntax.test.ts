/*
 * Holds nexus to syntax Node runs by stripping its types alone, with no compiler in between. Node loads TypeScript by
 * erasing the types and running what is left, so it refuses a file holding syntax that compiles to code of its own: a
 * parameter property (`constructor(readonly x: number)`), an enum, a namespace that holds values, `import x = require()`
 * or `export =`. Loom runs nexus that way, and the subset is Adamic's too: syntax that compiles to code was never in it.
 * The test reads every TypeScript file in source/ and code-quality/, tests included, with the TypeScript compiler under
 * `erasableSyntaxOnly`, which names each of those, and fails listing every one it finds.
 *
 * The compile loads no library and follows no import, so it checks nothing else and runs in about two seconds. Node's
 * own stripTypeScriptTypes answers the same question faster, but it is experimental in Node 26 and prints a warning
 * into every run that calls it.
 */

// Dependencies - Third-party
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { Path } from '@nexus/source/file-system/Path';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which findings are named relative to.
const nexusRoot = Path.besideModule(import.meta, '..');

// The directories under nexus's root that hold its TypeScript.
const nexusDirectories = ['source', 'code-quality'];

// The compiler's code for "This syntax is not allowed when 'erasableSyntaxOnly' is enabled."
const erasableSyntaxOnlyCode = 1294;

/*
 * `erasableSyntaxOnly`, with no standard library and no import followed, so the compile reads each file alone. Every
 * other error that leaves (a missing global, an unresolved import) is not read; only the erasable syntax finding is.
 */
const compilerOptions: TypeScript.CompilerOptions = {
    allowImportingTsExtensions: true,
    erasableSyntaxOnly: true,
    module: TypeScript.ModuleKind.ESNext,
    moduleDetection: TypeScript.ModuleDetectionKind.Force,
    noEmit: true,
    noLib: true,
    noResolve: true,
    target: TypeScript.ScriptTarget.ES2022,
    types: [],
};

// A finding as a reader fixes it: the file relative to nexus's root, its line and column, and the line itself.
function findingText(diagnostic: TypeScript.Diagnostic): string {
    if(diagnostic.file === undefined || diagnostic.start === undefined) {
        return TypeScript.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    }
    const position = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
    const lineText = diagnostic.file.text.split('\n')[position.line] ?? '';
    const fileName = Path.relative(diagnostic.file.fileName, nexusRoot);
    return `${fileName}(${String(position.line + 1)},${String(position.character + 1)}): ${lineText.trim()}`;
}

// Every place in the files that holds syntax Node's type stripping refuses. Given files are read from memory.
function erasableSyntaxFindings(
    rootNames: readonly string[],
    givenFiles: ReadonlyMap<string, string> = new Map(),
): string[] {
    const host = TypeScript.createCompilerHost(compilerOptions);
    // The host's own readers, kept before the overrides below take their place on the host its getSourceFile reads through.
    const readFile = host.readFile.bind(host);
    const fileExists = host.fileExists.bind(host);
    host.readFile = function(fileName) {
        return givenFiles.get(fileName) ?? readFile(fileName);
    };
    host.fileExists = function(fileName) {
        return givenFiles.has(fileName) || fileExists(fileName);
    };
    const program = TypeScript.createProgram({ rootNames, options: compilerOptions, host });
    return program
        .getSemanticDiagnostics()
        .filter(function(diagnostic) {
            return diagnostic.code === erasableSyntaxOnlyCode;
        })
        .map(findingText);
}

// Every TypeScript file in nexus, tests and their tests/ folders included, since Node loads those the same way.
function nexusTypeScriptFiles(): string[] {
    const files: string[] = [];
    for(const directory of nexusDirectories) {
        const listing = Directory.list(Path.join(nexusRoot, directory), { recursive: true });
        Assert.succeeded(listing, `nexus's ${directory}/ is beside this test`);
        for(const entry of listing.entries) {
            const isTypeScript = /\.(?:ts|tsx|mts|cts)$/u.test(entry.name) && !entry.name.endsWith('.d.ts');
            if(entry.type === 'File' && isTypeScript) {
                files.push(Path.join(nexusRoot, directory, entry.name));
            }
        }
    }
    return files;
}

interface SampleRowInterface {
    readonly name: string;
    readonly source: string;
    readonly findings: number;
}

Test.group('ErasableSyntax', function() {
    Test.table(
        'finds each construct that compiles to code, and nothing that only erases',
        [
            {
                name: 'parameter property',
                source: 'export class Sample { constructor(readonly x: number) {} }',
                findings: 1,
            },
            { name: 'enum', source: 'export enum Sample { First }', findings: 1 },
            { name: 'const enum', source: 'export const enum Sample { First }', findings: 1 },
            {
                name: 'namespace holding a value',
                source: 'export namespace Sample { export const a = 1; }',
                findings: 1,
            },
            { name: 'import equals require', source: "import os = require('os');\nexport const a = os;", findings: 1 },
            { name: 'export equals', source: 'const sample = 1;\nexport = sample;', findings: 1 },
            {
                name: 'field assigned in the constructor',
                source: 'export class Sample { readonly x: number; constructor(x: number) { this.x = x; } }',
                findings: 0,
            },
            { name: 'namespace of types only', source: 'export namespace Sample { export type A = 1; }', findings: 0 },
            { name: 'declared enum', source: 'export declare enum Sample { First }', findings: 0 },
        ] satisfies readonly SampleRowInterface[],
        function(testContext, row) {
            const sample = Path.join(nexusRoot, 'source', 'ErasableSyntaxSample.ts');
            const findings = erasableSyntaxFindings([sample], new Map([[sample, `${row.source}\n`]]));

            Assert.count(findings, row.findings);
        },
    );

    Test.case('holds every nexus TypeScript file to syntax Node strips its types from', function() {
        const files = nexusTypeScriptFiles();
        Assert.notEmpty(files, "nexus's TypeScript files are beside this test");

        Assert.empty(
            erasableSyntaxFindings(files),
            "Node's type stripping refuses syntax that compiles to code: a parameter property becomes a field the " +
                'constructor assigns, an enum a const object of PascalCase strings with a type of its values, a ' +
                'namespace plain exports, and `import x = require()` or `export =` an import or export',
        );
    });
});
