/*
 * Import — Require Node Namespace
 * Enforces namespace import style with a Node-prefixed PascalCase alias for all
 * Node.js built-in modules. Covers both bare names ('fs') and the 'node:' prefix.
 *
 * Valid:   import * as NodeFileSystem from 'node:fs';
 * Valid:   import * as NodePath from 'node:path';
 * Invalid: import fs from 'node:fs';
 * Invalid: import { readFileSync } from 'node:fs';
 * Invalid: import * as fs from 'node:fs';
 * Invalid: import * as NodeFileSystem from 'fs';
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';
import { getImportDeclarationSource } from '@nexus/code-quality/lint/utilities/ImportSourceUtilities';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Types
type MessageIdsType = 'requireNamespaceImport' | 'requireNodePrefix' | 'requireCorrectAlias';

// Subpath exports that map to a specific alias (bare form → expected alias)
const subpathAliasMap: Record<string, string> = {
    'fs/promises': 'NodeFileSystemPromises',
    'stream/promises': 'NodeStreamPromises',
    'timers/promises': 'NodeTimersPromises',
};

// Node.js built-in module names (bare, without 'node:' prefix)
const nodeBuiltins = new Set<string>([
    'assert',
    'async_hooks',
    'buffer',
    'child_process',
    'cluster',
    'console',
    'constants',
    'crypto',
    'dgram',
    'diagnostics_channel',
    'dns',
    'domain',
    'events',
    'fs',
    'http',
    'http2',
    'https',
    'inspector',
    'module',
    'net',
    'os',
    'path',
    'perf_hooks',
    'process',
    'punycode',
    'querystring',
    'readline',
    'repl',
    'stream',
    'string_decoder',
    'sys',
    'timers',
    'tls',
    'trace_events',
    'tty',
    'url',
    'util',
    'v8',
    'vm',
    'wasi',
    'worker_threads',
    'zlib',
]);

// Strip 'node:' prefix if present and check against the builtins set
function isNodeBuiltin(source: string): boolean {
    const bare = source.startsWith('node:') ? source.slice(5) : source;
    return nodeBuiltins.has(bare) || bare in subpathAliasMap;
}

// Expanded names for abbreviated Node built-in modules
const moduleNameMap: Record<string, string> = {
    fs: 'FileSystem',
    os: 'OperatingSystem',
    vm: 'VirtualMachine',
    tls: 'Tls',
    tty: 'Tty',
    net: 'Net',
    dns: 'Dns',
    dgram: 'Dgram',
    url: 'Url',
    sys: 'Sys',
    v8: 'V8',
};

// Derive the expected alias: 'node:child_process' → 'NodeChildProcess', 'node:fs' → 'NodeFileSystem'
function getExpectedAlias(source: string): string {
    const bare = source.startsWith('node:') ? source.slice(5) : source;
    // Each map is read once into a local, which both tests for a hit and holds the value
    // Subpath exports (e.g. 'fs/promises' → 'NodeFileSystemPromises')
    const subpathAlias = subpathAliasMap[bare];
    if(subpathAlias) {
        return subpathAlias;
    }
    // Abbreviated module name overrides
    const moduleNameOverride = moduleNameMap[bare];
    if(moduleNameOverride) {
        return 'Node' + moduleNameOverride;
    }
    // General PascalCase conversion ('child_process' → 'NodeChildProcess')
    const pascal = bare
        .split('_')
        .map(function(part) {
            return part.charAt(0).toUpperCase() + part.slice(1);
        })
        .join('');
    return 'Node' + pascal;
}

// Rule
export default createLintRule<[], MessageIdsType>({
    name: 'import-require-node-namespace',
    meta: {
        type: 'problem',
        docs: {
            description:
                "Require namespace import style with a Node-prefixed alias for Node built-ins. Use: import * as NodeFileSystem from 'node:fs'",
        },
        fixable: 'code',
        messages: {
            requireNamespaceImport:
                "Node built-in '{{source}}' must use a namespace import. Use: import * as {{expected}} from 'node:{{bare}}'",
            requireNodePrefix:
                "Node built-in '{{source}}' must use the 'node:' prefix. Use: import * as {{expected}} from 'node:{{bare}}'",
            requireCorrectAlias:
                "Node namespace alias must be '{{expected}}', got '{{actual}}'. Use: import * as {{expected}} from 'node:{{bare}}'",
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        return {
            ImportDeclaration(node: TypeScriptEsTree.ImportDeclaration) {
                const source = getImportDeclarationSource(node);
                if(source === null || !isNodeBuiltin(source)) return;

                const bare = source.startsWith('node:') ? source.slice(5) : source;
                const expected = getExpectedAlias(source);
                const namespaceSpecifier = node.specifiers.find(function(spec) {
                    return spec.type === AST_NODE_TYPES.ImportNamespaceSpecifier;
                });

                /*
                 * Must be a namespace import.
                 *
                 * Rewriting the import line is only half of it: a default or named import also
                 * binds names the body goes on using, and those bindings do not survive the
                 * change. `import fs from 'node:fs'` leaves every `fs.existsSync` unresolved, and
                 * `import { readFile } from 'node:fs/promises'` leaves a bare `readFile` call with
                 * nothing declaring it. Both typecheck green before the fix and fail to compile
                 * after it, which is the worst shape a fixer can have. So each binding is followed
                 * through the scope and re-rooted at the namespace: a default or namespace binding
                 * becomes the alias itself, and a named one becomes a member read off it.
                 */
                if(!namespaceSpecifier) {
                    context.report({
                        node,
                        messageId: 'requireNamespaceImport',
                        data: { source, expected, bare },
                        *fix(fixer) {
                            yield fixer.replaceText(node, `import * as ${expected} from 'node:${bare}';`);

                            const moduleScope = context.sourceCode.getScope(node);

                            for(const specifier of node.specifiers) {
                                // What each reference to this binding should read after the rewrite.
                                const replacement =
                                    specifier.type === AST_NODE_TYPES.ImportSpecifier &&
                                    specifier.imported.type === AST_NODE_TYPES.Identifier
                                        ? `${expected}.${specifier.imported.name}`
                                        : expected;

                                const variable = moduleScope.set.get(specifier.local.name);
                                if(!variable) continue;

                                for(const reference of variable.references) {
                                    /*
                                     * The specifier itself is inside the range already replaced
                                     * above, and ESLint refuses overlapping fixes, so skip it.
                                     */
                                    if(reference.identifier.range[0] >= node.range[0]) {
                                        if(reference.identifier.range[1] <= node.range[1]) continue;
                                    }

                                    yield fixer.replaceText(reference.identifier, replacement);
                                }
                            }
                        },
                    });
                    return;
                }

                // Must use 'node:' prefix
                if(!source.startsWith('node:')) {
                    context.report({
                        node,
                        messageId: 'requireNodePrefix',
                        data: { source, expected, bare },
                        fix(fixer) {
                            return fixer.replaceText(node.source, `'node:${bare}'`);
                        },
                    });
                    // Don't return — also check alias below
                }

                // Alias must be Node-prefixed PascalCase — rename import and all usages
                const actual = namespaceSpecifier.local.name;
                if(actual !== expected) {
                    context.report({
                        node: namespaceSpecifier,
                        messageId: 'requireCorrectAlias',
                        data: { expected, actual, bare },
                        *fix(fixer) {
                            // Rename the import specifier itself
                            yield fixer.replaceText(namespaceSpecifier.local, expected);

                            // Rename all references to the old alias throughout the file
                            const moduleScope = context.sourceCode.getScope(node);

                            function findVariable(
                                scope: typeof moduleScope,
                            ): (typeof moduleScope.variables)[number] | undefined {
                                const found = scope.set.get(actual);
                                if(found) return found;
                                for(const child of scope.childScopes) {
                                    const result = findVariable(child);
                                    if(result) return result;
                                }
                                return undefined;
                            }

                            const variable = findVariable(moduleScope);
                            if(variable) {
                                for(const reference of variable.references) {
                                    if(reference.identifier !== namespaceSpecifier.local) {
                                        yield fixer.replaceText(reference.identifier, expected);
                                    }
                                }
                            }
                        },
                    });
                }
            },
        };
    },
});
