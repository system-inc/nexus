/*
 * What every capability shares: which implementation a piece of work is in. A capability is what reaches outside the
 * program, the file system, the clock, randomness, each an interface with a native implementation and a door callers
 * import. `defineCapability(name, native)` makes the choosing for one: `current()` answers the implementation runWith
 * handed the work, the innermost when runs nest, held through everything the work awaits or schedules, and the native
 * one outside every run, so a test can run its work against a stand-in without one call site changing.
 *
 * On a host without AsyncLocalStorage, as a browser is today, every capability is its native one: current() answers it,
 * and runWith refuses, since nothing there could hold a stand-in through the work's awaits and only through them.
 */

// Dependencies - Nexus
import { AsynchronousContext } from '@nexus/source/coordination/AsynchronousContext';

export interface CapabilityInterface<Interface> {
    // The implementation this work was handed, the innermost when runs nest, or the native one outside every run.
    readonly current: () => Interface;
    // Runs work, and everything it awaits or schedules, against implementation, answering what work answers.
    readonly runWith: <Result>(implementation: Interface, work: () => Result) => Result;
}

/*
 * The choosing for one capability, named name in what it says, over a context of its own. Native is read each time it
 * is answered, never as this is made, since a native implementation often reaches the capability's own doors as it
 * loads, as the file system's do, so whichever module loads first would find the other not yet made.
 */
export function defineCapability<Interface>(name: string, native: () => Interface): CapabilityInterface<Interface> {
    const implementations = AsynchronousContext.ifAvailable<Interface>();
    return {
        current: function() {
            return implementations?.get() ?? native();
        },
        runWith: function(implementation, work) {
            if(implementations === undefined) {
                throw new Error(`${name} runs work against a stand-in only on a host with AsyncLocalStorage`);
            }
            return implementations.run(implementation, work);
        },
    };
}
