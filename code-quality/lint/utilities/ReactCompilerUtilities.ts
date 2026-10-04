/*
 * Which functions React Compiler compiles, asked of an ESTree node exactly as cohere asks it.
 *
 * A port of cohere's `internal/lint/ecmascript/react/compiled.go`, whose doc comments carry the
 * measurements against React's own driver that each condition below rests on. cohere uses it to keep
 * `logical-assignment-operators` and prefer-nullish-coalescing's `if` check silent inside a compiled
 * function, because the compiler refuses the `??=` and `||=` they would suggest (babel-plugin-react-compiler
 * 1.0.0, `Handle ??= operators in AssignmentExpression`) and the whole function goes uncompiled. An ESLint
 * twin carrying that ruling has to draw the same line, so the predicate is ported rather than rebuilt from
 * ReactDetectionUtilities, whose name tests answer differently: they accept a non-ASCII capital and
 * refuse a digit after `use`, where the compiler does the opposite.
 *
 * Where the two trees differ, the port follows the source text rather than the node kinds. Babel and
 * typescript-estree drop a redundant parenthesis, so there is no parenthesis arm; an `export` is a
 * wrapper node here and a modifier there, so the export declarations are transparent.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Nexus
import { childNodes } from '@nexus/code-quality/lint/utilities/AstWalkingUtilities';
import type { FunctionLikeNodeType } from '@nexus/code-quality/lint/utilities/AstWalkingUtilities';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

// True for the three function kinds the compiler's evidence walk declines to descend through
function isFunctionNode(node: TypeScriptEsTree.Node): node is FunctionLikeNodeType {
    return (
        node.type === AST_NODE_TYPES.FunctionDeclaration ||
        node.type === AST_NODE_TYPES.FunctionExpression ||
        node.type === AST_NODE_TYPES.ArrowFunctionExpression
    );
}

// React's `/^[A-Z]/`, ASCII only, so `Émile` is not a component name
export function isCompilerComponentName(name: string): boolean {
    return /^[A-Z]/u.test(name);
}

// React's `/^use[A-Z0-9]/`, so `use2Things` is a hook name and bare `use` is not
export function isCompilerHookName(name: string): boolean {
    return /^use[A-Z0-9]/u.test(name);
}

// The name React infers for a function: a declaration's own, or the variable it initializes
function inferredFunctionName(node: FunctionLikeNodeType): string | undefined {
    if(node.type === AST_NODE_TYPES.FunctionDeclaration) return node.id?.name;
    if(
        node.parent.type !== AST_NODE_TYPES.VariableDeclarator ||
        node.parent.init !== node ||
        node.parent.id.type !== AST_NODE_TYPES.Identifier
    ) {
        return undefined;
    }
    return node.parent.id.name;
}

// True for a function whose name claims to be a component or a hook, with no evidence asked for
function hasComponentOrHookName(node: FunctionLikeNodeType): boolean {
    const name = inferredFunctionName(node);
    return name !== undefined && (isCompilerComponentName(name) || isCompilerHookName(name));
}

// A callee the compiler reads as a hook: a hook-named identifier, or a hook-named property of a
// capitalized namespace, as `React.useState`
function isCompilerHookCallee(callee: TypeScriptEsTree.Node): boolean {
    if(callee.type === AST_NODE_TYPES.Identifier) return isCompilerHookName(callee.name);
    return (
        callee.type === AST_NODE_TYPES.MemberExpression &&
        !callee.computed &&
        callee.property.type === AST_NODE_TYPES.Identifier &&
        isCompilerHookName(callee.property.name) &&
        callee.object.type === AST_NODE_TYPES.Identifier &&
        isCompilerComponentName(callee.object.name)
    );
}

// True when a function's own body writes JSX or calls a hook, not counting what nested functions do
function callsHooksOrCreatesJsx(node: FunctionLikeNodeType): boolean {
    function walk(current: TypeScriptEsTree.Node): boolean {
        if(current.type.startsWith('JSX')) return true;
        if(current.type === AST_NODE_TYPES.CallExpression && isCompilerHookCallee(current.callee)) return true;
        if(isFunctionNode(current)) return false;
        return childNodes(current).some(walk);
    }
    // A block body's statements are walked; an expression body is itself the thing to judge
    if(node.body.type === AST_NODE_TYPES.BlockStatement) return childNodes(node.body).some(walk);
    return walk(node.body);
}

const primitiveAnnotationTypes = new Set<string>([
    AST_NODE_TYPES.TSArrayType,
    AST_NODE_TYPES.TSBigIntKeyword,
    AST_NODE_TYPES.TSBooleanKeyword,
    AST_NODE_TYPES.TSConstructorType,
    AST_NODE_TYPES.TSFunctionType,
    AST_NODE_TYPES.TSLiteralType,
    // TypeScript's own tree spells `null` as a literal type, which the set above is written against
    AST_NODE_TYPES.TSNullKeyword,
    AST_NODE_TYPES.TSNeverKeyword,
    AST_NODE_TYPES.TSNumberKeyword,
    AST_NODE_TYPES.TSStringKeyword,
    AST_NODE_TYPES.TSSymbolKeyword,
    AST_NODE_TYPES.TSTupleType,
]);

// A parameter's binding, read through a default value
function parameterBinding(parameter: TypeScriptEsTree.Parameter): TypeScriptEsTree.Node {
    return parameter.type === AST_NODE_TYPES.AssignmentPattern ? parameter.left : parameter;
}

// React's `isValidPropsAnnotation` inverted: the parameter is annotated as a primitive
function hasPrimitiveTypeAnnotation(parameter: TypeScriptEsTree.Parameter): boolean {
    const binding = parameterBinding(parameter);
    if(
        binding.type !== AST_NODE_TYPES.Identifier &&
        binding.type !== AST_NODE_TYPES.ObjectPattern &&
        binding.type !== AST_NODE_TYPES.ArrayPattern
    ) {
        return false;
    }
    if(binding.typeAnnotation === undefined) return false;
    return primitiveAnnotationTypes.has(binding.typeAnnotation.typeAnnotation.type);
}

// React's `isValidComponentParams`: none, props, or props and a ref whose name says so
function hasComponentShapedParameters(node: FunctionLikeNodeType): boolean {
    const [first, second, ...rest] = node.params;
    if(first === undefined) return true;
    if(rest.length > 0) return false;
    if(first.type === AST_NODE_TYPES.RestElement || hasPrimitiveTypeAnnotation(first)) return false;
    if(second === undefined) return true;
    const secondBinding = parameterBinding(second);
    return (
        secondBinding.type === AST_NODE_TYPES.Identifier &&
        (secondBinding.name.includes('ref') || secondBinding.name.includes('Ref'))
    );
}

// React's `getComponentOrHookLike`: a hook name with evidence, or a component name with evidence and
// a component's parameters
function isComponentOrHookLike(node: FunctionLikeNodeType): boolean {
    const name = inferredFunctionName(node);
    if(name === undefined) return false;
    if(isCompilerHookName(name)) return callsHooksOrCreatesJsx(node);
    if(!isCompilerComponentName(name)) return false;
    return callsHooksOrCreatesJsx(node) && hasComponentShapedParameters(node);
}

// How a binding or an export is written down, none of which moves a function into a nested scope
const transparentWrapperTypes = new Set<string>([
    AST_NODE_TYPES.VariableDeclarator,
    AST_NODE_TYPES.VariableDeclaration,
    AST_NODE_TYPES.ExportNamedDeclaration,
    AST_NODE_TYPES.ExportDefaultDeclaration,
]);

/*
 * True when the traversal picking compilation roots can reach this function: every step out to the
 * program is a binding or export wrapper, a function body, or a function whose name claims a component
 * or a hook. Anything else, a bare block, a class, an object, a call argument, stops it
 */
function isReachableRootPosition(node: FunctionLikeNodeType): boolean {
    for(let current = node.parent; current !== undefined; current = current.parent) {
        if(current.type === AST_NODE_TYPES.Program) return true;
        if(transparentWrapperTypes.has(current.type)) continue;
        if(isFunctionNode(current)) {
            if(!hasComponentOrHookName(current)) return false;
            continue;
        }
        // A function's body is transparent; a bare block, an `if` body or a loop body is not
        if(current.type === AST_NODE_TYPES.BlockStatement && isFunctionNode(current.parent)) continue;
        return false;
    }
    return false;
}

// True when a node sits inside a function React Compiler compiles, cohere's IsInsideComponentOrHook
export function isInsideComponentOrHook(node: TypeScriptEsTree.Node): boolean {
    // Stopped at the program, whose parent ESLint sets to null
    for(
        let current = node.parent;
        current !== undefined && current.type !== AST_NODE_TYPES.Program;
        current = current.parent
    ) {
        if(isFunctionNode(current) && isComponentOrHookLike(current) && isReachableRootPosition(current)) return true;
    }
    return false;
}
