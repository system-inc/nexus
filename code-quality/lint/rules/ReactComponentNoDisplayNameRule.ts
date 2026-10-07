/*
 * React — Component No displayName Assignment
 * Disallow manually assigning `Component.displayName = 'Component'`. Plain
 * function components already carry their function name, which DevTools picks
 * up automatically. The one legitimate need is when a component is wrapped in
 * `React.memo` (or similar) and the resulting object is anonymous — the
 * assignment immediately following such a wrapper is allowed.
 *
 * Only a component's displayName. `displayName` is also an ordinary field name:
 * an organization, a user, a calendar event all have one, and matching the
 * property name alone reported every one of those (all 17 findings in
 * api-phi-health were domain fields in plain services, #qpms5xz). So the
 * target has to be a component this file declares at its top level: a
 * capitalized function isLikelyReactComponent accepts, a capitalized class or
 * binding extending a React component base, or a memo or forwardRef result.
 * The cohere twin decides the same way (cohere d0107db).
 *
 * The set is gathered from the whole file the first time an assignment needs
 * it, because a function declaration hoists: `Field.displayName = 'Field'`
 * above `function Field()` still names a component. A component the file does
 * not declare (imported, a parameter, an object member, another factory's
 * result) is a missed finding rather than a guess, the right polarity here: a
 * miss costs a redundant line, a false finding asks someone to delete a field
 * their data needs.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule.ts';
import { isReactMethodCall } from '@nexus/code-quality/lint/utilities/MemberExpressionUtilities.ts';
import { isLikelyReactComponent } from '@nexus/code-quality/lint/utilities/ReactDetectionUtilities.ts';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'noDisplayNameAssignment';

// Wrappers whose return value is anonymous and so legitimately need a manual
// displayName to surface in DevTools.
const wrappersThatProduceAnonymousComponents = new Set(['memo', 'forwardRef']);

// The base classes a class component extends, bare or on `React`
const reactComponentBaseClasses = new Set(['Component', 'PureComponent']);

// A component's name starts with an uppercase letter, as cohere's IsLikelyComponentName reads it
const componentNameRegex = /^\p{Lu}/u;

function isAnonymousComponentWrapperName(name: string): boolean {
    return wrappersThatProduceAnonymousComponents.has(name);
}

function isWrappedAnonymousComponentInitializer(initializer: TypeScriptEsTree.Expression | null | undefined): boolean {
    if(!initializer || initializer.type !== AST_NODE_TYPES.CallExpression) return false;
    if(initializer.callee.type === AST_NODE_TYPES.Identifier)
        return isAnonymousComponentWrapperName(initializer.callee.name);
    if(initializer.callee.type === AST_NODE_TYPES.MemberExpression)
        return isReactMethodCall(initializer.callee, isAnonymousComponentWrapperName);
    return false;
}

function isComponentBaseClassName(name: string): boolean {
    return reactComponentBaseClasses.has(name);
}

// A class extending `Component` or `PureComponent`, bare or on `React` (`Foo.Component` is somebody else's class)
function isComponentClass(node: TypeScriptEsTree.ClassDeclaration | TypeScriptEsTree.ClassExpression): boolean {
    if(!node.superClass) return false;
    if(node.superClass.type === AST_NODE_TYPES.Identifier) return isComponentBaseClassName(node.superClass.name);
    if(node.superClass.type === AST_NODE_TYPES.MemberExpression)
        return isReactMethodCall(node.superClass, isComponentBaseClassName);
    return false;
}

// Whether a binding's initializer makes it a component: a component function, a component class, or a memo or forwardRef result
function isComponentInitializer(initializer: TypeScriptEsTree.Expression): boolean {
    if(
        initializer.type === AST_NODE_TYPES.FunctionExpression ||
        initializer.type === AST_NODE_TYPES.ArrowFunctionExpression
    ) {
        return isLikelyReactComponent(initializer);
    }
    if(initializer.type === AST_NODE_TYPES.ClassExpression) {
        return isComponentClass(initializer);
    }
    return isWrappedAnonymousComponentInitializer(initializer);
}

// The names of the components a file declares at its top level
function componentsDeclaredAtTopLevel(program: TypeScriptEsTree.Program): Set<string> {
    const names = new Set<string>();
    function record(name: string): void {
        if(componentNameRegex.test(name)) {
            names.add(name);
        }
    }
    for(const topLevelStatement of program.body) {
        // ESTree wraps an exported declaration (`export function Card`) in an export node, where the
        // TypeScript tree cohere walks keeps the declaration itself, so unwrap it to read the same thing
        const statement =
            (topLevelStatement.type === AST_NODE_TYPES.ExportNamedDeclaration ||
                topLevelStatement.type === AST_NODE_TYPES.ExportDefaultDeclaration) &&
            topLevelStatement.declaration
                ? topLevelStatement.declaration
                : topLevelStatement;
        if(statement.type === AST_NODE_TYPES.FunctionDeclaration) {
            if(statement.id && isLikelyReactComponent(statement)) {
                record(statement.id.name);
            }
        }
        else if(statement.type === AST_NODE_TYPES.ClassDeclaration) {
            if(statement.id && isComponentClass(statement)) {
                record(statement.id.name);
            }
        }
        else if(statement.type === AST_NODE_TYPES.VariableDeclaration) {
            for(const declarator of statement.declarations) {
                if(
                    declarator.id.type === AST_NODE_TYPES.Identifier &&
                    declarator.init &&
                    isComponentInitializer(declarator.init)
                ) {
                    record(declarator.id.name);
                }
            }
        }
    }
    return names;
}

export default createLintRule<[], MessageIdsType>({
    name: 'react-component-no-display-name',
    meta: {
        type: 'problem',
        docs: {
            description:
                'Disallow manual Component.displayName assignment — function components carry their name automatically. Allowed only after React.memo / forwardRef wrappers.',
        },
        messages: {
            noDisplayNameAssignment:
                'Do not assign `displayName` manually. Plain function components already expose the function name. The only legitimate use is after a wrapper that produces an anonymous component (React.memo).',
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        // Track variable declarations whose initializer is an anonymous
        // wrapper call (`React.memo(...)`, `memo(...)`). A subsequent
        // `Component.displayName = '...'` assignment for that variable is
        // allowed; everything else that names a component is reported.
        const variablesWrappedAsAnonymous = new Set<string>();

        // Undefined until the first displayName assignment asks for it
        let componentNames: Set<string> | undefined;

        return {
            VariableDeclarator(node) {
                if(node.id.type !== AST_NODE_TYPES.Identifier) {
                    return;
                }
                if(isWrappedAnonymousComponentInitializer(node.init)) {
                    variablesWrappedAsAnonymous.add(node.id.name);
                }
            },

            AssignmentExpression(node) {
                if(node.operator !== '=') {
                    return;
                }
                if(
                    node.left.type !== AST_NODE_TYPES.MemberExpression ||
                    node.left.computed ||
                    node.left.property.type !== AST_NODE_TYPES.Identifier ||
                    node.left.property.name !== 'displayName'
                ) {
                    return;
                }
                // Only a plain identifier can name a component this file declares, and one initialized
                // from a wrapper that produces an anonymous component (memo / forwardRef) is allowed
                if(
                    node.left.object.type !== AST_NODE_TYPES.Identifier ||
                    variablesWrappedAsAnonymous.has(node.left.object.name)
                ) {
                    return;
                }
                componentNames ??= componentsDeclaredAtTopLevel(context.sourceCode.ast);
                if(!componentNames.has(node.left.object.name)) {
                    return;
                }
                context.report({
                    node,
                    messageId: 'noDisplayNameAssignment',
                });
            },
        };
    },
});
