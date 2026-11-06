/*
 * The shapes a class takes in the type system: constructors, abstract constructors, the class
 * object itself, and the enum-like records that stand beside them.
 *
 * These four were separate files that imported each other in a chain, which meant a reader chasing
 * `TypeFunctionType` opened three files to learn it resolves to a constructor or an enum. They are
 * one file because they are one idea, and the imports between them were the evidence.
 */

/**
 * A type representing a constructor function that can be used to create instances of a class.
 *
 * The argument default must stay `any[]`, and the type checker says why. With
 * `never[]`, no ConstructorType can be passed as tsyringe's InjectionToken,
 * `new (...args: any[]) => T`, because `any` is not assignable to `never`, and
 * none can be called with arguments: two dozen sites in Base fail. With
 * `unknown[]`, no class whose constructor takes typed parameters is a
 * ConstructorType at all, and nearly a thousand fail.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any[] is the only constructor-argument default compatible with tsyringe's InjectionToken
export type ConstructorType<T = object, A extends unknown[] = any[]> = new (...constructorArguments: A) => T;

/*
 * An abstract constructor is never called with `new`, so its arguments matter only for what can be
 * assigned to it, and `never[]` admits every class whatever its constructor takes. Neither this nor
 * AnyConstructorType can be an InjectionToken, which must be callable with `new`, so the reason
 * ConstructorType keeps `any[]` does not reach them.
 */
export type AbstractConstructorType<T = object, A extends unknown[] = never[]> = abstract new (
    ...constructorArguments: A
) => T;

export type AnyConstructorType<T = object, A extends unknown[] = never[]> =
    ConstructorType<T, A> | AbstractConstructorType<T, A>;

// True for a prototype object carrying a constructor function. A null prototype has none.
function isPrototypeWithConstructor(prototype: unknown): boolean {
    return (
        typeof prototype === 'object' &&
        prototype !== null &&
        'constructor' in prototype &&
        typeof prototype.constructor === 'function'
    );
}

// Determines if a value is a constructor function.
export function isConstructor(value: unknown): value is ConstructorType {
    // `Function.prototype` is typed `any`, so it is handed over as the unknown it really is.
    return typeof value === 'function' && isPrototypeWithConstructor(value.prototype);
}

/**
 * A type that can be used to define a nested constructor.
 * This is useful for defining types that can be nested, such as arrays of constructors.
 */
export type NestedConstructorType<T = object> = ConstructorType<T> | NestedConstructorType<T>[]; // recursion!

/**
 * A concrete class, carrying its `prototype` in the type.
 *
 * `Constructor` describes only the call signature, which is enough to say "you
 * can `new` this". `ClassType` adds the `prototype: T` half, and that is what
 * makes `InstanceType<...>` resolve against it. Anywhere a type is derived
 * *from* a class reference rather than merely accepted, this is the one to
 * reach for.
 */
export type ClassType<T extends object = object> = ConstructorType<T> & {
    prototype: T;
};

/**
 * An abstract class, which cannot be `new`ed directly.
 *
 * The counterpart to {@link ClassType} for a reference that may be abstract,
 * such as a base class named as the target of an `implements` option.
 */
export type AbstractClassType<T extends object = object> = AbstractConstructorType<T> & {
    prototype: T;
};

/**
 * Either kind of class reference, with the `prototype` half.
 *
 * The `prototype`-carrying counterpart to {@link AnyConstructorType}.
 */
export type AnyClassType<T extends object = object> = ClassType<T> | AbstractClassType<T>;

/**
 * The element type of an array or tuple.
 *
 * Given a tuple this distributes to the union of its members, which is what
 * makes {@link UnionFromClassesType} work on a literal `[A, B]`.
 */
export type ArrayElementsType<TArray extends readonly unknown[]> = TArray extends readonly (infer TElement)[]
    ? TElement
    : never;

/**
 * The union of the instance types of a tuple of classes.
 *
 * Constrained on {@link ClassType} rather than {@link ConstructorType} on purpose:
 * `InstanceType` needs the `prototype` half, and a bare constructor signature
 * does not carry it. Widening this constraint is the one change here that fails
 * quietly, by resolving to a widened type at the call site rather than erroring
 * at the definition.
 */
export type UnionFromClassesType<TClassesArray extends readonly ClassType[]> = InstanceType<
    ArrayElementsType<TClassesArray>
>;

//  Anything that looks like an enum at runtime.
export type EnumLikeType<V = string | number> = Record<string, V>;

/**
 * A type that can be used to define a nested constructor.
 * This is useful for defining types that can be nested, such as arrays of constructors.
 */
export type NestedEnumLikeType = EnumLikeType | NestedEnumLikeType[]; // recursion!

// Determines if a value is an enum-like type.
export function isEnumLike(value: unknown): value is EnumLikeType {
    if(typeof value !== 'object' || value === null) {
        return false;
    }
    if('prototype' in value) {
        return false; // Exclude constructors
    }
    if(Array.isArray(value)) {
        return false; // Exclude arrays
    }

    // Only allow plain objects or objects with null prototype
    const valuePrototype: unknown = Object.getPrototypeOf(value);
    return valuePrototype === Object.prototype || valuePrototype === null;
}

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

/**
 * Determins whether a constructor is a system primitive type or not.
 *
 * @param classType The constructor to check.
 */
export function isPrimitiveType(classType: ConstructorType): boolean {
    switch(classType.name) {
        case 'String':
        case 'Number':
        case 'Boolean':
        case 'BigInt':
        case 'Symbol':
        case 'Date':
            return true;
        default:
            return false;
    }
}

/**
 * Creates a primitive type value from a constructor and a value.
 *
 * @param classType The constructor of the primitive type.
 * @param value The value to convert to the primitive type.
 */
export function primitiveTypeCreate(classType: ConstructorType, value: unknown): unknown {
    switch(classType.name) {
        case 'String':
            return String(value);
        case 'Number':
            return Number(value);
        case 'Boolean':
            return Boolean(value);
        case 'BigInt': {
            if(
                typeof value !== 'string' &&
                typeof value !== 'number' &&
                typeof value !== 'bigint' &&
                typeof value !== 'boolean'
            ) {
                throw new TypeError(`BigInt value must be a string or number, got ${typeof value}`);
            }
            return BigInt(value);
        }
        case 'Symbol': {
            if(typeof value !== 'string' && typeof value !== 'number') {
                throw new TypeError(`Symbol value must be a string or symbol, got ${typeof value}`);
            }
            return Symbol(value);
        }
        case 'Date': {
            if(typeof value !== 'string' && !(value instanceof Date)) {
                throw new TypeError(`Date value must be a string or Date object, got ${typeof value}`);
            }
            return new Date(value);
        }
        default:
            throw new TypeError(`Unsupported primitive type: ${classType.name}`);
    }
}
