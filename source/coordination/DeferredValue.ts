/**
 * A value that is computed on first access and kept.
 *
 * Named for what it is rather than for when it runs. "Lazy" describes the timing and leaves the
 * reader to work out the noun, which is why the file that held these was hard to find: a caller
 * looking for a value that builds itself once does not think "lazy", they think "the thing I only
 * want to construct if somebody asks".
 *
 * Distinct from the primitives in `concurrent/`, which coordinate work that is already running.
 * Nothing here is concurrent; the async interface below only reflects that the computation itself
 * may be asynchronous.
 */
export interface DeferredValueInterface<T> {
    // Gets the value, computing it on the first call.
    get: () => T;
}

// The same contract for a value whose computation is asynchronous.
export interface AsynchronousDeferredValueInterface<T> {
    // Gets the value, computing it on the first call.
    get: () => Promise<T>;
}

/**
 * Holds an initializer and runs it at most once.
 *
 * @example
 * const client = new DeferredValue(() => new StripeClient(key));
 * client.get(); // Constructs it.
 * client.get(); // Returns the same instance.
 */
export class DeferredValue<T> implements DeferredValueInterface<T> {
    private readonly initializer: () => T;
    private value: T | undefined;
    private initialized = false;

    constructor(initializer: () => T) {
        this.initializer = initializer;
    }

    get(): T {
        /*
         * Initialization is tracked with a flag rather than a truthiness check on the value. A
         * legitimately falsy result, `0`, `''`, `false`, or `null`, would otherwise look
         * uninitialized and re-run the initializer on every call.
         */
        if(!this.initialized) {
            this.value = this.initializer();
            this.initialized = true;
        }
        return this.value as T;
    }
}
