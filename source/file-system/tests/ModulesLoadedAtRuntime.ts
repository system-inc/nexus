/*
 * The modules a TypeScript source loads when it runs, read with the TypeScript compiler, for the tests that hold nexus
 * to what its files reach: DirectFileSystemUsers.test.ts, for node:fs, FileSystemMemoryAdapterImports.test.ts, for
 * every module built into Node the memory file system loads, environment/Environment.test.ts, for every one the
 * environment and the WebBrowser and CloudflareWorker environments load, and code-quality/NodeImports.test.ts, for
 * every one loaded outside a Native file. Each keeps a list of the files still allowed to, read here too.
 */

// Dependencies - Third-party
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { decodeJsonOrThrow } from '@nexus/source/serialization/Json';
import { Modules } from '@nexus/source/system/Modules';
import { isObjectRecord, isString } from '@nexus/source/validation/Guard';

// Whether a value is an allowed list's shape: an object from each path to the line of text saying why.
function isReasonsByPath(value: unknown): value is Record<string, string> {
    return (
        isObjectRecord(value) &&
        Object.values(value).every(function(reason) {
            return isString(reason) && reason.trim() !== '';
        })
    );
}

// An allowed list's text, read as each path with the one line saying why it is on the list; name says which list.
export function reasonsByPath(text: string, name: string): ReadonlyMap<string, string> {
    return new Map(Object.entries(decodeJsonOrThrow(text, name, isReasonsByPath)));
}

// Whether an import brings in only types, which reach nothing at run time: `import type`, or every name marked type.
function importsOnlyTypes(declaration: TypeScript.ImportDeclaration): boolean {
    const clause = declaration.importClause;
    if(clause === undefined) {
        return false;
    }
    if(clause.phaseModifier === TypeScript.SyntaxKind.TypeKeyword) {
        return true;
    }
    const bindings = clause.namedBindings;
    return (
        clause.name === undefined &&
        bindings !== undefined &&
        TypeScript.isNamedImports(bindings) &&
        bindings.elements.length > 0 &&
        bindings.elements.every(function(element) {
            return element.isTypeOnly;
        })
    );
}

// The text of a node that names a module as a string literal, or undefined for anything else.
function literalText(node: TypeScript.Node | undefined): string | undefined {
    return node !== undefined && TypeScript.isStringLiteralLike(node) ? node.text : undefined;
}

/*
 * Every module source loads at run time, as its specifier is written, in the order they appear: an import or export
 * from it that isn't only types, `import fs = require('fs')`, a dynamic import(), a require(), or
 * process.getBuiltinModule(), each naming the module as a literal. A module named by a computed value is not seen.
 */
export function modulesLoadedAtRuntime(fileName: string, source: string): string[] {
    const sourceFile = TypeScript.createSourceFile(fileName, source, TypeScript.ScriptTarget.Latest, true);
    const modules: string[] = [];
    const add = function(specifier: string | undefined): void {
        if(specifier !== undefined) {
            modules.push(specifier);
        }
    };
    const visit = function(node: TypeScript.Node): void {
        if(TypeScript.isImportDeclaration(node)) {
            if(!importsOnlyTypes(node)) {
                add(literalText(node.moduleSpecifier));
            }
        }
        else if(TypeScript.isExportDeclaration(node)) {
            if(!node.isTypeOnly) {
                add(literalText(node.moduleSpecifier));
            }
        }
        else if(
            TypeScript.isImportEqualsDeclaration(node) &&
            TypeScript.isExternalModuleReference(node.moduleReference)
        ) {
            if(!node.isTypeOnly) {
                add(literalText(node.moduleReference.expression));
            }
        }
        else if(TypeScript.isCallExpression(node)) {
            const callee = node.expression;
            const loads =
                callee.kind === TypeScript.SyntaxKind.ImportKeyword ||
                (TypeScript.isIdentifier(callee) && callee.text === 'require') ||
                (TypeScript.isPropertyAccessExpression(callee) && callee.name.text === 'getBuiltinModule');
            if(loads) {
                add(literalText(node.arguments[0]));
            }
        }
        TypeScript.forEachChild(node, visit);
    };
    visit(sourceFile);
    return modules;
}

// A module built into Node that a module in a graph loads.
export interface BuiltinImportInterface {
    // The module that loads it, relative to the root the walk was given.
    readonly module: string;
    // The built-in module as the import names it, as 'node:path'.
    readonly builtin: string;
}

/*
 * Each module built into Node that start, or any nexus module it loads at run time, loads in turn, for the tests that
 * hold a module to loading wherever the code runs, a browser included. Each module is read through File, so the walk
 * reads whichever file system the work is in. A package from outside nexus is not followed.
 */
export function builtinImportsReachedFrom(root: string, start: string): BuiltinImportInterface[] {
    const builtinImports: BuiltinImportInterface[] = [];
    const visited = new Set<string>();
    const waiting = [Path.join(root, start)];
    for(let path = waiting.pop(); path !== undefined; path = waiting.pop()) {
        if(visited.has(path)) {
            continue;
        }
        visited.add(path);
        const text = File.readText(path);
        Assert.succeeded(text, `${path}, a module the graph loads, is there to read`);
        for(const specifier of modulesLoadedAtRuntime(path, text.text)) {
            if(specifier.startsWith('@nexus/')) {
                waiting.push(Path.join(root, `${specifier.slice('@nexus/'.length)}.ts`));
            }
            else if(specifier.startsWith('.')) {
                Assert.fail(`${path} loads ${specifier} by a relative path, where nexus names each module by @nexus/`);
            }
            else if(Modules.isBuiltin(specifier)) {
                builtinImports.push({ module: Path.relative(path, root), builtin: specifier });
            }
        }
    }
    return builtinImports;
}

// A built-in import as a line a failure lists.
export function builtinImportText(builtinImport: BuiltinImportInterface): string {
    return `${builtinImport.module} loads ${builtinImport.builtin}`;
}
