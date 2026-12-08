/*
 * Holds nexus to its list of files that reach node:fs directly (tests/DirectFileSystemUsers.json), the honest record
 * of what the test's seal can't see: it sees only calls through this module. The test reads nexus's own source with the
 * TypeScript compiler and fails when a file not on the list imports node:fs or node:fs/promises, and when a listed
 * file no longer does, so the list only ever shrinks and never goes stale. It covers nexus only; Structure and ahra
 * come later, with a cohere rule.
 */

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Third-party
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { decodeJsonOrThrow } from '@nexus/source/structured-text/json/Json';
import { Test } from '@nexus/source/testing/Test';
import { isObjectRecord, isString } from '@nexus/source/validation/Guard';

// The names a module can import Node's file system by.
const fileSystemModules = new Set(['fs', 'node:fs', 'fs/promises', 'node:fs/promises']);

// Nexus's root, which the list's paths are relative to: the directory above source/.
const nexusRoot = NodePath.resolve(import.meta.dirname, '..', '..');

// Whether a node names one of the file system's modules as a string literal.
function namesFileSystem(node: TypeScript.Node | undefined): boolean {
    return node !== undefined && TypeScript.isStringLiteralLike(node) && fileSystemModules.has(node.text);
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

/*
 * Whether source reaches node:fs or node:fs/promises at run time: an import or export from it that isn't only types,
 * `import fs = require('fs')`, a dynamic import(), a require(), or process.getBuiltinModule(), each naming the module
 * as a literal. A module named by a computed value is not seen.
 */
function reachesFileSystem(fileName: string, source: string): boolean {
    const sourceFile = TypeScript.createSourceFile(fileName, source, TypeScript.ScriptTarget.Latest, true);
    let found = false;
    const visit = function(node: TypeScript.Node): void {
        if(found) {
            return;
        }
        if(TypeScript.isImportDeclaration(node)) {
            found = namesFileSystem(node.moduleSpecifier) && !importsOnlyTypes(node);
        }
        else if(TypeScript.isExportDeclaration(node)) {
            found = namesFileSystem(node.moduleSpecifier) && !node.isTypeOnly;
        }
        else if(
            TypeScript.isImportEqualsDeclaration(node) &&
            TypeScript.isExternalModuleReference(node.moduleReference)
        ) {
            found = namesFileSystem(node.moduleReference.expression) && !node.isTypeOnly;
        }
        else if(TypeScript.isCallExpression(node)) {
            const callee = node.expression;
            const loads =
                callee.kind === TypeScript.SyntaxKind.ImportKeyword ||
                (TypeScript.isIdentifier(callee) && callee.text === 'require') ||
                (TypeScript.isPropertyAccessExpression(callee) && callee.name.text === 'getBuiltinModule');
            found = loads && namesFileSystem(node.arguments[0]);
        }
        if(!found) {
            TypeScript.forEachChild(node, visit);
        }
    };
    visit(sourceFile);
    return found;
}

// Every TypeScript file under nexus's source/ that reaches node:fs, relative to nexus's root.
function directFileSystemUsers(): string[] {
    const source = NodePath.join(nexusRoot, 'source');
    const listing = Directory.list(source, { recursive: true });
    Assert.succeeded(listing, "nexus's source is beside this test");
    const users: string[] = [];
    for(const entry of listing.entries) {
        if(entry.type !== 'File' || !/\.(?:ts|tsx|mts|cts)$/u.test(entry.name)) {
            continue;
        }
        const path = NodePath.join(source, entry.name);
        const text = File.readText(path);
        Assert.succeeded(text, 'a file the listing named is there to read');
        if(reachesFileSystem(path, text.text)) {
            users.push(NodePath.join('source', entry.name));
        }
    }
    return users;
}

// Whether a value is the list's shape: an object from each path to the line of text saying why.
function isReasonsByPath(value: unknown): value is Record<string, string> {
    return (
        isObjectRecord(value) &&
        Object.values(value).every(function(reason) {
            return isString(reason) && reason.trim() !== '';
        })
    );
}

// The list, each file with the one line saying why it reaches node:fs directly.
function allowedUsers(text: string): ReadonlyMap<string, string> {
    return new Map(Object.entries(decodeJsonOrThrow(text, 'tests/DirectFileSystemUsers.json', isReasonsByPath)));
}

interface DetectionRowInterface {
    readonly name: string;
    readonly source: string;
    readonly reaches: boolean;
}

Test.group('DirectFileSystemUsers', function() {
    Test.table(
        'finds every way a file reaches node:fs, and nothing else',
        [
            { name: 'namespace import', source: "import * as NodeFileSystem from 'node:fs';", reaches: true },
            { name: 'named import', source: "import { readFileSync } from 'fs';", reaches: true },
            { name: 'default import', source: "import fs from 'node:fs';", reaches: true },
            { name: 'promises import', source: "import * as F from 'node:fs/promises';", reaches: true },
            { name: 'side effect import', source: "import 'node:fs';", reaches: true },
            {
                name: 'mixed type and value import',
                source: "import { type Stats, statSync } from 'node:fs';",
                reaches: true,
            },
            { name: 'export from', source: "export { readFileSync } from 'node:fs';", reaches: true },
            { name: 'import equals require', source: "import fs = require('fs');", reaches: true },
            { name: 'dynamic import', source: "const fs = await import('node:fs');", reaches: true },
            { name: 'require', source: "const fs = require('fs/promises');", reaches: true },
            { name: 'getBuiltinModule', source: "const fs = process.getBuiltinModule('node:fs');", reaches: true },
            { name: 'type import', source: "import type { Stats } from 'node:fs';", reaches: false },
            { name: 'every name a type', source: "import { type Stats } from 'node:fs';", reaches: false },
            { name: 'type export', source: "export type { Stats } from 'node:fs';", reaches: false },
            { name: 'another module', source: "import * as NodePath from 'node:path';", reaches: false },
            { name: 'the name in text', source: "const text = 'node:fs';", reaches: false },
        ] satisfies readonly DetectionRowInterface[],
        function(testContext, row) {
            Assert.equal(reachesFileSystem('Sample.ts', row.source), row.reaches);
        },
    );

    Test.case('lists every nexus file that reaches node:fs directly', function(testContext) {
        const allowed = allowedUsers(testContext.readTestFile('DirectFileSystemUsers.json'));
        const unlisted = directFileSystemUsers().filter(function(path) {
            return !allowed.has(path);
        });

        Assert.empty(
            unlisted,
            'a file reaches the file system through nexus/source/file-system, which the seal sees; one that must use ' +
                'node:fs directly is added to tests/DirectFileSystemUsers.json with the reason',
        );
    });

    Test.case('lists only files that still reach node:fs directly', function(testContext) {
        const users = new Set(directFileSystemUsers());
        const stale = [...allowedUsers(testContext.readTestFile('DirectFileSystemUsers.json')).keys()].filter(
            function(path) {
                return !users.has(path);
            },
        );

        Assert.empty(stale, 'a file that no longer reaches node:fs directly comes off the list, so it only shrinks');
    });
});
