/*
 * The global object, typed so a caller can read what the runtime hung on it.
 *
 * Which globals exist is a property of the environment the code booted into, which is why this sits
 * with configuration rather than with the type helpers.
 */

// Gets the global variable used by the system.
export function getGlobalVariable(): typeof globalThis & Record<string, unknown> {
    return globalThis as typeof globalThis & Record<string, unknown>;
}
