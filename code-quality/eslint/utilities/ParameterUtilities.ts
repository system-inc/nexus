// Helpers for working with function parameter nodes — extracting a single
// identifier name (handling default values, rest, and patterns) and reading
// the optional type annotation off the union of parameter shapes.
//
// Both helpers were inline in the Network rules before being lifted here.

// Dependencies - Types
import type { TSESTree } from './CreateRule.ts';

// Function — getParameterName
// Extract the identifier name of a function parameter when one can be
// derived. Handles:
//   - Identifier — `function f(a) {}`
//   - AssignmentPattern with Identifier left — `function f(a = 1) {}`
//   - RestElement wrapping an Identifier — `function f(...a) {}`
//   - ObjectPattern / ArrayPattern — returns null (no single name)
// Returns null when no single binding name is available.
export function getParameterName(parameter: TSESTree.Parameter): string | null {
    if (parameter.type === 'Identifier') {
        return parameter.name;
    }
    if (parameter.type === 'AssignmentPattern') {
        if (parameter.left.type === 'Identifier') return parameter.left.name;
        return null;
    }
    if (parameter.type === 'RestElement') {
        if (parameter.argument.type === 'Identifier')
            return parameter.argument.name;
        return null;
    }
    // ObjectPattern, ArrayPattern, TSParameterProperty — no single name.
    return null;
}

// Function — getParameterTypeAnnotation
// Reach into the parameter's optional `typeAnnotation` field. The Parameter
// union doesn't expose `typeAnnotation` uniformly, so we cast through a
// record shape that mirrors what every concrete parameter node actually
// carries at runtime. Returns null when there is no annotation.
export function getParameterTypeAnnotation(
    parameter: TSESTree.Parameter,
): TSESTree.TSTypeAnnotation | null {
    const annotation = (
        parameter as { typeAnnotation?: TSESTree.TSTypeAnnotation | undefined }
    ).typeAnnotation;
    return annotation ?? null;
}
