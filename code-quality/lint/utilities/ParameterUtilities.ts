/*
 * Helpers for working with function parameter nodes — extracting a single
 * identifier name (handling default values, rest, and patterns) and reading
 * the optional type annotation off the union of parameter shapes.
 *
 * Both helpers were inline in the Network rules before being lifted here.
 */

// Dependencies - Third-party
import { AST_NODE_TYPES } from '@typescript-eslint/utils';

// Dependencies - Types
import type { TSESTree as TypeScriptEsTree } from '@typescript-eslint/utils';

/*
 * Function — getParameterName
 * Extract the identifier name of a function parameter when one can be
 * derived. Handles:
 *   - Identifier — `function f(a) {}`
 *   - AssignmentPattern with Identifier left — `function f(a = 1) {}`
 *   - RestElement wrapping an Identifier — `function f(...a) {}`
 *   - ObjectPattern / ArrayPattern — returns null (no single name)
 * Returns null when no single binding name is available.
 */
export function getParameterName(parameter: TypeScriptEsTree.Parameter): string | null {
    if(parameter.type === AST_NODE_TYPES.Identifier) {
        return parameter.name;
    }
    if(parameter.type === AST_NODE_TYPES.AssignmentPattern) {
        if(parameter.left.type === AST_NODE_TYPES.Identifier) return parameter.left.name;
        return null;
    }
    if(parameter.type === AST_NODE_TYPES.RestElement) {
        if(parameter.argument.type === AST_NODE_TYPES.Identifier) return parameter.argument.name;
        return null;
    }
    // ObjectPattern, ArrayPattern, TSParameterProperty — no single name.
    return null;
}

/*
 * Function — getParameterTypeAnnotation
 * Reach into the parameter's optional `typeAnnotation` field. The Parameter
 * union doesn't expose `typeAnnotation` uniformly, so we cast through a
 * record shape that mirrors what every concrete parameter node actually
 * carries at runtime. Returns null when there is no annotation.
 */
export function getParameterTypeAnnotation(
    parameter: TypeScriptEsTree.Parameter,
): TypeScriptEsTree.TSTypeAnnotation | null {
    const annotation = (parameter as { typeAnnotation?: TypeScriptEsTree.TSTypeAnnotation | undefined }).typeAnnotation;
    return annotation ?? null;
}
