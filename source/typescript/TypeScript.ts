// Dependencies - Nexus
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { decodeJsonc } from '@nexus/source/serialization/Jsonc';
import { Process } from '@nexus/source/system/Process';

/**
 * Resolves the project's `tsconfig.json` for an esbuild invocation, or
 * `undefined` if the project doesn't have one yet (e.g. a freshly
 * scaffolded workspace).
 *
 * esbuild — used directly by the worker/container bundle paths and
 * indirectly by wrangler — only applies `experimentalDecorators` to source
 * inside `node_modules` when handed an explicit tsconfig; its auto-discovery
 * skips `node_modules`. The framework and its modules ship decorator-based
 * `.ts` source into `node_modules`, so every esbuild invocation must point
 * at the project tsconfig or the build fails with "Parameter decorators only
 * work when experimental decorators are enabled".
 *
 * Returns the absolute path so callers can format it for their own arg style
 * (`--tsconfig=<path>` for esbuild, `--tsconfig <path>` for wrangler).
 */
export function resolveProjectTypeScriptConfiguration(): string | undefined {
    const projectTypeScriptConfiguration = Path.absolute('tsconfig.json', Process.workingDirectory());
    return File.exists(projectTypeScriptConfiguration) ? projectTypeScriptConfiguration : undefined;
}

/**
 * The nearest `tsconfig.json` at or above `startDirectory`, or null if the walk reaches the
 * filesystem root without finding one.
 *
 * Distinct from `resolveProjectTypeScriptConfiguration` above, which looks only in the current
 * directory. This one is for callers running somewhere below the project root, where the
 * configuration that governs them is several levels up: a lint rule invoked on a file deep in the
 * tree, or a tool started from a package inside a monorepo.
 *
 * @example
 * findNearestTypeScriptConfiguration(process.cwd()) // '/Users/me/project/tsconfig.json'
 */
export function findNearestTypeScriptConfiguration(startDirectory: string): string | null {
    return Directory.findNearestAncestorFile(startDirectory, 'tsconfig.json') ?? null;
}

/**
 * The path alias prefixes a `tsconfig.json` declares for locations inside the project.
 *
 * Returns prefixes rather than whole patterns, so `"@project/*": ["./*"]` comes back as
 * `'@project/'`, which is the form a caller checking `source.startsWith(...)` wants.
 *
 * Only local targets are reported. An alias pointing outside the project (at a package, or at a
 * sibling repository through `../`) is a redirect rather than a name for the project's own code, and
 * the callers asking this question are asking about the project's own code.
 *
 * Returns an empty array when the file is missing or unparseable, so a caller can fall back rather
 * than branch on an error. Parsing goes through `decodeJsonc`, which reads the file the way the
 * TypeScript compiler does: a `tsconfig.json` is JSON with Comments (JSONC) in practice, and a hand-rolled comment
 * stripper gets `//` inside a string literal subtly wrong.
 *
 * @example
 * readTypeScriptConfigurationPathAliases('/project/tsconfig.json') // ['@base/', '@project/']
 */
export function readTypeScriptConfigurationPathAliases(typeScriptConfigurationFile: string): string[] {
    const fileText = File.readText(typeScriptConfigurationFile);
    if(fileText.outcome === 'Failure') {
        return [];
    }

    const parseOutcome = decodeJsonc<{ compilerOptions?: { paths?: Record<string, string[]> } }>(
        fileText.text,
        typeScriptConfigurationFile,
    );
    if(parseOutcome.outcome === 'Invalid') return [];

    const paths = parseOutcome.value.compilerOptions?.paths ?? {};
    const aliasPrefixes: string[] = [];
    for(const [alias, targets] of Object.entries(paths)) {
        // A prefix alias ends in `/*`; an exact-match alias names one module and has no prefix.
        if(!alias.endsWith('/*')) continue;
        const firstTarget = Array.isArray(targets) ? targets[0] : undefined;
        if(typeof firstTarget !== 'string') continue;
        if(!firstTarget.startsWith('./')) continue;
        aliasPrefixes.push(alias.slice(0, -1));
    }
    return aliasPrefixes;
}
