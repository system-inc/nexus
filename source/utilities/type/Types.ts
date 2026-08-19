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
