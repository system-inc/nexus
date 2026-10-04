/*
 * Consistency — No Property Alias
 * Disallow `const x = obj.x` declarations that exist purely to rename a
 * property of another object onto a shorter, less-anchored local. The reach
 * form (`obj.x`) is self-anchoring — a reader can see where the value came
 * from without scrolling. The alias form forces them to chase the source.
 *
 * Escape hatch: if the local is read inside a hook dependency array
 * (`React.useEffect(..., [x])`), the alias is allowed. Member expressions in
 * dep arrays interact poorly with `react-hooks/exhaustive-deps` and can cause
 * referential thrash, so capturing the value into a stable local is the
 * canonical workaround.
 *
 * Scoped to function bodies — module-scope re-export-style consts are
 * out of scope. Type-level aliasing is a different concern.
 *
 * Two more shapes are not aliases (#nd52037), decided the same way in
 * cohere's nexus/consistency-no-property-alias:
 * - A binding written again after its declaration. `let label = options.label`
 *   that a branch overrides is a default, and the reach could not stand in.
 * - A snapshot taken before its source is written. `const httpServer =
 *   this.httpServer`, then `this.httpServer = undefined`, then a read of the
 *   local: a reach there would read undefined. Any link of the source chain
 *   (the property, an object above it, or the root binding) assigned, updated
 *   or deleted after the declaration and before the local's last read counts.
 *
 * Four more are locals the function makes, which Reach Over Alias allows
 * (#r28b8he, ruled on api's report for #zh8mpvp), decided the same way in
 * cohere. Three need type information; without it the rule reports.
 * - A cast in the chain, `(error as RpcError).cause`: a narrowed binding.
 * - A getter in the chain, `account.email` over `get email()`: a reach
 *   re-runs it at every read.
 * - A narrowing a closure would lose: the local is read in a nested function
 *   and a property link's type at the declaration is not its declared type,
 *   or the read's type there is not the local's declared type, a narrowing
 *   of the local after its declaration that a closure keeps (#55sfn9q).
 * - An annotation that does work: the local's annotated type differs from its
 *   initializer's, as `unknown` over `any` or a `readonly` view does.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';
import * as TypeScript from 'typescript';

// Dependencies - Nexus
import { childNodes, findContainingFunction } from '@nexus/code-quality/lint/utilities/AstWalkingUtilities';
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';
import { isHookName } from '@nexus/code-quality/lint/utilities/ReactDetectionUtilities';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLint, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'noPropertyAlias';

/*
 * True if the chain of objects under a MemberExpression contains any
 * CallExpression — i.e. the value being captured is the result of computed
 * work (`foo().bar`, `Intl.DateTimeFormat().resolvedOptions().timeZone`),
 * not a pure property reach. Capturing computed results into a local is
 * caching, not aliasing.
 */
function chainContainsCall(memberExpression: TypeScriptEsTree.MemberExpression): boolean {
    let current: TypeScriptEsTree.Expression | TypeScriptEsTree.Super | TypeScriptEsTree.PrivateIdentifier =
        memberExpression.object;
    while(current) {
        if(current.type === AST_NODE_TYPES.CallExpression) return true;
        if(current.type !== AST_NODE_TYPES.MemberExpression) return false;
        current = current.object;
    }
    return false;
}

// What a node writes, for an assignment of any operator, an update, or a
// `delete`, and null for anything else.
function writeTarget(node: TypeScriptEsTree.Node): TypeScriptEsTree.Node | null {
    if(node.type === AST_NODE_TYPES.AssignmentExpression) return node.left;
    if(node.type === AST_NODE_TYPES.UpdateExpression) return node.argument;
    if(node.type === AST_NODE_TYPES.UnaryExpression && node.operator === 'delete') return node.argument;
    return null;
}

// Sees through what does not change which value an expression reaches: a
// non-null assertion and a type assertion. ESTree has no parentheses node.
function unwrapReach(node: TypeScriptEsTree.Node): TypeScriptEsTree.Node {
    let current = node;
    while(
        current.type === AST_NODE_TYPES.TSNonNullExpression ||
        current.type === AST_NODE_TYPES.TSAsExpression ||
        current.type === AST_NODE_TYPES.TSSatisfiesExpression ||
        current.type === AST_NODE_TYPES.TSTypeAssertion
    ) {
        current = current.expression;
    }
    return current;
}

// True if two expressions name the same place by spelling: the same
// identifier, `this`, or the same property of the same reach.
function isSameReach(firstNode: TypeScriptEsTree.Node, secondNode: TypeScriptEsTree.Node): boolean {
    const first = unwrapReach(firstNode);
    const second = unwrapReach(secondNode);
    if(first.type === AST_NODE_TYPES.Identifier && second.type === AST_NODE_TYPES.Identifier) {
        return first.name === second.name;
    }
    if(first.type === AST_NODE_TYPES.ThisExpression && second.type === AST_NODE_TYPES.ThisExpression) return true;
    if(first.type === AST_NODE_TYPES.MemberExpression && second.type === AST_NODE_TYPES.MemberExpression) {
        return (
            !first.computed &&
            !second.computed &&
            first.property.type === AST_NODE_TYPES.Identifier &&
            second.property.type === AST_NODE_TYPES.Identifier &&
            first.property.name === second.property.name &&
            isSameReach(first.object, second.object)
        );
    }
    return false;
}

// True if a link of the reach the local was taken from is written after the
// declaration and before the local's last read.
function isSnapshotTakenBeforeItsSourceIsWritten(
    containingFunction: TypeScriptEsTree.Node,
    declarator: TypeScriptEsTree.VariableDeclarator,
    memberExpression: TypeScriptEsTree.MemberExpression,
    lastReadEnd: number,
): boolean {
    // The reach itself and every object above it, down to the root.
    const links: TypeScriptEsTree.Node[] = [];
    let link: TypeScriptEsTree.Node | null = memberExpression;
    while(link) {
        const unwrapped = unwrapReach(link);
        links.push(unwrapped);
        link = unwrapped.type === AST_NODE_TYPES.MemberExpression ? unwrapped.object : null;
    }

    const pending: TypeScriptEsTree.Node[] = [containingFunction];
    for(let node = pending.pop(); node; node = pending.pop()) {
        const target = writeTarget(node);
        if(target && node.range[0] >= declarator.range[1] && node.range[1] <= lastReadEnd) {
            if(
                links.some(function(chainLink) {
                    return isSameReach(target, chainLink);
                })
            ) {
                return true;
            }
        }
        pending.push(...childNodes(node));
    }
    return false;
}

// True if the object side of a reach casts, at any depth:
// `(error as RpcError).cause`, `(<Shape>value).inner.size`.
function chainContainsTypeAssertion(expression: TypeScriptEsTree.Node): boolean {
    let current: TypeScriptEsTree.Node | null = expression;
    while(current) {
        if(current.type === AST_NODE_TYPES.TSAsExpression || current.type === AST_NODE_TYPES.TSTypeAssertion) {
            return true;
        }
        if(current.type === AST_NODE_TYPES.MemberExpression) current = current.object;
        else if(current.type === AST_NODE_TYPES.TSNonNullExpression) current = current.expression;
        else current = null;
    }
    return false;
}

// The reach and every non-computed property access above it, through what
// does not change the value reached.
function propertyLinks(memberExpression: TypeScriptEsTree.MemberExpression): TypeScriptEsTree.MemberExpression[] {
    const links: TypeScriptEsTree.MemberExpression[] = [];
    let current: TypeScriptEsTree.Node = unwrapReach(memberExpression);
    while(current.type === AST_NODE_TYPES.MemberExpression && !current.computed) {
        links.push(current);
        current = unwrapReach(current.object);
    }
    return links;
}

// True if `identifier` sits inside an ArrayExpression that is the second
// argument of a hook CallExpression (e.g. `useEffect(fn, [x])`,
// `React.useMemo(fn, [x])`). The literal that names a hook is matched
// against the `useFoo` shape — same rule the React hooks plugin uses.
function isInsideHookDependencyArray(
    identifier: TypeScriptEsTree.Identifier | TypeScriptEsTree.JSXIdentifier,
): boolean {
    let current: TypeScriptEsTree.Node | undefined = identifier.parent;
    while(current) {
        if(current.type === AST_NODE_TYPES.ArrayExpression) {
            const arrayParent = current.parent;
            if(arrayParent && arrayParent.type === AST_NODE_TYPES.CallExpression) {
                // Must be the second argument (index 1) of the call.
                const argumentIndex = arrayParent.arguments.indexOf(current);
                if(argumentIndex >= 1) {
                    // useFoo(...)
                    if(arrayParent.callee.type === AST_NODE_TYPES.Identifier && isHookName(arrayParent.callee.name)) {
                        return true;
                    }
                    // React.useFoo(...)
                    if(
                        arrayParent.callee.type === AST_NODE_TYPES.MemberExpression &&
                        !arrayParent.callee.computed &&
                        arrayParent.callee.property.type === AST_NODE_TYPES.Identifier &&
                        isHookName(arrayParent.callee.property.name)
                    ) {
                        return true;
                    }
                }
            }
            return false;
        }
        // Stop if we exit the immediate expression neighborhood — dep arrays
        // are direct, not nested behind function calls or other constructs.
        if(
            current.type === AST_NODE_TYPES.FunctionDeclaration ||
            current.type === AST_NODE_TYPES.FunctionExpression ||
            current.type === AST_NODE_TYPES.ArrowFunctionExpression ||
            current.type === AST_NODE_TYPES.BlockStatement
        ) {
            return false;
        }
        current = current.parent;
    }
    return false;
}

export default createLintRule<[], MessageIdsType>({
    name: 'consistency-no-property-alias',
    meta: {
        type: 'suggestion',
        docs: {
            description:
                'Disallow pure-alias `const` declarations that just rename a property of another object. Reach over alias.',
        },
        messages: {
            noPropertyAlias:
                'Identifier "{{name}}" is a pure alias for `{{source}}.{{name}}`. Reach for the property directly — naked locals should mean "this scope created it." (Allowed only when the local is read inside a hook dependency array.)',
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        // Type information, when the program has it. The getter, narrowing and
        // annotation exemptions need it, and without it the rule reports.
        const parserServices = ESLintUtils.getParserServices(context, true);
        const checker = parserServices.program?.getTypeChecker();

        // The property symbol a member access reads, when the checker knows it.
        function linkSymbol(link: TypeScriptEsTree.MemberExpression): TypeScript.Symbol | undefined {
            const typeScriptNode = parserServices.esTreeNodeToTSNodeMap.get(link);
            if(!checker || !TypeScript.isPropertyAccessExpression(typeScriptNode)) return undefined;
            return checker.getSymbolAtLocation(typeScriptNode.name);
        }

        // True if a property link of the reach resolves to a get accessor.
        function chainReadsAGetter(memberExpression: TypeScriptEsTree.MemberExpression): boolean {
            return propertyLinks(memberExpression).some(function(link) {
                const symbol = linkSymbol(link);
                if(!symbol) return false;
                if((symbol.flags & TypeScript.SymbolFlags.GetAccessor) !== 0) return true;
                return (symbol.declarations ?? []).some(function(declaration) {
                    return TypeScript.isGetAccessorDeclaration(declaration);
                });
            });
        }

        // True if a property link of the reach has a type at the declaration
        // other than its declared type, a narrowing a closure would not see.
        function chainIsNarrowed(memberExpression: TypeScriptEsTree.MemberExpression): boolean {
            return propertyLinks(memberExpression).some(function(link) {
                const symbol = linkSymbol(link);
                if(!checker || !symbol) return false;
                const typeScriptNode = parserServices.esTreeNodeToTSNodeMap.get(link);
                return checker.getTypeOfSymbol(symbol) !== checker.getTypeAtLocation(typeScriptNode);
            });
        }

        // True if the local is read in a nested function at a type other than its
        // declared one: a narrowing of the local a closure keeps and a reach of the
        // property path inside that closure would lose.
        function isNarrowedWhereAClosureReadsIt(
            variable: TypeScriptEsLint.Scope.Variable,
            declarator: TypeScriptEsTree.VariableDeclarator,
            containingFunction: TypeScriptEsTree.Node,
        ): boolean {
            if(!checker) return false;
            const symbol = checker.getSymbolAtLocation(parserServices.esTreeNodeToTSNodeMap.get(declarator.id));
            if(!symbol) return false;
            const declared = checker.getTypeOfSymbol(symbol);
            return variable.references.some(function(reference) {
                return (
                    reference.isRead() &&
                    reference.identifier !== declarator.id &&
                    findContainingFunction(reference.identifier) !== containingFunction &&
                    checker.getTypeAtLocation(parserServices.esTreeNodeToTSNodeMap.get(reference.identifier)) !==
                        declared
                );
            });
        }

        // True if the local's annotated type differs from its initializer's.
        function annotationDoesWork(declarator: TypeScriptEsTree.VariableDeclarator): boolean {
            const typeScriptNode = parserServices.esTreeNodeToTSNodeMap.get(declarator);
            if(!checker || !typeScriptNode.type || !typeScriptNode.initializer) return false;
            return (
                checker.getTypeFromTypeNode(typeScriptNode.type) !==
                checker.getTypeAtLocation(typeScriptNode.initializer)
            );
        }

        return {
            VariableDeclarator(node) {
                // const X = ...
                if(node.id.type !== AST_NODE_TYPES.Identifier) return;
                const localName = node.id.name;

                // ... = a.b   (skip computed `a[b]` — index access carries
                // intent we don't want to second-guess).
                if(!node.init || node.init.type !== AST_NODE_TYPES.MemberExpression) return;
                const memberExpression = node.init;
                if(memberExpression.computed) return;
                if(memberExpression.property.type !== AST_NODE_TYPES.Identifier) return;
                if(memberExpression.property.name !== localName) return;

                // Skip when the object chain contains a call — the local
                // is caching computed work, not aliasing a property reach.
                if(chainContainsCall(memberExpression)) return;

                // A cast in the chain makes a narrowed binding.
                if(chainContainsTypeAssertion(memberExpression.object)) return;

                // A getter in the chain computes, and a reach would re-run it.
                if(chainReadsAGetter(memberExpression)) return;

                // An annotation that gives the local another type does work.
                if(annotationDoesWork(node)) return;

                // Only flag inside function bodies — module-scope re-export
                // patterns (`const Foo = Bar.Foo`) are out of scope.
                const containingFunction = findContainingFunction(node);
                if(!containingFunction) return;

                // Escape hatch: if the local is read inside a hook dep array
                // anywhere in the enclosing function, allow the alias.
                if(context.sourceCode.scopeManager) {
                    const variable = context.sourceCode.scopeManager
                        .getDeclaredVariables(node)
                        .find(function(declaredVariable) {
                            return declaredVariable.name === localName;
                        });
                    if(variable) {
                        const usedInDependencyArray = variable.references.some(function(reference) {
                            return (
                                reference.identifier !== node.id && isInsideHookDependencyArray(reference.identifier)
                            );
                        });
                        if(usedInDependencyArray) return;

                        // A binding written again after its declaration is a
                        // default that something overrides, not an alias.
                        const writtenAgain = variable.references.some(function(reference) {
                            return reference.isWrite() && reference.identifier !== node.id;
                        });
                        if(writtenAgain) return;

                        // A snapshot taken before its source is written holds a
                        // value a reach at the read would no longer see.
                        let lastReadEnd = -1;
                        for(const reference of variable.references) {
                            if(reference.isRead() && reference.identifier.range[1] > lastReadEnd) {
                                lastReadEnd = reference.identifier.range[1];
                            }
                        }
                        if(
                            lastReadEnd >= 0 &&
                            isSnapshotTakenBeforeItsSourceIsWritten(
                                containingFunction,
                                node,
                                memberExpression,
                                lastReadEnd,
                            )
                        ) {
                            return;
                        }

                        // A narrowing the local keeps and a closure reading the
                        // property path would lose.
                        const readInsideANestedFunction = variable.references.some(function(reference) {
                            return (
                                reference.isRead() &&
                                reference.identifier !== node.id &&
                                findContainingFunction(reference.identifier) !== containingFunction
                            );
                        });
                        if(readInsideANestedFunction && chainIsNarrowed(memberExpression)) return;
                        if(isNarrowedWhereAClosureReadsIt(variable, node, containingFunction)) return;
                    }
                }

                const sourceText = context.sourceCode.getText(memberExpression.object);

                context.report({
                    node,
                    messageId: 'noPropertyAlias',
                    data: { name: localName, source: sourceText },
                });
            },
        };
    },
});
