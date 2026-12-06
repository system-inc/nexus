/*
 * A function that returns a type, so a decorator can name a class or an enum declared after it without an import
 * cycle, and the unwrapping that reads the type back out.
 */

// Dependencies - Nexus
import type { ConstructorType, NestedConstructorType } from '@nexus/source/types/Constructor';
import type { EnumLikeType, NestedEnumLikeType } from '@nexus/source/types/EnumLike';

/**
 * A function that returns a type. Use in decorators to avoid cycles.
 * This could be a constructor function or an enum-like type.
 */
export type TypeFunctionType<T = object> = ConstructorTypeFunctionType<T> | EnumTypeFunctionType;

// A function that returns a constructor type.
export type ConstructorTypeFunctionType<T> = () => NestedConstructorType<T>;

// A function that returns an enum-like type.
export type EnumTypeFunctionType = () => NestedEnumLikeType;

// Gets the underlying type from a TypeFunction.
export function typeFunctionUnwrap<T extends object>(
    typeFunction: TypeFunctionType<T>,
): ConstructorType<T> | EnumLikeType {
    let current = typeFunction();
    while(Array.isArray(current)) {
        // Both halves earn their place: the length test rejects a literal with
        // the wrong arity, and the element test rejects a one-element array
        // holding undefined, which the length alone would admit.
        const [only] = current;
        if(current.length !== 1 || only === undefined) {
            throw new Error('TypeFunction array literal must have exactly one element');
        }
        current = only;
    }
    return current;
}
