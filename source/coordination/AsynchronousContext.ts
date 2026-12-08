/*
 * A value that follows work through everything it awaits, as the running test, the file system's seal on a case, or a
 * stand-in for one row of a table does: `context.run(value, work)` runs work with the value, and `context.get()`
 * answers it anywhere inside, through awaits, timers and callbacks the work started, while runs going on at once each
 * see their own. It wraps Node's AsyncLocalStorage, shaped as the platform's coming AsyncContext.Variable is, `run`
 * and `get`, so a caller moves to that when it lands.
 *
 * AsyncLocalStorage's enterWith, which sets a value for the rest of the current turn and whatever it schedules, has no
 * counterpart here: the value outlives the code that set it and leaks into work that never asked for it. A value lasts
 * as long as its run, and no longer.
 */

// The assertion collector also runs in browsers. Resolve the Node facility only when the host provides it.
const asyncHooks =
    typeof process === 'object' && typeof process.getBuiltinModule === 'function'
        ? process.getBuiltinModule('node:async_hooks')
        : undefined;

// What a run holds: its value, boxed so a run outside every value holds nothing, which no value can be mistaken for.
interface AsynchronousContextHeldInterface<Value> {
    readonly value: Value;
}

export class AsynchronousContext<Value> {
    private readonly storage;

    constructor() {
        if(asyncHooks === undefined) throw new Error('AsynchronousContext requires a host with AsyncLocalStorage');
        this.storage = new asyncHooks.AsyncLocalStorage<AsynchronousContextHeldInterface<Value> | undefined>();
    }

    static ifAvailable<Value>(): AsynchronousContext<Value> | undefined {
        return asyncHooks === undefined ? undefined : new AsynchronousContext<Value>();
    }

    // Runs work with value, and everything it awaits or schedules, answering what work answers.
    run<Result>(value: Value, work: () => Result): Result {
        return this.storage.run({ value }, work);
    }

    // The value of the run this code is inside, the innermost when runs are nested, or undefined outside every run.
    get(): Value | undefined {
        return this.storage.getStore()?.value;
    }

    /*
     * Runs work, and everything it awaits or schedules, as if outside every run, answering what work answers: for a
     * run's own machinery, as a test runner making a case's directories outside the seal it holds the case to. It runs
     * with nothing held rather than through AsyncLocalStorage's exit, which Node still calls experimental.
     */
    runOutside<Result>(work: () => Result): Result {
        return this.storage.run(undefined, work);
    }
}
