/*
 * The mapped types that reshape an object: making properties optional, required, mutable, or
 * mutually exclusive.
 *
 * Every one of these is erased at compile time. Nothing here emits JavaScript, which is what makes
 * this folder `types/` rather than `collections/` next door.
 */

/**
 * Enforces that at least one of the keys in `Keys` is required.
 *
 * See this stackoverflow answer for more details:
 * https://stackoverflow.com/a/49725198/243654
 */
export type RequireAnyType<T, Keys extends keyof T = keyof T> = Pick<T, Exclude<keyof T, Keys>> &
    {
        [K in Keys]-?: Required<Pick<T, K>> & Partial<Pick<T, Exclude<Keys, K>>>;
    }[Keys];

// Makes all properties in T mutable.
export type MutableType<T> = { -readonly [P in keyof T]: T[P] };

// Adds a property to a type T, with property name K, and property value type V.
export type AddPropertyType<T, K extends string, V> = T & Record<K, V>;

// Adds a property to a type T, with property name K, and property value type V.
export type AddOptionalPropertyType<T, K extends string, V> = T & Record<K, V | undefined>;

// Makes type T able to accept index operator '[]' to access any property.
export type GenericTrapType<T> = T & Record<string, unknown>;

/**
 * A method decorator that constrains the signature of the method it decorates.
 *
 * `T` reaches the compiler through the `TypedPropertyDescriptor<T>` parameter,
 * so applying the decorator to a method whose signature does not match is a
 * type error at the decoration site, checked by TypeScript itself.
 *
 * Not to be confused with `base-foundation`'s `BrandedMethodDecorator`, which
 * carries its type in a phantom field that only a lint rule reads. This one is
 * compiler-enforced; that one is lint-enforced.
 */
export type SignatureMethodDecoratorType<T> = (
    target: object,
    propertyKey: string | symbol,
    descriptor: TypedPropertyDescriptor<T>,
) => void;

// Creates a type by extracting all the public properties of type T.
export type PropertyInterface<T> = {
    [K in keyof T as T[K] extends (...functionArguments: never[]) => unknown ? never : K]: T[K];
};

export type RequireOnlyOneType<T, Keys extends keyof T> = {
    [K in Keys]: Pick<T, K> & Partial<Record<Exclude<Keys, K>, never>>;
}[Keys] &
    Omit<T, Keys>;

// Used to create a type that requires all the properties of T or U, but not both.
export type ExclusiveOrType<T, U> =
    (T & Partial<Record<Exclude<keyof U, keyof T>, never>>) | (U & Partial<Record<Exclude<keyof T, keyof U>, never>>);

/*
 * An object with nothing of its own to declare, such as the settings of a module that takes none.
 * `object` rather than `{}`, which would also admit a string or a number.
 */
export type EmptyInterface = object;

// Used to create a type that makes all properties of T optional, except for the ones in K.
export type PartialWithRequiredType<T, K extends keyof T> = Partial<T> & Pick<T, K>;

export type MakeOptionalType<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

// Marks all properties in T as optional, except for the ones in K.
export type RequireOnlyType<T, K extends keyof T> = Partial<T> & Required<Pick<T, K>>;

/*
 * TypeScript type-system concepts, as opposed to the rest of this shelf, which
 * holds helpers about a JavaScript type each. What belongs here is a technique
 * rather than an operation on a value.
 */
/**
 * Declares a type where the language only accepts a value.
 *
 * For an object that must survive to runtime while carrying a shape only the
 * compiler reads. Returns null, always: reading the value is a mistake.
 *
 * ```ts
 * RateLimitExceeded: { statusCode: 429, data: typeOnly<{ limit: number }>() },
 * ```
 *
 * If nothing on the object is read at runtime, declare the whole thing as a
 * type instead and pass it as a type argument, the way `BaseLogEventDeclarations`
 * does.
 */
export function typeOnly<Shape>(): Shape {
    return null as unknown as Shape;
}

/**
 * One of two argument lists, chosen by whether a declaration carries data.
 *
 * So an identifier declaring no data takes no data argument, and one declaring
 * a shape requires it. The tails are parameters because callers differ: a log
 * call takes a trailing error, an error raise takes options.
 *
 * ```ts
 * type LogArguments<Data> = ArgumentsWhenDataType<Data, [data: Data, error?: unknown], [data?: null, error?: unknown]>;
 * ```
 *
 * `[Data] extends [null]` rather than the bare form, which distributes over a
 * union: data of `{ a: string } | null` would evaluate both arms and produce a
 * union of argument lists no call site can satisfy.
 */
export type ArgumentsWhenDataType<Data, WithData extends unknown[], WithoutData extends unknown[]> = [Data] extends [
    null,
]
    ? WithoutData
    : WithData;
