/*
 * A key that carries the type of the value it finds, for stores keyed by text: a request's context, a WebSocket
 * connection's bag, a module's settings, the environment's variables. A caller reading with a key gets the key's value
 * type back without a cast, and a key made for one store can't be handed to another, because each store's keys extend
 * this with a scope of their own: a request context's key and an environment's are different types even when both
 * find a string.
 *
 * The identifier is what the store looks the value up by, so it is an identifier rather than a name. Whether two keys
 * may share one is the store's to say: a store that writes per key refuses a second key with the same identifier as it
 * makes it, since the two would overwrite each other, and a store that only reads may allow it.
 */

/**
 * A key into a store keyed by text, carrying its value's type and its store's scope. Extend it with a fixed scope.
 *
 * @example
 * class SettingsKey<Value> extends TypedKey<Value, 'Settings'> {}
 * const theme = new SettingsKey<'Light' | 'Dark'>('theme');
 */
export class TypedKey<Value, Scope extends string> {
    /*
     * The value's type and the store's scope, held in the type alone: declared, never assigned, so they emit nothing
     * and read as undefined, which their optional types say. Without them TypeScript compares keys only by their
     * identifier, and any key would pass for any other.
     */
    declare readonly valueType?: Value;
    declare readonly scope?: Scope;

    readonly identifier: string;

    constructor(identifier: string) {
        this.identifier = identifier;
    }
}
