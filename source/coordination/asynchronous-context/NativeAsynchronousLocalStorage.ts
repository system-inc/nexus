/*
 * The host's AsyncLocalStorage, which AsynchronousContext.ts holds each value in, or undefined on a host without one, as
 * a browser is today. It is asked of process.getBuiltinModule only on a host that has one, so loading this in a browser
 * loads nothing. This is the only code that reaches node:async_hooks.
 *
 * Next's Edge sandbox, where a dev server runs middleware, defines the global EdgeRuntime and throws on any read of
 * process.getBuiltinModule, even a typeof, as the module loads. So under EdgeRuntime this answers undefined without
 * reading process at all, and the code there runs as it does in a browser.
 */

const isNextEdgeRuntime = 'EdgeRuntime' in globalThis;

export const NativeAsynchronousLocalStorage =
    !isNextEdgeRuntime && typeof process === 'object' && typeof process.getBuiltinModule === 'function'
        ? process.getBuiltinModule('node:async_hooks').AsyncLocalStorage
        : undefined;
