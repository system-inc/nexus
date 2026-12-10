/*
 * Holds the memory file system to loading wherever the code runs, a browser included. The test walks every module
 * FileSystemMemoryAdapter.ts loads at run time, following each nexus import, and fails when one loads a module built into Node
 * that isn't on tests/FileSystemMemoryAdapterNodeImports.json. That list names each module that still does, with why, and the
 * test fails when a listed module no longer does, so the list only ever shrinks. Once it is empty, the test proves the
 * whole graph free of Node.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import { fileSystemMemoryAdapter } from '@nexus/source/file-system/FileSystemMemoryAdapter';
import { Path } from '@nexus/source/file-system/Path';
import {
    builtinImportsReachedFrom,
    builtinImportText,
    reasonsByPath,
} from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

// The module the walk starts from, relative to nexus's root.
const fileSystemMemoryAdapterModule = 'source/file-system/FileSystemMemoryAdapter.ts';

// The modules FileSystemMemoryAdapter.ts loads that still load one built into Node, relative to nexus's root, each with why.
function stillNodeBound(text: string): ReadonlyMap<string, string> {
    return reasonsByPath(text, 'tests/FileSystemMemoryAdapterNodeImports.json');
}

Test.group('FileSystemMemoryAdapterImports', function() {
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

        const builtinImports = runWithFileSystem(fileSystemMemoryAdapter(seed), function() {
            return builtinImportsReachedFrom('/nexus', 'source/First.ts');
        });

        Assert.equal(builtinImports.map(builtinImportText).sort(), [
            'source/Second.ts loads node:path',
            'source/Third.ts loads os',
        ]);
    });

    Test.case(
        'reaches no module built into Node from FileSystemMemoryAdapter.ts but the listed ones',
        function(testContext) {
            const allowed = stillNodeBound(testContext.readTestFile('FileSystemMemoryAdapterNodeImports.json'));
            const unlisted = builtinImportsReachedFrom(nexusRoot, fileSystemMemoryAdapterModule).filter(
                function(builtinImport) {
                    return !allowed.has(builtinImport.module);
                },
            );

            Assert.empty(
                unlisted.map(builtinImportText),
                'the memory file system loads in a browser, so nothing it loads may load a module built into Node: the ' +
                    'pure part moves to a module free of Node (as PortableFileOperations.ts holds what it shares with ' +
                    'the native file system), or the module goes on tests/FileSystemMemoryAdapterNodeImports.json with the reason',
            );
        },
    );

    Test.case('lists only modules that still load one built into Node', function(testContext) {
        const allowed = stillNodeBound(testContext.readTestFile('FileSystemMemoryAdapterNodeImports.json'));
        const bound = new Set(
            builtinImportsReachedFrom(nexusRoot, fileSystemMemoryAdapterModule).map(function(builtinImport) {
                return builtinImport.module;
            }),
        );
        const stale = [...allowed.keys()].filter(function(module) {
            return !bound.has(module);
        });

        Assert.empty(stale, 'a module that no longer loads one built into Node comes off the list, so it only shrinks');
    });
});
