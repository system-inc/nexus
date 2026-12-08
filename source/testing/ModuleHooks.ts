/*
 * Changing what a module is to the code under test, for the tests that can't hand a stand-in in.
 *
 * stubAssetImports lets code a bundler builds load under Node: an import of an image, a style sheet or a font, which
 * the bundler turns into a URL or a component and Node can't read, loads as a module whose default export is a
 * component that draws nothing. Imports are linked before a module's code runs, so it is called before the code
 * under test is imported, and that code is imported with `await import(...)` after it. Its hook is registered through
 * system/Modules.ts, the one place that registers load hooks.
 *
 * standInBuiltinExport puts a function of the test's in place of one a built-in module exports, as `spawn` or
 * `fsyncSync`, for every module that imports it, until the test ends. A built-in's ESM namespace is sealed, so the
 * stand-in is set on the CommonJS exports behind it and pushed into the namespace's live bindings with
 * syncBuiltinESMExports, which reach every importer. A built-in is one per process, so a case that stands one in runs
 * on its own, never at once with others; standing in an export already stood in is refused, rather than left for the
 * two tests to put back each other's.
 */

// Dependencies - Node
import * as NodeModule from 'node:module';

// Dependencies - Nexus
import { BugError } from '@nexus/source/errors/Bug';
import { Path } from '@nexus/source/file-system/Path';
import { Modules } from '@nexus/source/system/Modules';
import type { TestContext } from '@nexus/source/testing/Test';

// The extensions of the files a bundler builds into a page and Node can't load, compared in lowercase.
const assetExtensions: ReadonlySet<string> = new Set([
    '.svg',
    '.png',
    '.jpg',
    '.jpeg',
    '.gif',
    '.webp',
    '.avif',
    '.ico',
    '.css',
    '.woff',
    '.woff2',
]);

/*
 * What an asset loads as: a component that draws nothing, since a bundler gives an SVG as a component, and a function
 * is also an object whose fields, as a style sheet module's class names or an image's src, read as undefined.
 */
const assetStubSource = 'export default function AssetStub() { return null; }';

// Whether the hook is registered, so a second call, from another test file in the same process, registers none.
let assetImportsStubbed = false;

// Whether a module's file is an asset, by its extension; the path a load hook is shown carries no query or fragment.
function isAssetPath(path: string | undefined): boolean {
    return path !== undefined && assetExtensions.has(Path.extension(path).toLowerCase());
}

/**
 * Loads every import of an image, a style sheet or a font as a module whose default is a component that draws nothing,
 * for the rest of the process. It stays: a module already loaded with a stub keeps it, so taking the hook away would
 * leave one import meaning two things in one process. Calling it again does nothing more.
 *
 * @example
 * stubAssetImports();
 * const { createFormInstance } = await import('./FormInstance');
 */
export function stubAssetImports(): void {
    if(assetImportsStubbed) {
        return;
    }
    Modules.hookLoading(function(module) {
        return isAssetPath(module.path)
            ? { decision: 'Replace', format: 'Module', source: assetStubSource }
            : { decision: 'Load' };
    });
    assetImportsStubbed = true;
}

// The exports stood in now, by the CommonJS exports object they belong to, so a second stand-in of one is refused.
const exportsStoodIn = new WeakMap<object, Set<string>>();

/**
 * Puts standIn in place of the export name of a built-in module, given by its namespace as the test imported it, for
 * every importer, until the test ends, when the real export is put back. Returns the original binding so a stand-in
 * can record a call and pass it through. Standing in an export another test holds is
 * refused with a BugError, and a namespace that is no built-in's, whose importers no stand-in would reach, with a
 * TypeError.
 *
 * @example
 * standInBuiltinExport(testContext, NodeChildProcess, 'spawn', function(): never {
 *     throw new Error('ssh stood in: never reached');
 * });
 */
export function standInBuiltinExport<
    Namespace extends object,
    Name extends Exclude<keyof Namespace, 'default'> & string,
>(testContext: TestContext, builtinModule: Namespace, name: Name, standIn: Namespace[Name]): Namespace[Name] {
    // A built-in's namespace has as its default the CommonJS exports behind it, the object its bindings are synced from.
    const commonJsExports: unknown = Reflect.get(builtinModule, 'default');
    if(typeof commonJsExports !== 'object' || commonJsExports === null || !Object.hasOwn(commonJsExports, name)) {
        throw new TypeError(`standInBuiltinExport: the module given for ${name} is no built-in module's namespace`);
    }
    const stoodIn = exportsStoodIn.get(commonJsExports) ?? new Set<string>();
    if(stoodIn.has(name)) {
        throw new BugError(
            `standInBuiltinExport: ${name} is already stood in by a test still running; a built-in is one per ` +
                'process, so a case that stands one in runs on its own',
        );
    }
    const originalBinding = builtinModule[name];
    const real: unknown = Reflect.get(commonJsExports, name);
    if(!Reflect.set(commonJsExports, name, standIn)) {
        throw new TypeError(`standInBuiltinExport: ${name} can't be set on its module's exports`);
    }
    NodeModule.syncBuiltinESMExports();
    // A module that isn't built in, as a CommonJS package with a default, has bindings no sync reaches.
    if(Reflect.get(builtinModule, name) !== standIn) {
        Reflect.set(commonJsExports, name, real);
        throw new TypeError(`standInBuiltinExport: the module given for ${name} is no built-in module's namespace`);
    }
    stoodIn.add(name);
    exportsStoodIn.set(commonJsExports, stoodIn);
    testContext.afterTest(function() {
        Reflect.set(commonJsExports, name, real);
        NodeModule.syncBuiltinESMExports();
        stoodIn.delete(name);
    });
    return originalBinding;
}
