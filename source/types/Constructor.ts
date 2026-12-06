/*
 * The shapes a constructor and a class take in the type system: what can be called with `new`, what is abstract,
 * and the class object that carries its `prototype`, with the runtime check for a constructor.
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
