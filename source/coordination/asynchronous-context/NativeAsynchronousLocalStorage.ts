/*
 * The host's AsyncLocalStorage, which AsynchronousContext.ts holds each value in, or undefined on a host without one, as
 * a browser is today. It is asked of process.getBuiltinModule only on a host that has one, so loading this in a browser
 * loads nothing. This is the only code that reaches node:async_hooks.
 */

export const NativeAsynchronousLocalStorage =
    typeof process === 'object' && typeof process.getBuiltinModule === 'function'
        ? process.getBuiltinModule('node:async_hooks').AsyncLocalStorage
        : undefined;
