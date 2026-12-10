/*
 * What every capability shares: which implementation a piece of work is in. A capability is what reaches outside the
 * program, the file system, the clock, randomness, each an interface with a native adapter and an object callers
 * import. `defineCapability(name, select)` makes the choosing for one: `current()` answers what select reads from the
 * environment (environment/Environment.ts), the overlay runWithEnvironment handed the work first, the innermost when
 * runs nest, then the environment the program entered as it started. So a test runs its work against a stand-in
 * without one call site changing, and a capability never chooses its own adapter, since only a program's entry knows
 * which world it runs in. With nothing entered, a capability refuses, naming the fix.
 */

// Dependencies - Nexus
import type { EnvironmentCapabilitySelectType } from '@nexus/source/environment/Environment';
import { environmentAnswer } from '@nexus/source/environment/Environment';

export interface CapabilityInterface<Interface> {
    // The implementation this work was handed, the innermost when runs nest, or the entered environment's outside
    // every run.
    readonly current: () => Interface;
}

// The choosing for one capability, named name in what it says, read from the environment each time it is answered.
export function defineCapability<Interface>(
    name: string,
    select: EnvironmentCapabilitySelectType<Interface>,
): CapabilityInterface<Interface> {
    return {
        current: function() {
            return environmentAnswer(name, select);
        },
    };
}
