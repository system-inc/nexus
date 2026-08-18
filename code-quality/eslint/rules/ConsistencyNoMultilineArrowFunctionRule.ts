// Dependencies - Types
import type { TSESLint as TypeScriptEsLint, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Dependencies - Utilities
import { createEsLintRule } from '@nexus/code-quality/eslint/utilities/CreateEsLintRule.ts';
import { getMemberExpressionNames } from '@nexus/code-quality/eslint/utilities/MemberExpressionUtilities.ts';

// Rule
type MessageIdsType = 'reactHookArrow' | 'addEventListenerArrow' | 'multilineArrow';

export default createEsLintRule<[], MessageIdsType>({
    name: 'consistency-no-multiline-arrow-function',
    meta: {
        type: 'problem',
        docs: {
            description:
                'Disallow multi-line arrow functions — use regular function declarations instead (except single-line implicit returns or when using "this")',
        },
        fixable: 'code',
        messages: {
            reactHookArrow: 'Use a regular function instead of an arrow function with React.{{hookName}}.',
            addEventListenerArrow: 'Use a regular function instead of an arrow function with addEventListener.',
            multilineArrow:
                'Use a regular function instead of a multi-line arrow function. Arrow functions are only allowed for single-line implicit returns or when using "this".',
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        // Helper function to check if a function uses 'this' anywhere in its body
        function usesThis(node: TypeScriptEsTree.ArrowFunctionExpression): boolean {
            let found = false;

            function traverse(currentNode: TypeScriptEsTree.Node | null | undefined): void {
                if(!currentNode || found) {
                    return;
                }

                // If we find a ThisExpression, mark as found
                if(currentNode.type === 'ThisExpression') {
                    found = true;
                    return;
                }

                // Don't traverse into nested function declarations or expressions
                // (they have their own 'this' binding)
                if(
                    currentNode.type === 'FunctionDeclaration' ||
                    currentNode.type === 'FunctionExpression' ||
                    (currentNode.type === 'ArrowFunctionExpression' && currentNode !== node)
                ) {
                    return;
                }

                // Traverse all properties of the node
                const nodeRecord = currentNode as unknown as Record<string, unknown>;
                for(const key of Object.keys(nodeRecord)) {
                    if(key === 'parent' || key === 'loc' || key === 'range') {
                        continue;
                    }

                    const value = nodeRecord[key];

                    if(Array.isArray(value)) {
                        value.forEach((child: unknown) => traverse(child as TypeScriptEsTree.Node));
                    }
                    else if(value && typeof value === 'object') {
                        traverse(value as TypeScriptEsTree.Node);
                    }
                }
            }

            traverse(node.body);
            return found;
        }

        // Helper function to generate autofix for arrow function to regular function
        function getArrowFunctionFix(
            fixer: TypeScriptEsLint.RuleFixer,
            node: TypeScriptEsTree.ArrowFunctionExpression,
        ): TypeScriptEsLint.RuleFix | null {
            const functionText = context.sourceCode.getText(node);

            // Check if function is async
            const asyncKeyword = node.async ? 'async ' : '';

            // Get the full text from start to the arrow (=>)
            // This includes parameters and potential TypeScript return type
            const arrowIndex = functionText.indexOf('=>');
            if(arrowIndex === -1) {
                // Fallback if we can't find the arrow
                return null;
            }

            // Get everything before the arrow (params and return type)
            let beforeArrow = functionText.substring(0, arrowIndex).trim();

            // If it starts with 'async', remove it since we'll add it back later
            if(beforeArrow.startsWith('async ')) {
                beforeArrow = beforeArrow.substring(6).trim();
            }

            // Extract TypeScript generic type parameters if present
            // Example: <T>(params) or <T, U>(params)
            let generics = '';
            if(beforeArrow.startsWith('<')) {
                // Find the matching closing >
                let depth = 0;
                let endIndex = -1;
                for(let characterIndex = 0; characterIndex < beforeArrow.length; characterIndex++) {
                    if(beforeArrow[characterIndex] === '<') depth++;
                    if(beforeArrow[characterIndex] === '>') {
                        depth--;
                        if(depth === 0) {
                            endIndex = characterIndex;
                            break;
                        }
                    }
                }

                if(endIndex !== -1) {
                    generics = beforeArrow.substring(0, endIndex + 1);
                    beforeArrow = beforeArrow.substring(endIndex + 1).trim();
                }
            }

            // Ensure parameters are wrapped in parentheses
            if(!beforeArrow.startsWith('(')) {
                // Single parameter without parens - wrap it
                beforeArrow = `(${beforeArrow})`;
            }

            // Get body text (everything after the arrow)
            const bodyText = context.sourceCode.getText(node.body);

            // Build the replacement
            let replacementBody = bodyText;
            if(node.body.type !== 'BlockStatement') {
                // Implicit return - wrap in block with return statement
                replacementBody = `{ return ${bodyText}; }`;
            }

            const replacementText = `${asyncKeyword}function${generics}${beforeArrow} ${replacementBody}`;

            return fixer.replaceText(node, replacementText);
        }

        return {
            // Check for React.forwardRef and React hooks with arrow functions
            CallExpression(node) {
                // Check if it's a MemberExpression (e.g., React.forwardRef)
                if(node.callee.type === 'MemberExpression') {
                    const { objectName, propertyName } = getMemberExpressionNames(node.callee);

                    // Check if it's React.forwardRef or any React hook
                    if(
                        objectName === 'React' &&
                        propertyName !== null &&
                        (propertyName === 'forwardRef' || propertyName.startsWith('use'))
                    ) {
                        // Check if the first argument is an arrow function
                        const firstArgument = node.arguments[0];
                        if(firstArgument && firstArgument.type === 'ArrowFunctionExpression') {
                            context.report({
                                node: firstArgument,
                                messageId: 'reactHookArrow',
                                data: { hookName: propertyName },
                                fix(fixer) {
                                    return getArrowFunctionFix(fixer, firstArgument);
                                },
                            });
                        }
                    }

                    // Check for addEventListener with arrow function
                    if(propertyName === 'addEventListener') {
                        // Check if the second argument is an arrow function
                        const secondArgument = node.arguments[1];
                        if(secondArgument && secondArgument.type === 'ArrowFunctionExpression') {
                            context.report({
                                node: secondArgument,
                                messageId: 'addEventListenerArrow',
                                fix(fixer) {
                                    return getArrowFunctionFix(fixer, secondArgument);
                                },
                            });
                        }
                    }
                }
            },

            // General check for multi-line arrow functions
            ArrowFunctionExpression(node) {
                // Skip if this arrow function uses 'this' (allowed)
                if(usesThis(node)) {
                    return;
                }

                // Check if it's a single-line implicit return (allowed)
                // Implicit return = body is not a BlockStatement
                if(node.body.type !== 'BlockStatement') {
                    return;
                }

                // Check if already reported by CallExpression handler
                // (React hooks, addEventListener, etc.)
                if(node.parent && node.parent.type === 'CallExpression') {
                    if(node.parent.callee.type === 'MemberExpression') {
                        const { objectName, propertyName } = getMemberExpressionNames(node.parent.callee);

                        // Skip if it's React.forwardRef, React hooks, or addEventListener
                        if(
                            (objectName === 'React' &&
                                propertyName !== null &&
                                (propertyName === 'forwardRef' || propertyName.startsWith('use'))) ||
                            propertyName === 'addEventListener'
                        ) {
                            return;
                        }
                    }
                }

                // Report multi-line arrow function that doesn't use 'this'
                context.report({
                    node,
                    messageId: 'multilineArrow',
                    fix(fixer) {
                        return getArrowFunctionFix(fixer, node);
                    },
                });
            },
        };
    },
});
