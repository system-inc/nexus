/*
 * This process's own module system, through node:module: the Modules every call in Modules.ts asks outside every run of
 * runWithModules, and the only code that resolves, loads or hooks a module for it.
 */

// Dependencies - Node
import * as NodeModule from 'node:module';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { errorMessage } from '@nexus/source/errors/ThrownValue';
import { Path } from '@nexus/source/file-system/Path';
import type {
    ModulesAdapterInterface,
    ModulesFailureInterface,
    ModulesFailureKindType,
    ModulesLoadDecisionType,
    ModulesLoadHookInterface,
    ModulesLoadingInterface,
    ModulesLoadResultType,
    ModulesResolveResultType,
    ModulesSourceFormatType,
} from '@nexus/source/system/Modules';

// Node's name for each format a replacement may be written in.
const nodeSourceFormats: Readonly<Record<ModulesSourceFormatType, NodeModule.ModuleFormat>> = {
    Module: 'module',
    CommonJs: 'commonjs',
    Json: 'json',
};

function modulesFailure(failure: ModulesFailureKindType, message: string, code?: string): ModulesFailureInterface {
    return { outcome: 'Failure', failure, message, code };
}

// A require reading specifiers from fromFile, which must be absolute, since Node would read a relative one from nowhere.
function requireFrom(fromFile: string, call: string): NodeJS.Require {
    if(!Path.isAbsolute(fromFile)) {
        throw new RangeError(`${call} reads a specifier from an absolute file path, and was given '${fromFile}'`);
    }
    return NodeModule.createRequire(fromFile);
}

// The failure a thrown resolve means: NotFound and NotExported by Node's code, Other for every other.
function resolveFailure(error: unknown, specifier: string, fromFile: string): ModulesFailureInterface {
    const code = isErrorNumberException(error) ? error.code : undefined;
    if(code === 'MODULE_NOT_FOUND') {
        return modulesFailure('NotFound', `cannot find ${specifier} from ${fromFile}`, code);
    }
    if(code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
        return modulesFailure(
            'NotExported',
            `cannot find ${specifier} from ${fromFile}: its package exports no entry for that path`,
            code,
        );
    }
    return modulesFailure('Other', `cannot find ${specifier} from ${fromFile}: ${errorMessage(error)}`, code);
}

// Finds the file, with the require already made, so load resolves and loads through one.
function resolveWith(fileRequire: NodeJS.Require, specifier: string, fromFile: string): ModulesResolveResultType {
    if(NodeModule.isBuiltin(specifier)) {
        return modulesFailure(
            'Builtin',
            `cannot find ${specifier} from ${fromFile}: it is built into Node and has no file`,
        );
    }
    try {
        return { outcome: 'Success', path: fileRequire.resolve(specifier) };
    }
    catch(error) {
        rethrowIfBug(error);
        return resolveFailure(error, specifier, fromFile);
    }
}

export const ModulesNativeAdapter: ModulesAdapterInterface = {
    resolve: function(specifier: string, fromFile: string): ModulesResolveResultType {
        return resolveWith(requireFrom(fromFile, 'Modules.resolve'), specifier, fromFile);
    },
    load: function(specifier: string, fromFile: string): ModulesLoadResultType {
        const fileRequire = requireFrom(fromFile, 'Modules.load');
        const resolved = resolveWith(fileRequire, specifier, fromFile);
        if(resolved.outcome === 'Failure') {
            return resolved;
        }
        // Loading the resolved file is loading the specifier, since Node keeps a loaded module by the file it came from.
        try {
            return { outcome: 'Success', module: fileRequire(resolved.path), path: resolved.path };
        }
        catch(error) {
            rethrowIfBug(error);
            return modulesFailure(
                'LoadFailed',
                `cannot load ${specifier} from ${fromFile}: ${resolved.path} threw as it loaded: ${errorMessage(error)}`,
                isErrorNumberException(error) ? error.code : undefined,
            );
        }
    },
    isBuiltin: function(specifier: string): boolean {
        return NodeModule.isBuiltin(specifier);
    },
    hookLoading: function(
        hook: (module: ModulesLoadingInterface) => ModulesLoadDecisionType,
    ): ModulesLoadHookInterface {
        const registered = NodeModule.registerHooks({
            load: function(url, context, nextLoad) {
                const decided = hook({ url, path: url.startsWith('file:') ? Path.fromFileUrl(url) : undefined });
                if(decided.decision === 'Refuse') {
                    throw new Error(decided.message);
                }
                if(decided.decision === 'Replace') {
                    return { format: nodeSourceFormats[decided.format], source: decided.source, shortCircuit: true };
                }
                return nextLoad(url, context);
            },
        });
        return {
            remove: function(): void {
                registered.deregister();
            },
        };
    },
};
