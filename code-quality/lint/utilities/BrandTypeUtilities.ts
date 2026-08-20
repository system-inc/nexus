/*
 * Readers for the phantom brand properties that typed decorators carry on their
 * call-return type. Consolidates the two parallel brand readers that base-lint
 * hand-rolled with deliberately different undefined-handling:
 *
 *   - InjectTypeMatchesParameterRule.getResolvedType    reads `__resolvedType`,
 *     strips undefined introduced by the optional brand field
 *   - ProviderReturnMatchesTokenRule.getExpectedReturnType reads
 *     `__expectedReturnType`, does not strip undefined (Provider<T>'s brand
 *     intrinsically includes undefined via its opt-out path)
 *
 * The brands are purely phantom (`readonly __resolvedType?: TResolved`), never
 * present at runtime; these readers operate entirely through the type checker.
 */

// Dependencies - Third-party
import * as TypeScript from 'typescript';

// Constant — brandPropertyNames
// The known phantom-brand property names. Exported so rule authors reference the
// brand by a named constant rather than a bare string literal.
export const BrandPropertyNames = {
    resolvedType: '__resolvedType',
    expectedReturnType: '__expectedReturnType',
} as const;

// Interface — ReadBrandTypeOptionsInterface
export interface ReadBrandTypeOptionsInterface {
    /*
     * When true, strip `undefined` from the brand's resolved type — the brand
     * field is declared optional (`__resolvedType?`), so the symbol's type is a
     * `T | undefined` union whose `undefined` is an artifact of the declaration,
     * not the contract. `__resolvedType` sets this true; `__expectedReturnType`
     * leaves it false because Provider<T>'s undefined is meaningful. Defaults to
     * false.
     */
    stripUndefined?: boolean;
}

/*
 * Function — readBrandType
 * Read the type carried by a decorator's phantom brand property, or null when
 * the decorator's call-return type has no such brand (a plain
 * ParameterDecorator / MethodDecorator that opted out of the check).
 *
 * When `stripUndefined` is set and the brand type is a union, the artifact
 * `undefined` member is removed: a single remaining member is returned directly,
 * and multiple remaining members are recombined via `checker.getUnionType`
 * (falling back to the original union if that API is unavailable).
 */
export function readBrandType(
    decoratorType: TypeScript.Type,
    checker: TypeScript.TypeChecker,
    brandPropertyName: string,
    options: ReadBrandTypeOptionsInterface = {},
): TypeScript.Type | null {
    const symbol = decoratorType.getProperty(brandPropertyName);
    if(!symbol) return null;

    const brandType = checker.getTypeOfSymbol(symbol);

    if((options.stripUndefined ?? false) && brandType.isUnion()) {
        const nonUndefined = brandType.types.filter((member) => (member.flags & TypeScript.TypeFlags.Undefined) === 0);
        // Strip `undefined` off the union; if exactly one type is left, that is the answer
        const [soleNonUndefined] = nonUndefined;
        if(nonUndefined.length === 1 && soleNonUndefined) {
            return soleNonUndefined;
        }
        if(nonUndefined.length > 1) {
            // getUnionType is not on the public TypeChecker type, so the cast probes for it and
            // the optional call handles a checker that does not expose it. Reaching through the
            // cast directly rather than aliasing it keeps the provenance at the call site.
            return (
                (checker as { getUnionType?: (types: TypeScript.Type[]) => TypeScript.Type }).getUnionType?.(
                    nonUndefined,
                ) ?? brandType
            );
        }
    }

    return brandType;
}
