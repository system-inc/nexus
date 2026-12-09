/*
 * Holds the memory file system to loading wherever the code runs, a browser included. The test walks every module
 * MemoryFileSystem.ts loads at run time, following each nexus import, and fails when one loads a module built into Node
 * that isn't on tests/MemoryFileSystemNodeImports.json. That list names each module that still does, with why, and the
 * test fails when a listed module no longer does, so the list only ever shrinks. Once it is empty, the test proves the
 * whole graph free of Node.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import { memoryFileSystem } from '@nexus/source/file-system/MemoryFileSystem';
import { Path } from '@nexus/source/file-system/Path';
import { modulesLoadedAtRuntime, reasonsByPath } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { Modules } from '@nexus/source/system/Modules';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

// The module the walk starts from, relative to nexus's root.
const memoryFileSystemModule = 'source/file-system/MemoryFileSystem.ts';

// The modules MemoryFileSystem.ts loads that still load one built into Node, relative to nexus's root, each with why.
function stillNodeBound(text: string): ReadonlyMap<string, string> {
    return reasonsByPath(text, 'tests/MemoryFileSystemNodeImports.json');
}

// A module built into Node that a module in the graph loads.
interface BuiltinImportInterface {
    // The module that loads it, relative to the root the walk was given.
    readonly module: string;
    // The built-in module as the import names it, as 'node:path'.
    readonly builtin: string;
}

/*
 * Each module built into Node that start, or any nexus module it loads at run time, loads in turn. Each module is read
 * through File, so the walk reads whichever file system the work is in. A package from outside nexus is not followed.
 */
function builtinImportsReachedFrom(root: string, start: string): BuiltinImportInterface[] {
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
function builtinImportText(builtinImport: BuiltinImportInterface): string {
    return `${builtinImport.module} loads ${builtinImport.builtin}`;
}

Test.group('MemoryFileSystemImports', function() {
    Test.case('finds a built-in module loaded anywhere down the graph, and none a type import names', function() {
        const seed = {
            '/nexus/source/First.ts':
                "import { second } from '@nexus/source/Second';\n" +
                "import type { Stats } from 'node:fs';\n" +
                'export const first = second;\n',
            '/nexus/source/Second.ts':
                "import * as NodePath from 'node:path';\n" +
                "import { third } from '@nexus/source/Third';\n" +
                'export const second = NodePath.sep + third;\n',
            '/nexus/source/Third.ts':
                "import { first } from '@nexus/source/First';\n" +
                "import * as TypeScript from 'typescript';\n" +
                "const os = await import('os');\n" +
                'export const third = String(first) + String(TypeScript) + String(os);\n',
        };

        const builtinImports = runWithFileSystem(memoryFileSystem(seed), function() {
            return builtinImportsReachedFrom('/nexus', 'source/First.ts');
        });

        Assert.equal(builtinImports.map(builtinImportText).sort(), [
            'source/Second.ts loads node:path',
            'source/Third.ts loads os',
        ]);
    });

    Test.case('reaches no module built into Node from MemoryFileSystem.ts but the listed ones', function(testContext) {
        const allowed = stillNodeBound(testContext.readTestFile('MemoryFileSystemNodeImports.json'));
        const unlisted = builtinImportsReachedFrom(nexusRoot, memoryFileSystemModule).filter(function(builtinImport) {
            return !allowed.has(builtinImport.module);
        });

        Assert.empty(
            unlisted.map(builtinImportText),
            'the memory file system loads in a browser, so nothing it loads may load a module built into Node: the ' +
                'pure part moves to a module free of Node (as PortableFileOperations.ts holds what it shares with ' +
                'the native file system), or the module goes on tests/MemoryFileSystemNodeImports.json with the reason',
        );
    });

    Test.case('lists only modules that still load one built into Node', function(testContext) {
        const allowed = stillNodeBound(testContext.readTestFile('MemoryFileSystemNodeImports.json'));
        const bound = new Set(
            builtinImportsReachedFrom(nexusRoot, memoryFileSystemModule).map(function(builtinImport) {
                return builtinImport.module;
            }),
        );
        const stale = [...allowed.keys()].filter(function(module) {
            return !bound.has(module);
        });

        Assert.empty(stale, 'a module that no longer loads one built into Node comes off the list, so it only shrinks');
    });
});
