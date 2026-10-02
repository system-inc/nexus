// Dependencies - Third-party
import { AST_NODE_TYPES, AST_TOKEN_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';
import { getMemberExpressionNames } from '@nexus/code-quality/lint/utilities/MemberExpressionUtilities';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLint, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'reactHookArrow' | 'addEventListenerArrow' | 'multilineArrow';

export default createLintRule<[], MessageIdsType>({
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
                if(currentNode.type === AST_NODE_TYPES.ThisExpression) {
                    found = true;
                    return;
                }

                /*
                 * Don't traverse into nested function declarations or expressions, which bind their
                 * own `this` and so say nothing about this arrow's.
                 *
                 * A nested arrow is the opposite case and must be traversed: it has no `this` of its
                 * own and inherits this one's, so a `this` inside it is this arrow's `this`. Stopping
                 * here read a nested arrow as its own scope and let the outer arrow convert, which
                 * rebinds `this` for every nested arrow at once — `SchemaGenerator.buildObjectTypeBindings`
                 * lost the class off `this.interfaceTypeBindings` that way, from a `map` callback
                 * whose own body never writes `this`.
                 */
                if(
                    currentNode.type === AST_NODE_TYPES.FunctionDeclaration ||
                    currentNode.type === AST_NODE_TYPES.FunctionExpression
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
                        value.forEach(function(child: unknown) {
                            traverse(child as TypeScriptEsTree.Node);
                        });
                    }
                    else if(value && typeof value === 'object') {
                        traverse(value as TypeScriptEsTree.Node);
                    }
                }
            }

            traverse(node.body);
            return found;
        }

        /*
         * Helper function to generate autofix for arrow function to regular function
         *
         * The signature — type parameters, parameter list, and return type — is read from the
         * source between the node's start and the arrow token, and the arrow token is located
         * through the token stream rather than by searching the text for the first `=>`. A
         * parameter whose own type is a function carries an arrow inside the signature
         * (`(build: (batch: Batch) => void) => { … }`), so the first `=>` in the text belongs to
         * the annotation, and slicing there truncates the parameter list mid-type and emits code
         * that does not parse.
         */
        function getArrowFunctionFix(
            fixer: TypeScriptEsLint.RuleFixer,
            node: TypeScriptEsTree.ArrowFunctionExpression,
        ): TypeScriptEsLint.RuleFix | null {
            // The arrow separating the signature from the body: the last `=>` token before the
            // body, which is the arrow's own however many arrows the signature contains.
            const arrowToken = context.sourceCode.getTokenBefore(node.body, function(token) {
                return token.type === AST_TOKEN_TYPES.Punctuator && token.value === '=>';
            });
            if(!arrowToken) return null;

            // Check if function is async
            const asyncKeyword = node.async ? 'async ' : '';

            /*
             * Everything before the arrow: type parameters, the parameter list, and the return
             * type. Taken as a range on the source rather than a slice of the node's own text, so
             * comments and formatting inside the signature survive the rewrite intact.
             */
            let beforeArrow = context.sourceCode.text.slice(node.range[0], arrowToken.range[0]).trim();

            // If it starts with 'async', remove it since we'll add it back later
            if(beforeArrow.startsWith('async ')) {
                beforeArrow = beforeArrow.substring(6).trim();
            }

            /*
             * Split the type parameters off the front, so they can be re-attached after the
             * `function` keyword where a declaration wants them. The node knows its own span, so
             * the boundary comes from the AST instead of counting angle brackets — a default like
             * `<T extends Record<string, () => void>>` nests both brackets and arrows, and the
             * depth scan that used to do this walked straight past the `>` of an `=>` inside it.
             */
            let generics = '';
            if(node.typeParameters) {
                const typeParametersEnd = node.typeParameters.range[1] - node.range[0];
                generics = beforeArrow.slice(0, typeParametersEnd).trim();
                beforeArrow = beforeArrow.slice(typeParametersEnd).trim();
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
            if(node.body.type !== AST_NODE_TYPES.BlockStatement) {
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
                if(node.callee.type === AST_NODE_TYPES.MemberExpression) {
                    const { objectName, propertyName } = getMemberExpressionNames(node.callee);

                    // Check if it's React.forwardRef or any React hook
                    if(
                        objectName === 'React' &&
                        propertyName !== null &&
                        (propertyName === 'forwardRef' || propertyName.startsWith('use'))
                    ) {
                        // Check if the first argument is an arrow function
                        const firstArgument = node.arguments[0];
                        if(firstArgument && firstArgument.type === AST_NODE_TYPES.ArrowFunctionExpression) {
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
                        if(secondArgument && secondArgument.type === AST_NODE_TYPES.ArrowFunctionExpression) {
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
                if(node.body.type !== AST_NODE_TYPES.BlockStatement) {
                    return;
                }

                /*
                 * An arrow that occupies one line is not a multi-line arrow, whatever shape its
                 * body has. A block body was standing in for "spans lines" here, and the two part
                 * company at `() => {}`: a no-op callback on a single line, rewritten to
                 * `function() {}` for no reading gain. In `isConstructor`'s own tests it cost more
                 * than noise, because an arrow has no `prototype` and a function expression does,
                 * so the fixture that exists to be non-constructible became constructible and the
                 * assertion flipped. The rule's name is the honest test, so measure the span.
                 */
                if(node.loc.start.line === node.loc.end.line) {
                    return;
                }

                // Check if already reported by CallExpression handler
                // (React hooks, addEventListener, etc.)
                if(node.parent && node.parent.type === AST_NODE_TYPES.CallExpression) {
                    if(node.parent.callee.type === AST_NODE_TYPES.MemberExpression) {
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
