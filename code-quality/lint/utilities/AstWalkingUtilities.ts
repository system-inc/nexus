/*
 * Helpers for walking the AST upward via the `.parent` chain — finding the
 * nearest enclosing function, deriving a name for an anonymous function from
 * its surrounding declaration, and checking whether a node is inside a
 * React component or custom hook.
 *
 * Also exports `mergeVisitors`, a small composer that lets a rule combine
 * multiple ESLint visitor maps (e.g., its own visitors plus those returned
 * by a factory like `createComponentTracker`) into a single visitor map.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Types
import type { TSESLint as TypeScriptEsLint, TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// Type — FunctionLikeNode
// The three function-ish AST node types ESLint rules typically care about.
export type FunctionLikeNodeType =
    | TypeScriptEsTree.FunctionDeclaration
    | TypeScriptEsTree.FunctionExpression
    | TypeScriptEsTree.ArrowFunctionExpression;

// Function — isNode
// True for an ESTree node, as opposed to a token list, a location or a
// primitive on one.
export function isNode(value: unknown): value is TypeScriptEsTree.Node {
    return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string';
}

// Function — childNodes
// The child nodes of a node, skipping the parent link and anything that is
// not a node.
export function childNodes(node: TypeScriptEsTree.Node): TypeScriptEsTree.Node[] {
    const children: TypeScriptEsTree.Node[] = [];
    for(const [key, value] of Object.entries(node)) {
        if(key === 'parent') continue;
        for(const child of Array.isArray(value) ? value : [value]) {
            if(isNode(child)) children.push(child);
        }
    }
    return children;
}

// Precompiled regular expressions
const hookNameRegex = /^use[A-Z]/;
const componentNameRegex = /^[A-Z]/;

// Function — findContainingFunction
// Walk `node.parent` upward looking for the nearest enclosing function.
// Returns null if no function ancestor exists (i.e., the node is at the
// program top level).
export function findContainingFunction(node: TypeScriptEsTree.Node): FunctionLikeNodeType | null {
    let ancestor: TypeScriptEsTree.Node | undefined = node.parent;
    while(ancestor) {
        if(
            ancestor.type === AST_NODE_TYPES.FunctionDeclaration ||
            ancestor.type === AST_NODE_TYPES.FunctionExpression ||
            ancestor.type === AST_NODE_TYPES.ArrowFunctionExpression
        ) {
            return ancestor;
        }
        ancestor = ancestor.parent;
    }
    return null;
}

/*
 * Function — getFunctionName
 * Derive a name for a function-like node. For FunctionDeclaration the name
 * comes from `node.id`. For FunctionExpression / ArrowFunctionExpression the
 * name comes from the surrounding VariableDeclarator, Property, or
 * AssignmentExpression. Returns null if no name can be derived.
 */
export function getFunctionName(node: FunctionLikeNodeType): string | null {
    if(node.type === AST_NODE_TYPES.FunctionDeclaration) {
        return node.id ? node.id.name : null;
    }

    // FunctionExpression / ArrowFunctionExpression — look at the parent.
    if(!node.parent) return null;

    if(node.parent.type === AST_NODE_TYPES.VariableDeclarator && node.parent.id.type === AST_NODE_TYPES.Identifier) {
        return node.parent.id.name;
    }

    if(node.parent.type === AST_NODE_TYPES.Property && !node.parent.computed) {
        if(node.parent.key.type === AST_NODE_TYPES.Identifier) return node.parent.key.name;
        if(node.parent.key.type === AST_NODE_TYPES.Literal && typeof node.parent.key.value === 'string')
            return node.parent.key.value;
    }

    if(node.parent.type === AST_NODE_TYPES.AssignmentExpression) {
        if(node.parent.left.type === AST_NODE_TYPES.Identifier) return node.parent.left.name;
        if(
            node.parent.left.type === AST_NODE_TYPES.MemberExpression &&
            !node.parent.left.computed &&
            node.parent.left.property.type === AST_NODE_TYPES.Identifier
        ) {
            return node.parent.left.property.name;
        }
    }

    if(node.type === AST_NODE_TYPES.FunctionExpression && node.id) {
        return node.id.name;
    }

    return null;
}

// Function — isInsideCustomHook
// Walk `node.parent` upward looking for an enclosing function whose name
// starts with `use` followed by an uppercase letter. Returns true if found.
export function isInsideCustomHook(node: TypeScriptEsTree.Node): boolean {
    let current: TypeScriptEsTree.Node = node;
    let containing = findContainingFunction(current);
    while(containing) {
        const name = getFunctionName(containing);
        if(name && hookNameRegex.test(name)) {
            return true;
        }
        current = containing;
        containing = findContainingFunction(current);
    }
    return false;
}

// Function — isInsideComponent
// Walk `node.parent` upward looking for an enclosing function whose name
// is PascalCase (treated as a React component). Returns true if found.
export function isInsideComponent(node: TypeScriptEsTree.Node): boolean {
    let current: TypeScriptEsTree.Node = node;
    let containing = findContainingFunction(current);
    while(containing) {
        const name = getFunctionName(containing);
        if(name && componentNameRegex.test(name) && !hookNameRegex.test(name)) {
            return true;
        }
        current = containing;
        containing = findContainingFunction(current);
    }
    return false;
}

// Type — VisitorCallback
// The shape of any single ESLint visitor callback. Kept as a permissive node
// argument because RuleListener uses a string-keyed catch-all internally.
type VisitorCallbackType = (node: TypeScriptEsTree.Node) => void;

/*
 * Function — mergeVisitors
 * Compose multiple ESLint visitor maps into a single one. When two maps
 * define the same selector key, both callbacks are invoked in the order the
 * maps were passed.
 *
 * Selector keys including `:exit` (e.g., `Program:exit`) are treated as
 * distinct keys from their entry counterparts — ESLint already routes them
 * independently — so ordering between entry and exit phases is preserved.
 * Within a single key, the merge order is left-to-right.
 */
export function mergeVisitors(...visitorMaps: TypeScriptEsLint.RuleListener[]): TypeScriptEsLint.RuleListener {
    const merged: Record<string, VisitorCallbackType> = {};
    const collected: Record<string, VisitorCallbackType[]> = {};

    for(const map of visitorMaps) {
        if(!map) continue;
        const record = map as Record<string, VisitorCallbackType | undefined>;
        for(const key of Object.keys(record)) {
            const callback = record[key];
            if(typeof callback !== 'function') continue;
            const list = collected[key] ?? [];
            list.push(callback);
            collected[key] = list;
        }
    }

    for(const key of Object.keys(collected)) {
        const callbacks = collected[key];
        if(!callbacks || callbacks.length === 0) continue;
        if(callbacks.length === 1) {
            const onlyCallback = callbacks[0];
            if(onlyCallback) {
                merged[key] = onlyCallback;
            }
            continue;
        }
        const callbacksCopy = callbacks.slice();
        merged[key] = function(node: TypeScriptEsTree.Node): void {
            for(const callback of callbacksCopy) {
                callback(node);
            }
        };
    }

    return merged as TypeScriptEsLint.RuleListener;
}
