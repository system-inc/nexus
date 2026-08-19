/**
 * A branded, typed key used across the framework for safe, nominal
 * lookups into keyed stores (request context, environment variables,
 * module settings, WebSocket attachments, etc.).
 *
 * The `Scope` phantom brand prevents keys from different stores being
 * accidentally interchanged — a `RequestContextKey<string>` cannot be
 * passed where a `BaseEnvironmentKey<string>` is expected, even though
 * both wrap a `string` value, because TypeScript treats the scope
 * brands as distinct types.
 *
 * Concrete key types (e.g. `RequestContextKey`) extend this base with
 * a fixed scope literal and may add their own constraints on `T`.
 *
 * An identifier rather than a name, because the string is what something
 * resolves against: a module key is looked up by `uses`, an environment key by
 * the audit and the deploy filter, a request-context key by the store it writes
 * into. A name promises nothing about uniqueness, and two of these subclasses
 * depend on it entirely.
 *
 * Some subclasses (those that write into per-key stores — see
 * `RequestContextKey`, `WebSocketInfoKey`) enforce uniqueness at creation time
 * because two instances sharing an identifier would silently overwrite each
 * other. Others permit duplicates because they read from shared stores (env
 * vars, module settings) where repeated lookups are benign and sometimes
 * required, as with dynamic bindings.
 */
export class TypedKey<T, Scope extends string> {
    /** @internal phantom type brand — never assigned at runtime */
    readonly _brand!: T;
    /** @internal phantom scope brand — never assigned at runtime */
    readonly _scope!: Scope;

    constructor(readonly identifier: string) {}
}
