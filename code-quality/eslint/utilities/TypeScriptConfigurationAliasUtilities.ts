/*
 * Reads first-party path aliases from the consuming project's `tsconfig.json`.
 * A "first-party" alias is one whose target is a path inside the project (e.g.
 * `"@foo/*": ["./*"]`). The rule that orders imports treats first-party aliases
 * the same way regardless of name, so the same lint rule works across every
 * project that uses Structure — no hardcoded list, no per-project config.
 */

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Fallback used when discovery fails (no configuration, parse error, etc.). Keeps
// Structure projects linting correctly even from the very first commit, before
// they have a configuration in place. `@nexus/` is intentionally excluded because it
// has its own dedicated group ('Nexus') with separate ordering semantics.
const defaultFirstPartyAliases: readonly string[] = ['@structure/', '@project/'];

// Module-level cache. The list of aliases is stable for the lifetime of the
// ESLint process — the configuration doesn't change between rule invocations within a
// single run, and ESLint spins up a fresh process per CLI invocation anyway.
let cachedFirstPartyAliases: readonly string[] | null = null;

// Strip `//` line comments and `/* */` block comments from a JSONC string so
// it can be fed to `JSON.parse`. Avoids pulling in `jsonc-parser` for what is
// effectively a two-line job. Aware of strings: comment-like sequences inside
// string literals are preserved.
function stripJsonComments(text: string): string {
    const output: string[] = [];
    let index = 0;
    let inString = false;
    let stringQuote = '';
    while(index < text.length) {
        const character = text[index]!;
        const nextCharacter = index + 1 < text.length ? text[index + 1] : '';

        if(inString) {
            output.push(character);
            if(character === '\\' && index + 1 < text.length) {
                output.push(text[index + 1]!);
                index += 2;
                continue;
            }
            if(character === stringQuote) {
                inString = false;
            }
            index += 1;
            continue;
        }

        if(character === '"' || character === "'") {
            inString = true;
            stringQuote = character;
            output.push(character);
            index += 1;
            continue;
        }

        if(character === '/' && nextCharacter === '/') {
            // Line comment — skip to end of line
            index += 2;
            while(index < text.length && text[index] !== '\n') index += 1;
            continue;
        }

        if(character === '/' && nextCharacter === '*') {
            // Block comment — skip until */
            index += 2;
            while(index < text.length && !(text[index] === '*' && text[index + 1] === '/')) index += 1;
            index += 2;
            continue;
        }

        output.push(character);
        index += 1;
    }
    return output.join('');
}

// Walks upward from `startDirectory` until it finds a `tsconfig.json`. Returns
// the absolute path or null. Stops at the filesystem root.
function findNearestTypeScriptConfiguration(startDirectory: string): string | null {
    let currentDirectory = NodePath.resolve(startDirectory);
    while(true) {
        const candidate = NodePath.join(currentDirectory, 'tsconfig.json');
        if(NodeFileSystem.existsSync(candidate)) return candidate;
        const parent = NodePath.dirname(currentDirectory);
        if(parent === currentDirectory) return null;
        currentDirectory = parent;
    }
}

// Parses a tsconfig.json and extracts the list of alias prefixes whose targets
// point at a local path (anything starting with `./`). Returns an empty array
// on any failure so the caller can fall back to defaults.
function readFirstPartyAliasesFromTypeScriptConfiguration(typeScriptConfigurationFile: string): string[] {
    let parsed: { compilerOptions?: { paths?: Record<string, string[]> } };
    try {
        const content = NodeFileSystem.readFileSync(typeScriptConfigurationFile, 'utf-8');
        parsed = JSON.parse(stripJsonComments(content));
    } catch {
        return [];
    }

    const paths = parsed.compilerOptions?.paths ?? {};
    const aliases: string[] = [];
    for(const [alias, targets] of Object.entries(paths)) {
        if(!alias.endsWith('/*')) continue;
        // `@nexus/*` has its own dedicated group — never treat it as first-party
        // for ordering purposes.
        if(alias === '@nexus/*') continue;
        const target = Array.isArray(targets) ? targets[0] : undefined;
        if(typeof target !== 'string') continue;
        if(!target.startsWith('./')) continue;
        aliases.push(alias.slice(0, -1)); // '@foo/*' → '@foo/'
    }
    return aliases;
}

// Returns the list of first-party alias prefixes for the current project.
// Cached for the lifetime of the process. Falls back to a conservative default
// if discovery fails so the rule never crashes.
export function getFirstPartyAliases(): readonly string[] {
    if(cachedFirstPartyAliases !== null) return cachedFirstPartyAliases;

    const typeScriptConfigurationFile = findNearestTypeScriptConfiguration(process.cwd());
    if(!typeScriptConfigurationFile) {
        cachedFirstPartyAliases = defaultFirstPartyAliases;
        return cachedFirstPartyAliases;
    }

    const discovered = readFirstPartyAliasesFromTypeScriptConfiguration(typeScriptConfigurationFile);
    cachedFirstPartyAliases = discovered.length > 0 ? discovered : defaultFirstPartyAliases;
    return cachedFirstPartyAliases;
}

// Checks whether an import source begins with any first-party alias.
export function isFirstPartyAliasSource(source: string): boolean {
    const aliases = getFirstPartyAliases();
    return aliases.some((prefix) => source.startsWith(prefix));
}
