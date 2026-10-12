/**
 * Type guards that check an `unknown` value at runtime and narrow it for the compiler, composed from
 * small pieces into the shape of whatever crossed a boundary: a parsed JSON body, a credentials
 * secret, a message off a socket.
 *
 * Data from outside the program arrives untyped, and the two usual ways of typing it both lie. An
 * `any` (what `JSON.parse` and `Response.json` hand back) checks nothing and spreads, so every read
 * downstream of it goes unchecked too. An `as SomeInterface` cast states a shape without looking, so
 * the first API change surfaces as an `undefined` three calls away from the parse. A guard looks: it
 * walks the value once, at the boundary, and the narrowed type it gives back is the type the value
 * was checked to have.
 *
 * Annotate a composed guard with the interface it stands for, so the compiler holds the two together:
 *
 * @example
 * interface CredentialsInterface {
 *     clientId: string;
 *     clientSecret: string;
 *     scopes?: string[];
 * }
 *
 * const isCredentials: GuardType<CredentialsInterface> = objectGuard({
 *     clientId: isString,
 *     clientSecret: isString,
 *     scopes: optionalGuard(arrayGuard(isString)),
 * });
 *
 * If the interface gains a required field the shape does not check, that annotation stops compiling.
 * An optional field is the one gap: TypeScript lets a type without it stand in for one with it, so a
 * shape that leaves out `scopes` above would still compile and pass `scopes: 42` through unchecked.
 * List every optional field the program reads, wrapped in `optionalGuard`.
 * A field the program carries but never reads needs no guard: leave it out of the shape and type it
 * `field?: unknown` on the interface, which says exactly what is known about it.
 *
 * Distinct from `Schema` in `validation/schema`, which validates form input asynchronously and
 * produces localized messages for a person to read. These are synchronous yes-or-no checks for a
 * program reading data, and their types follow the checks exactly (an optional field is
 * `| undefined`), which a form schema's types do not need to.
 */

// Dependencies - Nexus
import type { SchemaOutputType } from '@nexus/source/validation/schema/BaseSchema';

// A function that checks a value and, when it returns true, narrows it to `ValueType`.
export type GuardType<ValueType> = (value: unknown) => value is ValueType;

// The type a guard narrows to.
export type GuardedType<Guard> = Guard extends (value: unknown) => value is infer ValueType ? ValueType : never;

/*
 * Whatever can check a value and narrow it: a guard function, or an object with a `check` method, which is
 * what a schema is. A reader of unknown data (parseJson, readJsonResponse) takes either, so a caller passes
 * the shape's schema itself: `readJsonResponse(response, RedditApiErrorResponseSchema)`.
 */
export type CheckableType<ValueType> = GuardType<ValueType> | { check: (value: unknown) => value is ValueType };

/*
 * The type a checkable narrows to: a guard's own, or a schema's output. A schema's is read through
 * SchemaOutputType, which sees `.optional()` and `.nullable()`, rather than from its `check` signature,
 * which a modified schema carries twice and inference would read from the one without the modifier.
 */
export type CheckedType<Checkable> =
    Checkable extends GuardType<infer ValueType> ? ValueType : SchemaOutputType<Checkable>;

// A checkable as a guard function, for code that calls it
export function guardFromCheckable<ValueType>(checkable: CheckableType<ValueType>): GuardType<ValueType> {
    if(typeof checkable === 'function') {
        return checkable;
    }
    return function(value: unknown): value is ValueType {
        return checkable.check(value);
    };
}

// The guards an object guard checks, by property name.
export type GuardShapeType = Record<string, GuardType<unknown>>;

/*
 * The object type a shape of guards describes. A property whose guard admits `undefined` is optional,
 * because a JSON object says "absent" by leaving the key out, and a reader of the narrowed value
 * should see `key?: Type` there rather than a required key that may hold `undefined`.
 */
export type GuardedObjectType<Shape extends GuardShapeType> = {
    [Key in keyof Shape as undefined extends GuardedType<Shape[Key]> ? never : Key]: GuardedType<Shape[Key]>;
} & {
    [Key in keyof Shape as undefined extends GuardedType<Shape[Key]> ? Key : never]?: GuardedType<Shape[Key]>;
};

// The values a literal guard can match exactly.
export type GuardLiteralType = string | number | boolean | null;

export function isString(value: unknown): value is string {
    return typeof value === 'string';
}

export function isNumber(value: unknown): value is number {
    return typeof value === 'number';
}

export function isBoolean(value: unknown): value is boolean {
    return typeof value === 'boolean';
}

export function isNull(value: unknown): value is null {
    return value === null;
}

/**
 * True for any array, narrowing to `unknown[]`.
 *
 * `Array.isArray` narrows an `unknown` to `any[]`, which lets every item through unchecked. This is
 * the same test with the honest item type, for a caller that checks the items itself (or does not
 * read them).
 */
export function isArray(value: unknown): value is unknown[] {
    return Array.isArray(value);
}

/**
 * True for an object in the JSON sense: not null, not an array.
 *
 * Structural rather than prototype-checked, the way TypeScript reads an interface: a class instance
 * with the right fields matches, as it would if assigned. Every object in parsed JSON passes either
 * test, so the looser one costs nothing at a JSON boundary and lets the same guards check values
 * handed over by a library.
 */
export function isObjectRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A guard for an object whose listed properties each pass their own guard.
 *
 * Properties the shape does not list are allowed and are left out of the narrowed type, the same way
 * an API response carries fields a caller never reads. Only own properties are read, so a key such as
 * `constructor` is never satisfied by `Object.prototype`.
 */
export function objectGuard<Shape extends GuardShapeType>(shape: Shape): GuardType<GuardedObjectType<Shape>> {
    const entries = Object.entries(shape);
    return function(value: unknown): value is GuardedObjectType<Shape> {
        if(!isObjectRecord(value)) {
            return false;
        }
        for(const [key, guard] of entries) {
            if(!guard(Object.hasOwn(value, key) ? value[key] : undefined)) {
                return false;
            }
        }
        return true;
    };
}

// A guard for an array whose every item passes the item guard.
export function arrayGuard<ItemType>(itemGuard: GuardType<ItemType>): GuardType<ItemType[]> {
    return function(value: unknown): value is ItemType[] {
        return Array.isArray(value) && value.every(itemGuard);
    };
}

// A guard for an object used as a dictionary: any keys, every own value passing the value guard.
export function recordGuard<ValueType>(valueGuard: GuardType<ValueType>): GuardType<Record<string, ValueType>> {
    return function(value: unknown): value is Record<string, ValueType> {
        return isObjectRecord(value) && Object.values(value).every(valueGuard);
    };
}

// A guard that also accepts `undefined`, which in an object shape makes the property optional.
export function optionalGuard<ValueType>(guard: GuardType<ValueType>): GuardType<ValueType | undefined> {
    return function(value: unknown): value is ValueType | undefined {
        return value === undefined || guard(value);
    };
}

// A guard that also accepts `null`.
export function nullableGuard<ValueType>(guard: GuardType<ValueType>): GuardType<ValueType | null> {
    return function(value: unknown): value is ValueType | null {
        return value === null || guard(value);
    };
}

// A guard that accepts a value any one of the given guards accepts.
export function unionGuard<Guards extends readonly GuardType<unknown>[]>(
    ...guards: Guards
): GuardType<GuardedType<Guards[number]>> {
    return function(value: unknown): value is GuardedType<Guards[number]> {
        return guards.some(function(guard) {
            return guard(value);
        });
    };
}

/**
 * A guard that accepts exactly one of the given literal values, narrowing to their union.
 *
 * @example
 * const isStatus = literalGuard('Active', 'Paused');
 * // GuardType<'Active' | 'Paused'>
 */
export function literalGuard<const Literals extends readonly GuardLiteralType[]>(
    ...literals: Literals
): GuardType<Literals[number]> {
    return function(value: unknown): value is Literals[number] {
        return literals.some(function(literal) {
            return literal === value;
        });
    };
}
