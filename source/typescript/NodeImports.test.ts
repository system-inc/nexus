/*
 * Holds nexus to reaching the platform only through its adapters and native implementations: a module that loads one
 * built into Node is an adapter (ProgramNativeAdapter.ts), the implementation of a capability that touches the machine,
 * or a Native file or native bindings it builds on (NativeFile.ts, MachineNativeBindings.ts), behind the interface and
 * the capability every caller imports. The test reads every production module in source/ and code-quality/ with the
 * TypeScript compiler and fails when one that is neither loads a built-in module that isn't on tests/NodeImports.json,
 * which names each that still does with why, and when a listed module no longer does, so the list only ever shrinks.
 *
 * What counts is what loads at run time (see ModulesLoadedAtRuntime.ts): an import or export that isn't only types,
 * `import x = require(...)`, import(), require() and process.getBuiltinModule(), the module named in either spelling,
 * 'node:fs' or 'fs'. `import type`, an import whose every name is marked type, `export type` and a `typeof import(...)`
 * vanish when the code runs, so they reach nothing. An import of names used only as types is still counted, since
 * whether the compiler drops it depends on its options, and marking those names type says so plainly. Tests and what
 * their tests/ folders hold are not held to this: they may reach the platform to check nexus against it.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { modulesLoadedAtRuntime, reasonsByPath } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { Modules } from '@nexus/source/system/Modules';
import { Test } from '@nexus/source/testing/Test';

// Nexus's root, the directory above source/, which the list's paths are relative to.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

// The directories under nexus's root that hold production modules.
const productionDirectories = ['source', 'code-quality'];

// The modules built into Node that source loads at run time, as each import names one, without repeats.
function builtinModulesLoaded(fileName: string, source: string): string[] {
    return [
        ...new Set(
            modulesLoadedAtRuntime(fileName, source).filter(function(specifier) {
                return Modules.isBuiltin(specifier);
            }),
        ),
    ];
}

// Whether a path, relative to nexus's root, is a production module: TypeScript, and neither a test nor in a tests/ folder.
function isProductionModule(path: string): boolean {
    const isTypeScript = /\.(?:ts|tsx|mts|cts)$/u.test(path) && !path.endsWith('.d.ts');
    const isTest = /\.test\.(?:ts|tsx|mts|cts)$/u.test(path) || path.split('/').includes('tests');
    return isTypeScript && !isTest;
}

// Whether a module may reach the platform, which its name says: an adapter, as ProgramNativeAdapter.ts, a native
// implementation, as NativeFile.ts, or the native bindings an adapter is built over, as MachineNativeBindings.ts.
function isNativeModule(path: string): boolean {
    const name = Path.name(path);
    return name.startsWith('Native') || /(?:Adapter|NativeBindings)\.(?:ts|tsx|mts|cts)$/u.test(name);
}

// A production module outside the adapters and Native files that loads a module built into Node.
interface NodeBoundModuleInterface {
    // The module, relative to nexus's root, as 'source/file-system/Path.ts'.
    readonly path: string;
    // The built-in modules it loads, as it names them.
    readonly builtins: readonly string[];
}

// Every production module in nexus that loads a module built into Node and is neither an adapter nor a Native file.
function nodeBoundModules(): NodeBoundModuleInterface[] {
    const modules: NodeBoundModuleInterface[] = [];
    for(const directory of productionDirectories) {
        const listing = Directory.list(Path.join(nexusRoot, directory), { recursive: true });
        Assert.succeeded(listing, `nexus's ${directory}/ is beside this test`);
        for(const entry of listing.entries) {
            const path = `${directory}/${entry.name.split(Path.separator).join('/')}`;
            if(entry.type !== 'File' || !isProductionModule(path) || isNativeModule(path)) {
                continue;
            }
            const text = File.readText(Path.join(nexusRoot, path));
            Assert.succeeded(text, 'a file the listing named is there to read');
            const builtins = builtinModulesLoaded(path, text.text);
            if(builtins.length > 0) {
                modules.push({ path, builtins });
            }
        }
    }
    return modules;
}

// The list, each module with the one line saying why it loads a module built into Node outside the adapters and Native
// files.
function allowedModules(text: string): ReadonlyMap<string, string> {
    return reasonsByPath(text, 'tests/NodeImports.json');
}

interface DetectionRowInterface {
    readonly name: string;
    readonly source: string;
    readonly builtins: readonly string[];
}

interface HeldRowInterface {
    readonly name: string;
    readonly path: string;
    readonly held: boolean;
}

Test.group('NodeImports', function() {
    Test.table(
        'finds every way a module loads one built into Node, and nothing that only names its types',
        [
            { name: 'namespace import', source: "import * as NodeNet from 'node:net';", builtins: ['node:net'] },
            { name: 'bare spelling', source: "import { readFileSync } from 'fs';", builtins: ['fs'] },
            { name: 'default import', source: "import zlib from 'node:zlib';", builtins: ['node:zlib'] },
            { name: 'side effect import', source: "import 'node:tty';", builtins: ['node:tty'] },
            {
                name: 'mixed type and value import',
                source: "import { type Socket, connect } from 'node:net';",
                builtins: ['node:net'],
            },
            { name: 'export from', source: "export { isatty } from 'node:tty';", builtins: ['node:tty'] },
            { name: 'import equals require', source: "import os = require('os');", builtins: ['os'] },
            { name: 'dynamic import', source: "const os = await import('node:os');", builtins: ['node:os'] },
            { name: 'require', source: "const net = require('net');", builtins: ['net'] },
            {
                name: 'getBuiltinModule',
                source: "const hooks = process.getBuiltinModule('node:async_hooks');",
                builtins: ['node:async_hooks'],
            },
            {
                name: 'each module once',
                source: "import * as A from 'node:os';\nconst b = await import('node:os');",
                builtins: ['node:os'],
            },
            { name: 'type import', source: "import type { Socket } from 'node:net';", builtins: [] },
            { name: 'every name a type', source: "import { type Socket } from 'node:net';", builtins: [] },
            { name: 'type export', source: "export type { Socket } from 'node:net';", builtins: [] },
            { name: 'type query', source: "type Hooks = typeof import('node:async_hooks');", builtins: [] },
            { name: 'a package', source: "import * as TypeScript from 'typescript';", builtins: [] },
            { name: 'a nexus module', source: "import { Path } from '@nexus/source/file-system/Path';", builtins: [] },
            { name: 'the name in text', source: "const text = 'node:fs';", builtins: [] },
        ] satisfies readonly DetectionRowInterface[],
        function(testContext, row) {
            Assert.equal(builtinModulesLoaded('Sample.ts', row.source), row.builtins);
        },
    );

    Test.table(
        'holds production modules outside the adapters and Native files, and no test, adapter or native implementation',
        [
            { name: 'a module in source', path: 'source/system/Program.ts', held: true },
            { name: 'a module in code-quality', path: 'code-quality/format/FormatSource.ts', held: true },
            { name: 'an adapter', path: 'source/system/program/ProgramNativeAdapter.ts', held: false },
            { name: 'a native implementation', path: 'source/file-system/native/NativeFile.ts', held: false },
            { name: 'native bindings', path: 'source/system/machine/MachineNativeBindings.ts', held: false },
            { name: 'adapter earlier in the name', path: 'source/system/AdapterNames.ts', held: true },
            { name: 'bindings without native', path: 'source/protocols/DnsBindings.ts', held: true },
            { name: 'a test', path: 'source/system/Program.test.ts', held: false },
            { name: 'a fixture', path: 'source/file-system/tests/FileFixtures.ts', held: false },
            { name: 'a declaration file', path: 'source/types/Ambient.d.ts', held: false },
            { name: 'a file of data', path: 'source/file-system/tests/DirectFileSystemUsers.json', held: false },
        ] satisfies readonly HeldRowInterface[],
        function(testContext, row) {
            Assert.equal(isProductionModule(row.path) && !isNativeModule(row.path), row.held);
        },
    );

    Test.case(
        'lists every module outside the adapters and Native files that loads one built into Node',
        function(testContext) {
            const allowed = allowedModules(testContext.readTestFile('NodeImports.json'));
            const unlisted = nodeBoundModules().filter(function(module) {
                return !allowed.has(module.path);
            });

            Assert.empty(
                unlisted.map(function(module) {
                    return `${module.path} loads ${module.builtins.join(', ')}`;
                }),
                'a module reaches the platform through an adapter, the implementation of a capability that may: ' +
                    'the reach moves into one (or the module, when it is an adapter, is named <Capability><Variant>Adapter), ' +
                    'or the module goes on tests/NodeImports.json with the reason',
            );
        },
    );

    Test.case(
        'lists only modules that still load one built into Node outside an adapter or Native file',
        function(testContext) {
            const bound = new Set(
                nodeBoundModules().map(function(module) {
                    return module.path;
                }),
            );
            const stale = [...allowedModules(testContext.readTestFile('NodeImports.json')).keys()].filter(
                function(path) {
                    return !bound.has(path);
                },
            );

            Assert.empty(
                stale,
                'a module that no longer loads one built into Node comes off the list, so it only shrinks',
            );
        },
    );
});
