// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';
import {
    isImportSpecifierIdentifier,
    isReExportedSourceIdentifier,
    isMemberExpressionPropertyIdentifier,
    isObjectLiteralKeyIdentifier,
} from '@nexus/code-quality/lint/utilities/IdentifierContextUtilities';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'noAmbiguousE' | 'noSingleLetter' | 'noUnderscore';

export default createLintRule<[], MessageIdsType>({
    name: 'consistency-no-ambiguous-identifier',
    meta: {
        type: 'suggestion',
        docs: {
            description: 'Disallow single-letter identifiers — use descriptive names',
        },
        fixable: 'code',
        messages: {
            noAmbiguousE:
                'Variable named "e" is too ambiguous{{contextHint}}. Use "{{suggestedName}}" or a more descriptive name.',
            noSingleLetter: 'Single-letter identifier "{{name}}" is not descriptive enough. Use a meaningful name.',
            noUnderscore:
                'Identifier "_" is not descriptive enough. Name it explicitly or prefix with an underscore and a name (e.g. "_event").',
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        // Letters that are always allowed (coordinates/math)
        const alwaysAllowed = new Set(['x', 'y', 'z']);

        // Letters that are only allowed in specific AST contexts
        const conditionallyAllowed = new Set(['a', 'b']);

        // Helper — true if a function node is a .sort() comparator
        function isSortComparatorFunction(
            func: TypeScriptEsTree.ArrowFunctionExpression | TypeScriptEsTree.FunctionExpression,
        ): boolean {
            const callExpression = func.parent;
            if(!callExpression || callExpression.type !== AST_NODE_TYPES.CallExpression) return false;
            if(callExpression.arguments[0] !== func) return false;

            return (
                callExpression.callee.type === AST_NODE_TYPES.MemberExpression &&
                callExpression.callee.property.type === AST_NODE_TYPES.Identifier &&
                callExpression.callee.property.name === 'sort'
            );
        }

        // Helper — true if node is a parameter of, or reference inside, a .sort() comparator function
        // Matches: array.sort((a, b) => ...) and array.sort(function(a, b) { ... })
        function isInsideSortComparator(node: TypeScriptEsTree.Identifier): boolean {
            // Walk up to find the nearest enclosing function
            let current: TypeScriptEsTree.Node | undefined = node.parent;
            while(current) {
                if(
                    current.type === AST_NODE_TYPES.ArrowFunctionExpression ||
                    current.type === AST_NODE_TYPES.FunctionExpression
                ) {
                    return isSortComparatorFunction(current);
                }
                current = current.parent;
            }
            return false;
        }

        // Helper — infer suggested replacement and context hint for `e`
        function inferEContext(node: TypeScriptEsTree.Identifier): { suggestedName: string; contextHint: string } {
            let suggestedName = 'event';
            let isError = false;
            let isEvent = false;

            function looksLikeHandlerName(name: string): boolean {
                return /handle|on[A-Z]|event/i.test(name);
            }

            function isEventHandlerKeyName(name: string | undefined): boolean {
                return name !== undefined && /^on[A-Z]/.test(name);
            }

            if(node.parent) {
                if(node.parent.type === AST_NODE_TYPES.CatchClause && node.parent.param === node) {
                    suggestedName = 'error';
                    isError = true;
                }
                else {
                    let current: TypeScriptEsTree.Node | undefined = node.parent;
                    while(current && !isEvent) {
                        const currentParent: TypeScriptEsTree.Node | undefined = current.parent;

                        if(
                            currentParent &&
                            currentParent.type === AST_NODE_TYPES.Property &&
                            currentParent.value === current
                        ) {
                            if(
                                currentParent.key.type === AST_NODE_TYPES.Identifier &&
                                isEventHandlerKeyName(currentParent.key.name)
                            ) {
                                suggestedName = 'event';
                                isEvent = true;
                                break;
                            }
                        }
                        else if(currentParent && currentParent.type === AST_NODE_TYPES.JSXExpressionContainer) {
                            const jsxParent = currentParent.parent;
                            if(
                                jsxParent &&
                                jsxParent.type === AST_NODE_TYPES.JSXAttribute &&
                                jsxParent.name.type === AST_NODE_TYPES.JSXIdentifier &&
                                isEventHandlerKeyName(jsxParent.name.name)
                            ) {
                                suggestedName = 'event';
                                isEvent = true;
                                break;
                            }
                        }
                        else if(
                            currentParent &&
                            currentParent.type === AST_NODE_TYPES.VariableDeclarator &&
                            currentParent.id.type === AST_NODE_TYPES.Identifier &&
                            looksLikeHandlerName(currentParent.id.name)
                        ) {
                            suggestedName = 'event';
                            isEvent = true;
                            break;
                        }
                        else if(
                            current.type === AST_NODE_TYPES.FunctionDeclaration &&
                            current.id &&
                            looksLikeHandlerName(current.id.name)
                        ) {
                            suggestedName = 'event';
                            isEvent = true;
                            break;
                        }

                        current = currentParent;
                    }
                }
            }

            const contextHint = isError
                ? ' (appears to be an error)'
                : isEvent
                  ? ' (appears to be an event)'
                  : ' (context unclear)';

            return { suggestedName, contextHint };
        }

        return {
            Identifier(node: TypeScriptEsTree.Identifier) {
                // Only care about single-letter identifiers and `_`
                if(node.name !== '_' && (node.name.length !== 1 || !/^[a-z]$/i.test(node.name))) return;

                // Skip uppercase single letters — type parameters (T, K, V, R, E, etc.)
                if(node.name.length === 1 && node.name === node.name.toUpperCase() && node.name !== '_') return;

                // Skip identifiers that are property/key names, not bindings
                if(isMemberExpressionPropertyIdentifier(node)) return;
                if(isObjectLiteralKeyIdentifier(node)) return;
                if(isImportSpecifierIdentifier(node)) return;
                if(isReExportedSourceIdentifier(node)) return;

                // Skip TypeScript type property signatures (interface/type property names)
                if(node.parent && node.parent.type === AST_NODE_TYPES.TSPropertySignature && node.parent.key === node)
                    return;

                // `_` — always banned
                if(node.name === '_') {
                    context.report({ node, messageId: 'noUnderscore' });
                    return;
                }

                // Always allowed: x, y, z
                if(alwaysAllowed.has(node.name)) return;

                // `e` — special case with context-aware message and autofix
                if(node.name === 'e') {
                    const { suggestedName, contextHint } = inferEContext(node);
                    context.report({
                        node,
                        messageId: 'noAmbiguousE',
                        data: { contextHint, suggestedName },
                        fix(fixer) {
                            return fixer.replaceText(node, suggestedName);
                        },
                    });
                    return;
                }

                // Conditionally allowed: a, b (sort comparator only)
                if(conditionallyAllowed.has(node.name)) {
                    if((node.name === 'a' || node.name === 'b') && isInsideSortComparator(node)) return;
                }

                // Everything else — banned
                context.report({ node, messageId: 'noSingleLetter', data: { name: node.name } });
            },
        };
    },
});
