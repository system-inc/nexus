/*
 * Type-unwrapping helpers for the Base/Nexus decorator rules. A decorator's
 * declared nullability or its resolved generic must be compared against the
 * *element* type, not the wrapper the method or property returns. These
 * consolidate the three drifting unwrap implementations across base-lint:
 *
 *   - GraphQlNullableParityRule.unwrapPromise — single-level Promise strip
 *   - GraphQlOperationContextMatchesReturnRule.unwrapToElementType — recursive
 *     over Promise / Readonly / nullable-union / Array / ReadonlyArray
 *   - the ad-hoc unwraps in the brand-reading rules
 *
 * Both helpers require the type checker (for `getTypeArguments`), so the rule
 * passes the checker it already obtained from
 * `ESLintUtils.getParserServices(context).program.getTypeChecker()`.
 */

// Dependencies - Third-party
import * as TypeScript from 'typescript';

// Constant — nullishUnionTypeFlags
// The null | undefined mask used when collapsing a `T | null | undefined` union
// down to its single non-nullish member during element-type unwrapping.
const nullishUnionTypeFlags = TypeScript.TypeFlags.Null | TypeScript.TypeFlags.Undefined;

// Every unwrap below destructures the first type argument and checks it directly, so a wrapper
// with no type arguments falls through to the return at the bottom

// Function — unwrapPromise
// Strip a single `Promise<T>` wrapper, returning `T`. Any non-Promise type is
// returned unchanged. This is the minimal unwrap the GraphQL nullability-parity
// rule needs for async method return types.
export function unwrapPromise(type: TypeScript.Type, checker: TypeScript.TypeChecker): TypeScript.Type {
    const symbol = type.getSymbol();
    if(symbol && symbol.getName() === 'Promise') {
        const [elementType] = checker.getTypeArguments(type as TypeScript.TypeReference);
        if(elementType) {
            return elementType;
        }
    }
    return type;
}

/*
 * Function — unwrapToElementType
 * Recursively strip the wrappers that do not change a value's GraphQL
 * selection-set element type, returning the bare element type:
 *   - `Promise<T>`                → T
 *   - `Readonly<T>`               → T   (mapped type, matched via aliasSymbol)
 *   - `T | null | undefined`      → T   (only when exactly one non-nullish member)
 *   - `T[]` / `ReadonlyArray<T>`  → T
 * Recurses through nested wrappers (e.g. `Promise<Readonly<T[]>>` → T). Any type
 * that matches none of these is returned unchanged. Used by
 * `graphql-operation-context-matches-return` on both the parameter generic and
 * the method return type before comparing them.
 */
export function unwrapToElementType(type: TypeScript.Type, checker: TypeScript.TypeChecker): TypeScript.Type {
    const symbol = type.getSymbol();

    // Promise<T>
    if(symbol && symbol.getName() === 'Promise') {
        const [elementType] = checker.getTypeArguments(type as TypeScript.TypeReference);
        if(elementType) {
            return unwrapToElementType(elementType, checker);
        }
    }

    // Readonly<T> — a mapped type in lib.es5.d.ts, so it is represented via the
    // alias symbol rather than a call-site symbol.
    if(type.aliasSymbol && type.aliasSymbol.getName() === 'Readonly') {
        const [aliasElementType] = type.aliasTypeArguments ?? [];
        if(aliasElementType) {
            return unwrapToElementType(aliasElementType, checker);
        }
    }

    // T | null | undefined → T
    if(type.isUnion()) {
        const nonNullable = type.types.filter((member) => (member.flags & nullishUnionTypeFlags) === 0);
        const [soleNonNullable] = nonNullable;
        if(nonNullable.length === 1 && soleNonNullable) {
            return unwrapToElementType(soleNonNullable, checker);
        }
    }

    // T[] / ReadonlyArray<T>
    if(symbol) {
        const name = symbol.getName();
        if(name === 'Array' || name === 'ReadonlyArray') {
            const [elementType] = checker.getTypeArguments(type as TypeScript.TypeReference);
            if(elementType) {
                return unwrapToElementType(elementType, checker);
            }
        }
    }

    return type;
}
