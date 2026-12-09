/*
 * What every capability shares: which implementation a piece of work is in. A capability is what reaches outside the
 * program, the file system, the clock, randomness, each an interface with a native implementation and a door callers
 * import. `defineCapability(name, select)` makes the choosing for one: `current()` answers what select reads from the
 * environment (environment/Environment.ts), the overlay runWithEnvironment handed the work first, the innermost when
 * runs nest, then the environment the program entered as it started. So a test runs its work against a stand-in
 * without one call site changing, and a door never chooses its own implementation, since only a program's entry knows
 * which world it runs in.
 *
 * Until every entry enters an environment (#4pqzaac), a door also names its native implementation, which it answers
 * when nothing is entered, saying so once on standard error.
 */

// Dependencies - Nexus
import type { EnvironmentDoorSelectType } from '@nexus/source/environment/Environment';
import { environmentAnswer } from '@nexus/source/environment/Environment';

export interface CapabilityInterface<Interface> {
    // The implementation this work was handed, the innermost when runs nest, or the entered environment's outside
    // every run.
    readonly current: () => Interface;
}

/*
 * The choosing for one capability, named name in what it says. Select and the native implementation are read each
 * time the capability is answered, never as this is made, since a native implementation often reaches the
 * capability's own doors as it loads, as the file system's do, so whichever module loads first would find the other
 * not yet made.
 */
export function defineCapability<Interface>(
    name: string,
    select: EnvironmentDoorSelectType<Interface>,
    nativeUntilEveryEntryEnters?: () => Interface,
): CapabilityInterface<Interface> {
    return {
        current: function() {
            return environmentAnswer(name, select, nativeUntilEveryEntryEnters);
        },
    };
}
