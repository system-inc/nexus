// Import — No Forbidden Source
// Disallows imports from framework-coupled packages and replaces them with the
// framework-independent equivalents shipped from `@structure/source/*`.
// Covers static imports, dynamic imports, and CommonJS `require()`.

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';
import {
    getImportDeclarationSource,
    getImportExpressionStringSource,
    getRequireStringArgument,
} from '@nexus/code-quality/lint/utilities/ImportSourceUtilities';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

/*
 * Where each forbidden source's sanctioned wrapper lives. The wrapper imports the forbidden source by
 * design, so a file there is exempt, and reporting it would also have the fix rewrite the wrapper into
 * an import of itself. Navigation spans its router directory (its useRouter hook imports Next's own);
 * Link and Image are single files, since the components beside them must still use the wrappers.
 * framer-motion has no wrapper, so no file owns it.
 */
const forbiddenSourceOwnerPaths: Record<string, string[]> = {
    'next/navigation': ['/source/router/'],
    'next/link': ['/source/components/navigation/Link.tsx'],
    'next/image': ['/source/components/images/Image.tsx'],
};

// Whether the file is the sanctioned wrapper of a forbidden source.
function isForbiddenSourceOwner(filename: string, importSource: string): boolean {
    const normalizedPath = filename.replaceAll('\\', '/');
    return (forbiddenSourceOwnerPaths[importSource] ?? []).some(function(ownerPath) {
        return normalizedPath.includes(ownerPath);
    });
}

// Rule
type MessageIdsType =
    'forbiddenNavigationImport' | 'forbiddenLinkImport' | 'forbiddenImageImport' | 'forbiddenMotionImport';

export default createLintRule<[], MessageIdsType>({
    name: 'import-no-forbidden-source',
    meta: {
        type: 'problem',
        docs: {
            description: 'Disallow forbidden import sources — use framework-independent alternatives.',
        },
        fixable: 'code',
        messages: {
            forbiddenNavigationImport:
                "Importing from 'next/navigation' is not allowed. Use '@structure/source/router/Navigation' instead for framework-independent navigation.",
            forbiddenLinkImport:
                "Importing from 'next/link' is not allowed. Use '@structure/source/components/navigation/Link' instead for framework-independent links.",
            forbiddenImageImport:
                "Importing from 'next/image' is not allowed. Use '@structure/source/components/images/Image' instead for framework-independent images.",
            forbiddenMotionImport: "Importing from 'framer-motion' is not allowed. Use 'motion/react' instead.",
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        // Check a static `import ... from 'x'` declaration. The autofix paths
        // here can rewrite the source string in place. The `next/image` case is
        // special — it has to rebuild the entire declaration so the destructured
        // specifiers carry through to the replacement module.
        function checkImportDeclaration(node: TypeScriptEsTree.ImportDeclaration): void {
            const importSource = getImportDeclarationSource(node);
            if(importSource === null) return;
            if(isForbiddenSourceOwner(context.filename, importSource)) return;

            if(importSource === 'next/navigation') {
                context.report({
                    node,
                    messageId: 'forbiddenNavigationImport',
                    fix(fixer) {
                        return fixer.replaceText(node.source, "'@structure/source/router/Navigation'");
                    },
                });
            }
            else if(importSource === 'next/link') {
                context.report({
                    node,
                    messageId: 'forbiddenLinkImport',
                    fix(fixer) {
                        return fixer.replaceText(node.source, "'@structure/source/components/navigation/Link'");
                    },
                });
            }
            else if(importSource === 'next/image') {
                context.report({
                    node,
                    messageId: 'forbiddenImageImport',
                    fix(fixer) {
                        // Build named specifiers from the existing import
                        const specifiers: string[] = [];
                        for(const specifier of node.specifiers) {
                            if(specifier.type === AST_NODE_TYPES.ImportDefaultSpecifier) {
                                specifiers.push(specifier.local.name);
                            }
                            else if(specifier.type === AST_NODE_TYPES.ImportSpecifier) {
                                const importedNode = specifier.imported;
                                const imported =
                                    importedNode.type === AST_NODE_TYPES.Identifier
                                        ? importedNode.name
                                        : importedNode.value;
                                const local = specifier.local.name;
                                const prefix = specifier.importKind === 'type' ? 'type ' : '';
                                specifiers.push(
                                    imported === local ? `${prefix}${imported}` : `${prefix}${imported} as ${local}`,
                                );
                            }
                        }
                        const typePrefix = node.importKind === 'type' ? 'type ' : '';
                        const newImport = `import ${typePrefix}{ ${specifiers.join(
                            ', ',
                        )} } from '@structure/source/components/images/Image';`;
                        return fixer.replaceText(node, newImport);
                    },
                });
            }
            else if(importSource === 'framer-motion') {
                context.report({
                    node,
                    messageId: 'forbiddenMotionImport',
                    fix(fixer) {
                        return fixer.replaceText(node.source, "'motion/react'");
                    },
                });
            }
        }

        // For `require('x')` and `import('x')` we only have a string literal in
        // hand — there is no static specifier list to rewrite, so the autofix
        // simply swaps the literal text. The `next/image` rebuild path doesn't
        // apply here.
        function checkLiteralSource(
            node: TypeScriptEsTree.CallExpression | TypeScriptEsTree.ImportExpression,
            sourceLiteral: TypeScriptEsTree.Node,
            importSource: string,
        ): void {
            if(isForbiddenSourceOwner(context.filename, importSource)) return;
            if(importSource === 'next/navigation') {
                context.report({
                    node,
                    messageId: 'forbiddenNavigationImport',
                    fix(fixer) {
                        return fixer.replaceText(sourceLiteral, "'@structure/source/router/Navigation'");
                    },
                });
            }
            else if(importSource === 'next/link') {
                context.report({
                    node,
                    messageId: 'forbiddenLinkImport',
                    fix(fixer) {
                        return fixer.replaceText(sourceLiteral, "'@structure/source/components/navigation/Link'");
                    },
                });
            }
            else if(importSource === 'next/image') {
                context.report({
                    node,
                    messageId: 'forbiddenImageImport',
                    fix(fixer) {
                        return fixer.replaceText(sourceLiteral, "'@structure/source/components/images/Image'");
                    },
                });
            }
            else if(importSource === 'framer-motion') {
                context.report({
                    node,
                    messageId: 'forbiddenMotionImport',
                    fix(fixer) {
                        return fixer.replaceText(sourceLiteral, "'motion/react'");
                    },
                });
            }
        }

        return {
            ImportDeclaration(node) {
                checkImportDeclaration(node);
            },
            CallExpression(node) {
                const source = getRequireStringArgument(node);
                if(source === null) return;
                const argument = node.arguments[0];
                if(argument) {
                    checkLiteralSource(node, argument, source);
                }
            },
            ImportExpression(node) {
                const source = getImportExpressionStringSource(node);
                if(source === null) return;
                checkLiteralSource(node, node.source, source);
            },
        };
    },
});
