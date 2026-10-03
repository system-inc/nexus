/*
 * Pure detection helpers for React-specific patterns: hook names, component
 * names, "is this function a component", and a recursive walker that decides
 * whether a function body contains JSX or React hook calls.
 *
 * These functions are intentionally cache-free — they are cheap and the
 * callers (ESLint rule visitors) already short-circuit on the first match.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Precompiled regular expressions
const hookNameRegex = /^use[A-Z]/;
const componentNameRegex = /^[A-Z][A-Za-z0-9]*$/;

// Function — isComponentName
// PascalCase, and not a hook (`use` followed by an uppercase letter).
export function isComponentName(name: string): boolean {
    if(!componentNameRegex.test(name)) {
        return false;
    }
    if(hookNameRegex.test(name)) {
        return false;
    }
    return true;
}

// Function — isHookName
// True if `name` looks like a React hook (`use` followed by an uppercase letter).
export function isHookName(name: string): boolean {
    return hookNameRegex.test(name);
}

// Type — Function-ish AST node
type FunctionLikeNodeType =
    | TypeScriptEsTree.FunctionDeclaration
    | TypeScriptEsTree.FunctionExpression
    | TypeScriptEsTree.ArrowFunctionExpression;

// Helper — returnArgumentLooksLikeJsx
// True if the given expression is JSX, a JSX fragment, or a ternary where
// either branch is JSX.
function returnArgumentLooksLikeJsx(expression: TypeScriptEsTree.Expression | null | undefined): boolean {
    if(!expression) {
        return false;
    }
    if(expression.type === AST_NODE_TYPES.JSXElement || expression.type === AST_NODE_TYPES.JSXFragment) {
        return true;
    }
    if(expression.type === AST_NODE_TYPES.ConditionalExpression) {
        if(
            expression.consequent.type === AST_NODE_TYPES.JSXElement ||
            expression.consequent.type === AST_NODE_TYPES.JSXFragment ||
            expression.alternate.type === AST_NODE_TYPES.JSXElement ||
            expression.alternate.type === AST_NODE_TYPES.JSXFragment
        ) {
            return true;
        }
    }
    return false;
}

/*
 * Function — isLikelyReactComponent
 * Heuristic check: does this function look like a React component?
 *
 * Returns true if:
 *   - the first parameter is an Identifier named `properties` or `props`, or
 *   - the function body contains a return statement whose argument is a JSX
 *     element / fragment, or a ternary where either branch is JSX.
 */
export function isLikelyReactComponent(node: FunctionLikeNodeType): boolean {
    // Check first parameter — `function MyThing(properties)` / `(props)`
    const firstParameter = node.params[0];
    if(
        firstParameter &&
        firstParameter.type === AST_NODE_TYPES.Identifier &&
        (firstParameter.name === 'properties' || firstParameter.name === 'props')
    ) {
        return true;
    }

    // Walk the body looking for a JSX-returning return statement.
    // Only block-bodied functions are inspected here; expression-bodied arrow
    // functions are handled below.
    if(node.body.type === AST_NODE_TYPES.BlockStatement) {
        for(const statement of node.body.body) {
            if(statement.type === AST_NODE_TYPES.ReturnStatement && returnArgumentLooksLikeJsx(statement.argument)) {
                return true;
            }
        }
        return false;
    }

    // Expression-bodied arrow function — the body itself is the return value.
    return returnArgumentLooksLikeJsx(node.body as TypeScriptEsTree.Expression);
}

/*
 * AST properties to traverse when searching for JSX or hook calls.
 *
 * `argument` carries `ReturnStatement.argument`, which is where a React component puts
 * almost all of its JSX. Without it the walk could see JSX in a variable initializer or a
 * bare hook statement but not in `return <div/>`, so the most ordinary component shape in
 * the codebase read as "not a component" and the rules built on this stayed silent.
 *
 * The key is shared with `AwaitExpression`, `SpreadElement`, `UnaryExpression`, and
 * `YieldExpression`, all of which hold an expression worth descending into for the same
 * reason, so widening here costs nothing and closes those gaps too.
 */
const traversableProperties: readonly string[] = [
    'argument',
    'arguments',
    'alternate',
    'body',
    'callee',
    'consequent',
    'declarations',
    'elements',
    'expression',
    'init',
    'properties',
];

/*
 * Function — callsHook
 * True if `node`'s subtree contains a call to a hook with the given name,
 * either directly (`useFoo(...)`) or namespaced on `React` (`React.useFoo(...)`).
 * Bounded by a WeakSet to break cycles and a depth limit of 20.
 *
 * Use cases:
 *   - "Is this component using `useImperativeHandle`?" — signals an imperative-
 *     handle component that doesn't fit the leaf-DOM-spread-passthrough mold.
 *   - "Does this body call `useEffect`?" — for rules that gate on side effects.
 */
export function callsHook(node: TypeScriptEsTree.Node, hookName: string): boolean {
    const visited = new WeakSet<object>();

    function traverse(currentNode: unknown, depth: number): boolean {
        if(depth > 20) return false;
        if(!currentNode || typeof currentNode !== 'object') return false;
        if(visited.has(currentNode as object)) return false;
        visited.add(currentNode as object);

        const typedNode = currentNode as TypeScriptEsTree.Node;

        if(typedNode.type === AST_NODE_TYPES.CallExpression) {
            // `useFoo(...)`
            if(typedNode.callee.type === AST_NODE_TYPES.Identifier && typedNode.callee.name === hookName) {
                return true;
            }
            // `React.useFoo(...)`
            if(
                typedNode.callee.type === AST_NODE_TYPES.MemberExpression &&
                !typedNode.callee.computed &&
                typedNode.callee.property.type === AST_NODE_TYPES.Identifier &&
                typedNode.callee.property.name === hookName
            ) {
                return true;
            }
        }

        const nodeRecord = currentNode as Record<string, unknown>;
        for(const key of traversableProperties) {
            const value = nodeRecord[key];
            if(value === undefined || value === null) continue;
            if(Array.isArray(value)) {
                for(const item of value) {
                    if(traverse(item, depth + 1)) return true;
                }
            }
            else if(typeof value === 'object') {
                if(traverse(value, depth + 1)) return true;
            }
        }

        return false;
    }

    return traverse(node, 0);
}

/*
 * Function — hasJsxOrReactHookCalls
 * Recursively walks an AST subtree looking for JSX, JSX fragments, or React
 * hook calls (either direct `useFoo(...)` or `React.useFoo(...)`).
 *
 * Uses a WeakSet to break cycles and a depth limit of 20 to bound work.
 */
export function hasJsxOrReactHookCalls(node: TypeScriptEsTree.Node): boolean {
    const visited = new WeakSet<object>();

    function traverse(currentNode: unknown, depth: number): boolean {
        if(depth > 20) {
            return false;
        }
        if(!currentNode || typeof currentNode !== 'object') {
            return false;
        }
        if(visited.has(currentNode as object)) {
            return false;
        }
        visited.add(currentNode as object);

        const typedNode = currentNode as TypeScriptEsTree.Node;

        // Direct JSX hits
        if(typedNode.type === AST_NODE_TYPES.JSXElement || typedNode.type === AST_NODE_TYPES.JSXFragment) {
            return true;
        }

        // React.useXxx(...)
        if(typedNode.type === AST_NODE_TYPES.CallExpression) {
            if(
                typedNode.callee.type === AST_NODE_TYPES.MemberExpression &&
                typedNode.callee.object.type === AST_NODE_TYPES.Identifier &&
                typedNode.callee.object.name === 'React' &&
                typedNode.callee.property.type === AST_NODE_TYPES.Identifier &&
                hookNameRegex.test(typedNode.callee.property.name)
            ) {
                return true;
            }
            // useXxx(...)
            if(typedNode.callee.type === AST_NODE_TYPES.Identifier && hookNameRegex.test(typedNode.callee.name)) {
                return true;
            }
        }

        // Walk a fixed list of properties to keep the traversal bounded.
        const nodeRecord = currentNode as Record<string, unknown>;
        for(const key of traversableProperties) {
            const value = nodeRecord[key];
            if(value === undefined || value === null) {
                continue;
            }
            if(Array.isArray(value)) {
                for(const item of value) {
                    if(traverse(item, depth + 1)) {
                        return true;
                    }
                }
            }
            else if(typeof value === 'object') {
                if(traverse(value, depth + 1)) {
                    return true;
                }
            }
        }

        return false;
    }

    return traverse(node, 0);
}
