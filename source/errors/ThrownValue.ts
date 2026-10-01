/*
 * Reading a thrown value honestly.
 *
 * JavaScript lets anything be thrown or rejected: an `Error`, a string, `undefined`, a plain object.
 * TypeScript types a `catch` binding as `unknown` for that reason, and a `.catch` callback's parameter
 * should be typed the same way. These two helpers are the honest way back out of `unknown`: they check
 * whether the value is an `Error`, and when it is not, they fall back to its string form instead of
 * pretending.
 *
 * `errorMessage` is for logging and display, where only the text is wanted. `errorFromUnknown` is for
 * passing the failure on, to `reject` or to a callback typed for `Error`, where a real `Error` is owed.
 */

/**
 * Returns the message of a thrown value.
 *
 * An `Error` gives its `message`. Anything else gives its string form, so a rejected string reads as
 * itself and a rejection with no value reads as `undefined` rather than throwing a TypeError of its own.
 *
 * @example
 * load().catch(function(error: unknown) {
 *     console.error(`Load failed: ${errorMessage(error)}`);
 * });
 */
export function errorMessage(value: unknown): string {
    return value instanceof Error ? value.message : String(value);
}

/**
 * Returns a thrown value as an `Error`.
 *
 * An `Error` (or any subclass) comes back as the same instance, its stack and type intact. Anything
 * else is wrapped in a new `Error` whose message is the value's string form.
 *
 * @example
 * socket.on('error', function(error: unknown) {
 *     reject(errorFromUnknown(error));
 * });
 */
export function errorFromUnknown(value: unknown): Error {
    return value instanceof Error ? value : new Error(String(value));
}
