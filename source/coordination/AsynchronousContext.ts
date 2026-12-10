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

// Dependencies - Nexus
import { NativeAsynchronousLocalStorage } from '@nexus/source/coordination/asynchronous-context/NativeAsynchronousLocalStorage';

// What a run holds: its value, boxed so a run outside every value holds nothing, which no value can be mistaken for.
interface AsynchronousContextHeldInterface<Value> {
    readonly value: Value;
}

export class AsynchronousContext<Value> {
    private readonly storage;

    constructor() {
        if(NativeAsynchronousLocalStorage === undefined) {
            throw new Error('AsynchronousContext requires a host with AsyncLocalStorage');
        }
        this.storage = new NativeAsynchronousLocalStorage<AsynchronousContextHeldInterface<Value> | undefined>();
    }

    // A context, or undefined on a host without AsyncLocalStorage, so code that runs in a browser too can do without one.
    static ifAvailable<Value>(): AsynchronousContext<Value> | undefined {
        return NativeAsynchronousLocalStorage === undefined ? undefined : new AsynchronousContext<Value>();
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

// Captures the current asynchronous contexts so a callback invoked later runs with the same capabilities as its caller.
export function bindAsynchronousContext<Arguments extends unknown[], Result>(
    work: (...callbackArguments: Arguments) => Result,
): (...callbackArguments: Arguments) => Result {
    return NativeAsynchronousLocalStorage === undefined ? work : NativeAsynchronousLocalStorage.bind(work);
}
