/**
 * The atoms schemas are built from, and the vocabulary readers of unknown data take.
 *
 * Data from outside the program arrives untyped: a parsed JSON body, a credentials secret, a message off a
 * socket. A shape for it is declared once, as a `Schema` in `validation/schema`, and its type is taken from
 * the schema with `SchemaOutputType<typeof XSchema>`, so the type cannot drift from what is checked. This file
 * holds what that rests on: the guard type a schema's `check` is, every guard from `unknown` (the primitives,
 * and the two object guards), the literal values `Schema.literal` matches, and `CheckableType`, which lets a
 * reader (decodeJson, readJsonFile, readJsonResponse) take a schema or a plain guard alike.
 *
 * A primitive guard here is for a single test in code (`isString(value)`), and for a check a schema cannot
 * express, wrapped with `Schema.custom`. Anything with fields or items is a schema.
 */

// A function that checks a value and, when it returns true, narrows it to `ValueType`.
export type GuardType<ValueType> = (value: unknown) => value is ValueType;

/*
 * Whatever can check a value and narrow it: a guard function, or a schema, whose `check` is one. A reader of
 * unknown data (decodeJson, readJsonResponse) takes either, so a caller passes the shape's schema itself:
 * `readJsonResponse(response, RedditApiErrorResponseSchema)`.
 */
export type CheckableType<ValueType> = GuardType<ValueType> | { readonly check: GuardType<ValueType> };

// A checkable as a guard function, for code that calls it
export function guardFromCheckable<ValueType>(checkable: CheckableType<ValueType>): GuardType<ValueType> {
    return typeof checkable === 'function' ? checkable : checkable.check;
}

// The values a literal schema can match exactly.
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
 *
 * Its neighbours: `isPlainObject` below checks the prototype too, for code that walks into an object's
 * keys, and `isJsonObject` in `structured-text/json/Json` checks every value is JSON all the way down.
 */
export function isObjectRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * True for a plain object literal, narrowing it for the caller.
 *
 * True for `{}` and `Object.create(null)`; false for arrays, class instances, React elements, Dates,
 * Maps, and null. Where `isObjectRecord` above is structural and lets a class instance through, this
 * checks the prototype, and unlike `isJsonObject` it says nothing about the values inside.
 *
 * The prototype check is the whole point, and it was bought with a real defect. A looser
 * `typeof value === 'object'` test recurses into anything object-shaped, which silently broke when
 * callers passed values a deep merge was never designed for. React elements were the worst of them:
 * objects carrying internal fields like `$$typeof`, `_owner`, and `props.children`, where walking in
 * and assigning per key corrupts the metadata React relies on at render. Restricting to genuine
 * literals keeps every consumer predictable, because anything else is treated as a single opaque value
 * rather than a bag to descend into.
 *
 * Callers parsing JSON can use this freely: every object in parsed JSON is a literal, so the strict
 * test and a loose one agree there, and the strict one also gets a later Date right.
 *
 * @example
 * isPlainObject({ a: 1 }) // Returns true
 * isPlainObject(new Date()) // Returns false
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
    if(value === null || typeof value !== 'object') return false;
    const prototype: unknown = Object.getPrototypeOf(value);
    return prototype === null || prototype === Object.prototype;
}
