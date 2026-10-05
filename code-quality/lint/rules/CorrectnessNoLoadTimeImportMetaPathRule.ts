/*
 * Correctness — No Load-Time Import Meta Path
 * Reports `import.meta.dirname` and `import.meta.filename` read while the module loads: in a top-level
 * statement, a module-scope initializer, a top-level call's arguments, a static class member, a
 * decorator, or a function invoked on the spot.
 *
 * Node defines both, and a Next server bundle does not. Turbopack hands the module a synthesized
 * `import.meta` with only `url` and `turbopackHot`, so both read undefined there. ahra's RunSuites.ts
 * joined `import.meta.dirname` at module scope; Next's server bundle reached it through the commit
 * command line interface, and `NodePath.join(undefined, ...)` threw while loading the instrumentation
 * hook, which took the dev server down at startup (ahra 36b7fe07). A read inside a function runs only
 * when called, so the repair is to resolve the path when it is needed.
 *
 * A bare `const directory = import.meta.dirname` is reported too: it does not throw at load, it becomes
 * undefined and throws later, wherever it is joined.
 *
 * One shape is exempt, exactly: the main-module guard, `import.meta.filename` compared for equality with
 * `process.argv[N]` or with a call taking it. In a bundle the comparison is against undefined and is
 * simply false, which is what the guard should say there.
 *
 * The twin of cohere's nexus/correctness-no-load-time-import-meta-path, decided the same way: the climb
 * from the read stops at the first construct that defers it, a function's body or parameter, or an
 * instance field's initializer (#ay7a8vx).
 *
 * No autofix. Moving a path into a function means choosing the function and updating every reader of
 * the constant, which one expression cannot decide.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { createLintRule } from '@nexus/code-quality/lint/utilities/CreateLintRule';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Rule
type MessageIdsType = 'loadTimeImportMetaPath';

// The property a member expression reads, when the syntax settles it
function accessedName(member: TypeScriptEsTree.MemberExpression): string | undefined {
    if(!member.computed) {
        return member.property.type === AST_NODE_TYPES.Identifier ? member.property.name : undefined;
    }
    if(member.property.type === AST_NODE_TYPES.Literal && typeof member.property.value === 'string') {
        return member.property.value;
    }
    if(member.property.type === AST_NODE_TYPES.TemplateLiteral && member.property.expressions.length === 0) {
        return member.property.quasis[0]?.value.cooked ?? undefined;
    }
    return undefined;
}

// Whether a node is `process.argv[N]`
function isProcessArgument(node: TypeScriptEsTree.Node): boolean {
    return (
        node.type === AST_NODE_TYPES.MemberExpression &&
        node.computed &&
        node.object.type === AST_NODE_TYPES.MemberExpression &&
        accessedName(node.object) === 'argv' &&
        node.object.object.type === AST_NODE_TYPES.Identifier &&
        node.object.object.name === 'process'
    );
}

// Whether `import.meta.filename` is one side of an equality with `process.argv[N]`, or a call taking it
function isMainModuleGuard(access: TypeScriptEsTree.MemberExpression): boolean {
    const comparison = access.parent;
    if(comparison.type !== AST_NODE_TYPES.BinaryExpression) {
        return false;
    }
    if(!['===', '!==', '==', '!='].includes(comparison.operator)) {
        return false;
    }
    const other = comparison.left === access ? comparison.right : comparison.left;
    if(isProcessArgument(other)) {
        return true;
    }
    return (
        other.type === AST_NODE_TYPES.CallExpression &&
        other.arguments.some(function(argument) {
            return isProcessArgument(argument);
        })
    );
}

// Whether child is the part of a function that runs when it is called: its body, or a parameter, whose
// default is evaluated per call
function isDeferredPart(
    functionNode:
        | TypeScriptEsTree.FunctionDeclaration
        | TypeScriptEsTree.FunctionExpression
        | TypeScriptEsTree.ArrowFunctionExpression,
    child: TypeScriptEsTree.Node,
): boolean {
    return child === functionNode.body || (functionNode.params as TypeScriptEsTree.Node[]).includes(child);
}

// Whether the read is evaluated while its module loads, by climbing to the first construct that defers it
function runsAtLoad(expression: TypeScriptEsTree.Node): boolean {
    let child: TypeScriptEsTree.Node = expression;
    let parent: TypeScriptEsTree.Node | undefined = expression.parent;
    while(parent) {
        if(parent.type === AST_NODE_TYPES.Decorator) {
            // A decorator runs when its class is defined, whatever it decorates, so the climb resumes at
            // that class and a method's body does not count as deferring a parameter's decorator
            while(
                parent.parent &&
                parent.parent.type !== AST_NODE_TYPES.ClassDeclaration &&
                parent.parent.type !== AST_NODE_TYPES.ClassExpression
            ) {
                parent = parent.parent;
            }
        }
        else if(parent.type === AST_NODE_TYPES.PropertyDefinition) {
            // An instance field's initializer runs at construction; a static one, and any field's
            // computed name, when the class is defined
            if(!parent.static && child === parent.value) {
                return false;
            }
        }
        else if(parent.type === AST_NODE_TYPES.FunctionDeclaration) {
            if(isDeferredPart(parent, child)) {
                return false;
            }
        }
        else if(
            parent.type === AST_NODE_TYPES.FunctionExpression ||
            parent.type === AST_NODE_TYPES.ArrowFunctionExpression
        ) {
            // A function invoked on the spot runs wherever its call does
            const invokedOnTheSpot =
                parent.parent.type === AST_NODE_TYPES.CallExpression && parent.parent.callee === parent;
            if(isDeferredPart(parent, child) && !invokedOnTheSpot) {
                return false;
            }
        }
        child = parent;
        parent = parent.parent;
    }
    return true;
}

export default createLintRule<[], MessageIdsType>({
    name: 'correctness-no-load-time-import-meta-path',
    meta: {
        type: 'problem',
        docs: {
            description:
                'Disallow reading `import.meta.dirname` or `import.meta.filename` while the module loads, where a Next server bundle leaves them undefined.',
        },
        messages: {
            loadTimeImportMetaPath:
                'import.meta.{{name}} is read while the module loads. A Next server bundle defines neither import.meta.dirname nor import.meta.filename, so there it is undefined, and a path joined from it throws at startup and takes the server down with it. Resolve the path inside a function, so it is read when called.',
        },
        schema: [],
    },
    defaultOptions: [],
    create(context) {
        return {
            MetaProperty(node: TypeScriptEsTree.MetaProperty) {
                // The cheap structural gate first: `import.meta`, read for one of the two names
                if(node.meta.name !== 'import' || node.property.name !== 'meta') {
                    return;
                }
                const access = node.parent;
                if(access.type !== AST_NODE_TYPES.MemberExpression || access.object !== node) {
                    return;
                }
                const name = accessedName(access);
                if(name !== 'dirname' && name !== 'filename') {
                    return;
                }
                if(name === 'filename' && isMainModuleGuard(access)) {
                    return;
                }
                if(!runsAtLoad(access)) {
                    return;
                }
                context.report({ node: access, messageId: 'loadTimeImportMetaPath', data: { name } });
            },
        };
    },
});
