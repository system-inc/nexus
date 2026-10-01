/*
 * Assertions that fail loudly rather than quietly.
 *
 * `assert` checks a condition a caller believes holds and narrows on it. `required` is its twin for
 * expression positions: it hands back a value the caller believes is present, or throws. `assertNever`
 * checks that a switch covered every variant of its input, and is the one that catches a database row
 * carrying an enum value the code was never taught. All three throw, which is why they sit with the
 * failure vocabulary rather than in `types/`, where nothing survives compilation.
 *
 * These are the honest replacement for the non-null assertion operator. `value!` is a claim the
 * compiler takes on faith and the runtime never checks; `assert` and `required` make the same claim,
 * check it, and say in the message why it holds, so a claim that turns out false fails at the line
 * that made it instead of three calls later as "cannot read properties of undefined".
 */

/**
 * Asserts that a condition holds, and narrows on it.
 *
 * The message is required: it is the stated reason the condition holds, written as a plain sentence
 * (`'The fixture wrote one conversation.'`). When the claim is wrong, the message is what the reader
 * of the stack trace gets.
 *
 * @param condition The condition the caller believes holds. Any value; truthiness is checked.
 * @param message Why the condition holds. Becomes the thrown error's message when it does not.
 */
export function assert(condition: unknown, message: string): asserts condition {
    if(!condition) {
        throw new Error(message || 'Assertion failed');
    }
}

/**
 * Returns a value the caller believes is present, or throws.
 *
 * The expression-position twin of `assert`: use it where a statement does not fit, such as an
 * argument, a return, or a property in an object literal
 * (`required(text.split('-')[0], 'Splitting a string always yields at least one part.')`).
 * Only `null` and `undefined` count as missing; `0`, `''` and `false` pass through untouched.
 *
 * @param value The value the caller believes is present.
 * @param message Why the value is present. Becomes the thrown error's message when it is not.
 */
export function required<T>(value: T, message: string): NonNullable<T> {
    if(value === null || value === undefined) {
        throw new Error(message || 'Required value was missing');
    }
    return value;
}

/**
 * Exhaustiveness assertion for `switch` statements over discriminated
 * unions or enums.
 *
 * Used in the `default` arm of a switch that has been written to handle
 * every variant of its input type. The argument's type is `never`, so:
 *
 * - **Compile time:** if a new variant is added to the union and the
 *   switch isn't updated, the call to `assertNever(value)` becomes a
 *   type error — the missing variant prevents `value` from narrowing
 *   to `never`.
 * - **Runtime:** if a value reaches this point anyway (DB row with a
 *   stale enum string, configuration typo, untrusted client input,
 *   `as` cast that lied), it throws instead of silently returning
 *   `undefined` and corrupting downstream logic.
 *
 * Use this on switches whose input crosses a trust boundary
 * (database, network, configuration, client). For switches over
 * purely internal values, the lint rule
 * `@typescript-eslint/switch-exhaustiveness-check` is enough on its
 * own.
 */
export function assertNever(value: never): never {
    throw new Error(`Unhandled discriminated union variant: ${JSON.stringify(value)}`);
}
