/*
 * Which import sources count as first-party, for the rule that orders imports.
 *
 * A first-party alias is one whose target is a path inside the project, so `@project/*` pointing at
 * `./*` qualifies and a redirect to a package does not. The ordering rule treats every first-party
 * alias the same way regardless of its name, which is what lets one rule work across every project
 * without a hardcoded list or per-project configuration.
 *
 * Finding and reading the configuration is not a lint concern and lives in
 * `@nexus/source/typescript/TypeScript`. What stays here is the part that is only true of linting:
 * the exclusion below, and the caching that suits a process which lints once and exits.
 */

// Dependencies - Utilities
import {
    findNearestTypeScriptConfiguration,
    readTypeScriptConfigurationPathAliases,
} from '@nexus/source/typescript/TypeScript';

/*
 * Used when discovery fails: no configuration, an unparseable one, or a project that has not written
 * its aliases yet. Keeps a brand-new project linting correctly from its first commit.
 */
const defaultFirstPartyAliases: readonly string[] = ['@structure/', '@project/'];

/*
 * `@nexus/` is deliberately absent from every list here.
 *
 * It resolves to a path inside the project like any other first-party alias, so the reader returns
 * it, and it is filtered out on the way through. Nexus has its own import group with its own
 * ordering, and folding it in with the rest would put it in the wrong block.
 */
const nexusAliasPrefix = '@nexus/';

/*
 * Module-level cache. The alias list cannot change while a lint run is in flight: the configuration
 * is read once, and ESLint starts a fresh process per invocation anyway.
 */
let cachedFirstPartyAliases: readonly string[] | null = null;

// The first-party alias prefixes for the project being linted.
export function getFirstPartyAliases(): readonly string[] {
    if(cachedFirstPartyAliases !== null) return cachedFirstPartyAliases;

    const typeScriptConfigurationFile = findNearestTypeScriptConfiguration(process.cwd());
    if(!typeScriptConfigurationFile) {
        cachedFirstPartyAliases = defaultFirstPartyAliases;
        return cachedFirstPartyAliases;
    }

    const discovered = readTypeScriptConfigurationPathAliases(typeScriptConfigurationFile).filter(
        (aliasPrefix) => aliasPrefix !== nexusAliasPrefix,
    );
    cachedFirstPartyAliases = discovered.length > 0 ? discovered : defaultFirstPartyAliases;
    return cachedFirstPartyAliases;
}

// Whether an import source begins with any first-party alias.
export function isFirstPartyAliasSource(source: string): boolean {
    return getFirstPartyAliases().some((aliasPrefix) => source.startsWith(aliasPrefix));
}
