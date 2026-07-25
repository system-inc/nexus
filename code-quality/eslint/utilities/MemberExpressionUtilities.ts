// Small helpers for working with `MemberExpression` AST nodes — extracting
// simple identifier names, matching `object.property` shapes, and checking
// for `React.<something>` calls where the property satisfies a predicate.

// Dependencies - Types
import type { TSESTree } from './CreateRule.ts';

// Type — MemberExpressionNames
// Tuple of the simple Identifier names on each side of a MemberExpression.
// Either side may be null if the corresponding side is not a plain Identifier
// (for example computed access, a literal, or a nested expression).
export interface MemberExpressionNamesInterface {
    objectName: string | null;
    propertyName: string | null;
}

// Function — getMemberExpressionNames
// Extract the object and property names from a MemberExpression, when both
// are simple Identifiers. Computed access and non-Identifier sides yield null.
export function getMemberExpressionNames(
    node: TSESTree.MemberExpression,
): MemberExpressionNamesInterface {
    const objectName =
        node.object.type === 'Identifier' ? node.object.name : null;
    const propertyName =
        !node.computed && node.property.type === 'Identifier'
            ? node.property.name
            : null;

    return { objectName, propertyName };
}

// Function — isMemberExpressionOf
// True if `node` is exactly `objectName.propertyName` (both sides simple Identifiers).
export function isMemberExpressionOf(
    node: TSESTree.MemberExpression,
    objectName: string,
    propertyName: string,
): boolean {
    const names = getMemberExpressionNames(node);
    return (
        names.objectName === objectName && names.propertyName === propertyName
    );
}

// Function — isReactMethodCall
// True if `node` is `React.<something>` and the `<something>` identifier
// satisfies the supplied predicate. Convenient for matching things like
// `React.useState`, `React.useEffect`, `React.forwardRef`, etc.
export function isReactMethodCall(
    node: TSESTree.MemberExpression,
    propertyPredicate: (name: string) => boolean,
): boolean {
    const names = getMemberExpressionNames(node);
    if (names.objectName !== 'React' || names.propertyName === null) {
        return false;
    }
    return propertyPredicate(names.propertyName);
}
