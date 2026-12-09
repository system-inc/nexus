/*
 * The process's module system, as code that must reach past its own static imports needs it: `Modules`, which finds
 * and loads a package or file as an import from a given file would, says whether a specifier names a module built
 * into Node, and puts a hook in front of every module this process loads from here on. It is the proving ground for
 * Adamic's `adamic:system/Modules`, a const value typed by an interface, as Machine and Program are.
 *
 * The module system is a capability. `Modules` is a door: each call asks currentModules(), the module system
 * runWithModules handed the work, or the entered environment's (see environment/Environment.ts), NativeModules
 * (NativeModules.ts) in Node's, this process's own, outside every run, so code
 * that finds or loads a package runs against a module system of a test's making without one call site changing.
 *
 * Where Node's own calls answer badly, this answers better:
 * - createRequire hands out a whole require, which throws for a package that isn't there and throws the same
 *   `MODULE_NOT_FOUND` when the package is there and a file it imports is not. Here resolve and load are the two
 *   operations a caller has, a missing package is a failure as a value, and a package that fails as it loads is told
 *   apart from one that was never found.
 * - builtinModules is a list a caller turns into a set and then has to remember that `node:test` is in it only with its
 *   prefix and `node:fs` only without. isBuiltin answers either spelling, as Node itself reads it.
 * - registerHooks gives a load hook the module's URL, a context and the next hook to call, and a hook answers by
 *   calling that next hook or building Node's load result by hand. Here a hook is shown the module's URL and the file
 *   it names, and answers with a decision: load it as it is, load this source in its place, or refuse it.
 *
 * The hooks the test runner itself needs, standing in a built-in's export and loading an asset import as a stub, are
 * in testing/ModuleHooks.ts; this is the hook every other caller registers.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
// The native default, which stays until every entry enters an environment (#4pqzaac).
import { NativeModules } from '@nexus/source/system/NativeModules';

/*
 * Why a module couldn't be found or loaded, as a closed set:
 * - NotFound: nothing the specifier names is reachable from the file it was read from (`MODULE_NOT_FOUND`).
 * - NotExported: the package is there, and its exports field offers no entry for the path the specifier asks for
 *   (`ERR_PACKAGE_PATH_NOT_EXPORTED`).
 * - Builtin: the specifier names a module built into Node, which has no file to resolve; nexus wraps each one a caller
 *   needs.
 * - LoadFailed: the module was found and threw as it loaded, a file it imports missing among the reasons.
 * - Other: every other reason, as a package whose package.json can't be read, named in the message and in code.
 */
export type ModulesFailureKindType = 'NotFound' | 'NotExported' | 'Builtin' | 'LoadFailed' | 'Other';

export interface ModulesFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: ModulesFailureKindType;
    // Names the specifier and the file it was read from: "cannot find sqlite-vec from /project/modules/data/Data.ts".
    readonly message: string;
    // Node's name for the error (`MODULE_NOT_FOUND`), byte for byte as it gave it; undefined when none was given.
    readonly code: string | undefined;
}

// Where a specifier leads: the file a load would run.
export type ModulesResolveResultType = { readonly outcome: 'Success'; readonly path: string } | ModulesFailureInterface;

// What a loaded module exports, as its own code made them, unchecked, and the file it was loaded from.
export type ModulesLoadResultType =
    { readonly outcome: 'Success'; readonly module: unknown; readonly path: string } | ModulesFailureInterface;

// A module about to load, as a load hook is shown it.
export interface ModulesLoadingInterface {
    // The module's URL as Node names it: 'file:///project/source/Page.ts?query', 'node:fs', 'data:text/javascript,...'.
    readonly url: string;
    // The file a file URL names, its escapes decoded and any query or fragment left off; undefined for a module that
    // isn't a file, as a built-in or a data: URL.
    readonly path: string | undefined;
}

// The language a replacement's source is written in: an ES module, a CommonJS module or JSON.
export type ModulesSourceFormatType = 'Module' | 'CommonJs' | 'Json';

/*
 * What a load hook decides for a module:
 * - Load: load it as it is, through every hook registered before this one.
 * - Replace: load source in its place, so whoever imports it gets what source exports.
 * - Refuse: fail the import with an Error whose message is message, so the importer's own import throws it.
 */
export type ModulesLoadDecisionType =
    | { readonly decision: 'Load' }
    | { readonly decision: 'Replace'; readonly format: ModulesSourceFormatType; readonly source: string }
    | { readonly decision: 'Refuse'; readonly message: string };

// A registered load hook, to take away when the work that needed it is done.
export interface ModulesLoadHookInterface {
    // Takes the hook away, so a module loaded from here on is never shown to it. One already loaded keeps what it got.
    readonly remove: () => void;
}

export interface ModulesInterface {
    /**
     * Finds the file the specifier names as an import in the file at fromFile would, an absolute path, whether or not
     * that file exists: a package's entry by its name, a file by a path relative to fromFile's directory.
     *
     * @example
     * const entry = Modules.resolve('sqlite-vec', Path.moduleFile(import.meta));
     * if(entry.outcome === 'Failure') return entry;
     */
    readonly resolve: (specifier: string, fromFile: string) => ModulesResolveResultType;
    /**
     * Loads the module the specifier names, as resolve finds it, synchronously, as a require in fromFile would: a
     * module already loaded answers with the exports it made then. The exports are the module's own, unchecked, so the
     * caller narrows them to what it calls.
     *
     * @example
     * const loaded = Modules.load('sqlite-vec', Path.moduleFile(import.meta));
     * if(loaded.outcome === 'Failure') throw new OutcomeFailureError(loaded);
     */
    readonly load: (specifier: string, fromFile: string) => ModulesLoadResultType;
    // Whether the specifier names a module built into Node, in the spelling Node reads it: 'fs', 'node:fs' and
    // 'node:test' are, 'test' and 'node:nothing' are not.
    readonly isBuiltin: (specifier: string) => boolean;
    /**
     * Shows hook every module this process loads from here on, in this thread, before it loads, and loads it as hook
     * decides. A hook registered later is asked first. Imports are linked before a module's code runs, so a module
     * whose loads should be hooked is imported with `await import(...)` after the hook is registered.
     *
     * @example
     * const hooked = Modules.hookLoading(function(module) {
     *     return module.path?.endsWith('Handler.ts')
     *         ? { decision: 'Refuse', message: `a handler was loaded: ${module.path}` }
     *         : { decision: 'Load' };
     * });
     */
    readonly hookLoading: (
        hook: (module: ModulesLoadingInterface) => ModulesLoadDecisionType,
    ) => ModulesLoadHookInterface;
}

const modules = defineCapability<ModulesInterface>(
    'Modules',
    function(environment) {
        return environment.modules;
    },
    // The native default stays until every entry enters an environment (#4pqzaac).
    function() {
        return NativeModules;
    },
);

// The module system this work was handed, the innermost when runs are nested, or the entered environment's outside every
// run.
export function currentModules(): ModulesInterface {
    return modules.current();
}

// Runs work, and everything it awaits or schedules, against standIn, answering what work answers.
export function runWithModules<Result>(standIn: ModulesInterface, work: () => Result): Result {
    return runWithEnvironment({ modules: standIn }, work);
}

// The door: each call goes to the module system in effect.
export const Modules: ModulesInterface = {
    resolve: function(specifier, fromFile) {
        return currentModules().resolve(specifier, fromFile);
    },
    load: function(specifier, fromFile) {
        return currentModules().load(specifier, fromFile);
    },
    isBuiltin: function(specifier) {
        return currentModules().isBuiltin(specifier);
    },
    hookLoading: function(hook) {
        return currentModules().hookLoading(hook);
    },
};
