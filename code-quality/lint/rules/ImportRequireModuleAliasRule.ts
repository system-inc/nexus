/*
 * Import — Require Module Alias
 * Pins the binding a package is imported under, so one package reads the same way in every file.
 *
 * React and TypeScript are pinned by default, so a consumer only configures what it wants to add.
 *
 * Valid:
 *     import React from 'react';
 *     import type React from 'react';
 * Invalid:
 *     import Reakt from 'react';
 *     import * as React from 'react';
 *
 * Valid:
 *     import * as TypeScript from 'typescript';
 * Invalid:
 *     import * as ts from 'typescript';
 *     import TypeScript from 'typescript';
 *
 * Why pin the name: a package imported as `ts` in one file and `typeScript` in another is the same
 * dependency wearing three faces, and every reader pays to recognize it again. Pinning it makes
 * `TypeScript.isStringLiteral` mean the same thing everywhere and makes the package greppable across
 * the tree by a single spelling.
 *
 * Why pin the form too: default and namespace imports are not interchangeable. A namespace object is
 * frozen and, under `esModuleInterop`, is not the same value the default import yields. React's
 * ecosystem emits the default form and TypeScript's compiler API is a genuine namespace, so the
 * correct style is a property of the package rather than a house preference. The style defaults to
 * `Default`, since that is what almost every package wants, so only a genuine namespace export has to
 * say so.
 *
 * Named imports are untouched. `import { type Foo } from 'react'` is a different question, owned by
 * `import-require-react-namespace` for React and left alone elsewhere. This rule only has an opinion
 * once a default or namespace binding exists.
 *
 * Autofixes the binding, because the new name is not a judgment call: the configuration already
 * decided it. The fix rewrites the specifier, not the references, so it is only applied when the
 * offending local name is otherwise unused in the file — renaming a binding whose references the fix
 * cannot see would break the file.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';
import { getImportDeclarationSource } from '@nexus/code-quality/lint/utilities/ImportSourceUtilities';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLint, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'requireAliasName' | 'requireDefaultStyle' | 'requireNamespaceStyle';

// How a package expects to be bound.
type ImportStyleType = 'Default' | 'Namespace';

interface ModuleAliasInterface {
    name: string;
    // Omitted means 'Default', which is the shape almost every package wants.
    style?: ImportStyleType;
}

interface RuleOptionsInterface {
    /*
     * Packages to pin, merged over the built-in defaults below. Add a package by naming it, or
     * override a default by re-stating it.
     */
    modules?: Record<string, ModuleAliasInterface | string>;
}

/*
 * The packages every consumer gets without asking.
 *
 * These are not house style, which is why they can live in a framework-agnostic library: both have a
 * single correct answer that no codebase disagrees with. React's ecosystem binds it as `React` and
 * emits the default form everywhere, and `typescript.d.ts` ends in `export = ts` with no default
 * export at all, so the namespace form is the only accurate one rather than a preference.
 *
 * A consumer that genuinely wants something else re-states the entry and wins, since the configured
 * map is merged over this one.
 */
const defaultModuleAliases: Record<string, ModuleAliasInterface | string> = {
    react: 'React',
    typescript: { name: 'TypeScript', style: 'Namespace' },
};

/*
 * Read a configured entry into its full form.
 *
 * The style defaults to `Default`, so the shorthand `{ react: 'React' }` pins the form as well as
 * the name and only a package that genuinely exports a namespace has to say so. Leaving the style
 * unset instead would make the shorthand quietly weaker than it reads: it would pin the name while
 * permitting both shapes, which is the drift the rule exists to stop.
 */
function readModuleAlias(configured: ModuleAliasInterface | string): Required<ModuleAliasInterface> {
    if(typeof configured === 'string') return { name: configured, style: 'Default' };
    return { name: configured.name, style: configured.style ?? 'Default' };
}

/*
 * True when the local name is referenced nowhere else in the file, which is what makes an autofix of
 * the specifier alone safe. A binding that is actually used needs its references rewritten too, and
 * this rule deliberately does not attempt that.
 */
function isBindingUnreferenced(localName: string, scope: TypeScriptEsLint.Scope.Scope): boolean {
    const variable = scope.variables.find(function(scopeVariable) {
        return scopeVariable.name === localName;
    });
    if(!variable) return false;
    return variable.references.length === 0;
}

export default createLintRule<[RuleOptionsInterface], MessageIdsType>({
    name: 'import-require-module-alias',
    meta: {
        type: 'suggestion',
        docs: {
            description:
                'Require configured packages to be imported under a fixed binding name and import style, so one dependency reads the same way in every file.',
        },
        fixable: 'code',
        messages: {
            requireAliasName:
                'Import "{{source}}" as "{{expected}}", not "{{actual}}". A package bound to a different name in each file is the same dependency wearing several faces, and it stops being greppable by one spelling.',
            requireDefaultStyle:
                'Import "{{source}}" as a default import: `import {{expected}} from \'{{source}}\'`. A namespace object is frozen and, under esModuleInterop, is not the value the default import yields, so the two forms are not interchangeable.',
            requireNamespaceStyle:
                'Import "{{source}}" as a namespace import: `import * as {{expected}} from \'{{source}}\'`. This package exports a namespace rather than a default, so the namespace form is the accurate one.',
        },
        schema: [
            {
                type: 'object',
                additionalProperties: false,
                properties: {
                    modules: {
                        type: 'object',
                        description:
                            'Extra packages to pin, merged over the built-in defaults for react and typescript. Either a bare name ("Lodash"), which also requires the default import form, or an object naming a different style ({ name: "TypeScript", style: "Namespace" }).',
                        additionalProperties: {
                            oneOf: [
                                { type: 'string' },
                                {
                                    type: 'object',
                                    additionalProperties: false,
                                    properties: {
                                        name: { type: 'string' },
                                        style: { type: 'string', enum: ['Default', 'Namespace'] },
                                    },
                                    required: ['name'],
                                },
                            ],
                        },
                    },
                },
            },
        ],
    },
    defaultOptions: [{ modules: {} }],
    create(context, [options]) {
        // Configured entries win, so a consumer can override a default rather than only add to it.
        const configuredModules = { ...defaultModuleAliases, ...(options.modules ?? {}) };

        return {
            ImportDeclaration(node: TypeScriptEsTree.ImportDeclaration) {
                const source = getImportDeclarationSource(node);
                if(source === null) return;

                const configured = configuredModules[source];
                if(configured === undefined) return;

                const moduleAlias = readModuleAlias(configured);

                for(const specifier of node.specifiers) {
                    // Named imports are a different question, and not this rule's.
                    if(specifier.type === AST_NODE_TYPES.ImportSpecifier) continue;

                    const isNamespace = specifier.type === AST_NODE_TYPES.ImportNamespaceSpecifier;
                    const actualName = specifier.local.name;

                    /*
                     * Style first, because a namespace import bound to the right name is still the
                     * wrong shape, and reporting the name would say nothing about what to change.
                     */
                    const expectedNamespace = moduleAlias.style === 'Namespace';

                    if(isNamespace !== expectedNamespace) {
                        context.report({
                            node: specifier,
                            messageId: expectedNamespace ? 'requireNamespaceStyle' : 'requireDefaultStyle',
                            data: { source, expected: moduleAlias.name },
                            fix(fixer) {
                                const replacement = expectedNamespace ? `* as ${moduleAlias.name}` : moduleAlias.name;
                                return fixer.replaceText(specifier, replacement);
                            },
                        });
                        continue;
                    }

                    if(actualName === moduleAlias.name) continue;

                    context.report({
                        node: specifier.local,
                        messageId: 'requireAliasName',
                        data: { source, expected: moduleAlias.name, actual: actualName },
                        fix(fixer) {
                            // Only safe while nothing else in the file reads the old binding.
                            if(!isBindingUnreferenced(actualName, context.sourceCode.getScope(node))) {
                                return null;
                            }
                            return fixer.replaceText(specifier.local, moduleAlias.name);
                        },
                    });
                }
            },
        };
    },
});
