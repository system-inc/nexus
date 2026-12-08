/*
 * Holds nexus to compiling without the DOM library, as a runtime with no browser around it compiles it: Loom builds
 * nexus with the language's own library and @types/node alone. A name only the DOM library declares (RequestInfo,
 * BufferSource, AesGcmParams) compiles where Structure's web code and ahra include that library and fails in such a
 * consumer, far from the line that wrote it. The test builds every nexus source file with the TypeScript compiler, in
 * memory and emitting nothing, under the options ahra compiles nexus with but that library, and fails listing each
 * error, so the next such name is caught here.
 */

// Dependencies - Third-party
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { Path } from '@nexus/source/file-system/Path';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

/*
 * The options ahra compiles nexus with (libraries/structure/TypeScriptConfiguration.jsonc), less what only a web
 * build wants (the DOM library, JSX's plugins, the Workers types), with the language's own library and Node's types
 * in their place, and strict, as Loom compiles it.
 */
const compilerOptionsJson = {
    allowImportingTsExtensions: true,
    allowUnreachableCode: false,
    isolatedModules: true,
    lib: ['es2024', 'esnext.error'],
    module: 'esnext',
    moduleDetection: 'force',
    moduleResolution: 'bundler',
    noEmit: true,
    noImplicitOverride: true,
    noImplicitReturns: true,
    noUncheckedIndexedAccess: true,
    paths: { '@nexus/*': [`${nexusRoot}/*`] },
    resolveJsonModule: true,
    skipLibCheck: true,
    strict: true,
    target: 'es2022',
    types: ['node'],
};

// A diagnostic as the compiler prints one: the file relative to nexus's root, its line and column, and the message.
function diagnosticText(diagnostic: TypeScript.Diagnostic): string {
    const message = TypeScript.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    if(diagnostic.file === undefined || diagnostic.start === undefined) {
        return message;
    }
    const position = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
    const fileName = Path.relative(diagnostic.file.fileName, nexusRoot);
    return `${fileName}(${String(position.line + 1)},${String(position.character + 1)}): ${message}`;
}

// The options in the compiler's own form, read from the JSON spelling a tsconfig uses.
function compilerOptions(): TypeScript.CompilerOptions {
    const converted = TypeScript.convertCompilerOptionsFromJson(compilerOptionsJson, nexusRoot);
    Assert.empty(converted.errors.map(diagnosticText), 'the options are ones the compiler knows');
    return converted.options;
}

/*
 * A compiler host that resolves from nexus's root, so `types: ['node']` finds @types/node in the node_modules above
 * nexus wherever it is vendored, as a consumer's own compile does. Given files are read from memory, and the host
 * writes nothing, since the options emit nothing.
 */
function compilerHost(
    options: TypeScript.CompilerOptions,
    givenFiles: ReadonlyMap<string, string>,
): TypeScript.CompilerHost {
    const host = TypeScript.createCompilerHost(options);
    // The host's own readers, kept before the overrides below take their place on the host its getSourceFile reads through.
    const readFile = host.readFile.bind(host);
    const fileExists = host.fileExists.bind(host);
    host.getCurrentDirectory = function() {
        return nexusRoot;
    };
    host.readFile = function(fileName) {
        return givenFiles.get(fileName) ?? readFile(fileName);
    };
    host.fileExists = function(fileName) {
        return givenFiles.has(fileName) || fileExists(fileName);
    };
    host.writeFile = function(fileName) {
        throw new Error(`the compile wrote ${fileName}, which a compile that emits nothing never does`);
    };
    return host;
}

// Every error compiling the files without the DOM library, each as the compiler prints it.
function compileErrors(rootNames: readonly string[], givenFiles: ReadonlyMap<string, string> = new Map()): string[] {
    const options = compilerOptions();
    const program = TypeScript.createProgram({ rootNames, options, host: compilerHost(options, givenFiles) });
    return TypeScript.getPreEmitDiagnostics(program).map(diagnosticText);
}

// Every nexus source file a consumer compiles: each TypeScript file under source/ but tests and their tests/ folders.
function nexusSourceFiles(): string[] {
    const source = Path.join(nexusRoot, 'source');
    const listing = Directory.list(source, { recursive: true });
    Assert.succeeded(listing, "nexus's source is beside this test");
    const files: string[] = [];
    for(const entry of listing.entries) {
        const isTypeScript = /\.(?:ts|tsx|mts|cts)$/u.test(entry.name) && !entry.name.endsWith('.d.ts');
        const isTest = /\.test\.tsx?$/u.test(entry.name) || entry.name.split(Path.separator).includes('tests');
        if(entry.type === 'File' && isTypeScript && !isTest) {
            files.push(Path.join(source, entry.name));
        }
    }
    return files;
}

Test.group('RuntimeNeutralTypes', function() {
    Test.case('refuses a name only the DOM library declares', function() {
        const sample = Path.join(nexusRoot, 'source', 'RuntimeNeutralTypesSample.ts');
        const errors = compileErrors(
            [sample],
            new Map([[sample, "export const input: RequestInfo = 'https://example.com';\n"]]),
        );

        Assert.count(errors, 1, 'the sample names one type the DOM library alone declares');
        Assert.contains(errors.join('\n'), "Cannot find name 'RequestInfo'");
    });

    Test.case('compiles every nexus source file without the DOM library', function() {
        const files = nexusSourceFiles();
        Assert.notEmpty(files, "nexus's source files are beside this test");

        Assert.empty(
            compileErrors(files),
            'nexus compiles without the DOM library, as Loom builds it: a type the DOM library alone declares is ' +
                "spelled in the language's own types instead, or taken from what the platform call itself accepts",
        );
    });
});
