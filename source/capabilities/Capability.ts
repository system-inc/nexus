/*
 * What every capability shares: which adapter a piece of work is in. A capability is what reaches outside the
 * program, the file system, the clock, randomness, each an adapter interface with a native adapter and an object
 * callers import. `defineCapability(name, select)` is where one is born, and answers its definition, whose
 * `currentAdapter()` answers what select reads from the environment (environment/Environment.ts), the overlay
 * runWithEnvironment handed the work first, the innermost when runs nest, then the environment the program entered as
 * it started. So a test runs its work against a stand-in adapter without one call site changing, and a capability
 * never chooses its own adapter, since only a program's entry knows which world it runs in. With nothing entered, a
 * capability refuses, naming the fix.
 */

// Dependencies - Nexus
import type { EnvironmentCapabilitySelectType } from '@nexus/source/environment/Environment';
import { environmentAnswer } from '@nexus/source/environment/Environment';

// A capability's definition, which the adapter in effect is read from, one for each capability.
export interface CapabilityDefinitionInterface<AdapterInterface> {
    // The adapter this work was handed, the innermost when runs nest, or the entered environment's outside every run.
    readonly currentAdapter: () => AdapterInterface;
}

// Where one capability is born: its definition, named name in what it says, reading its adapter from the environment
// each time it is asked.
export function defineCapability<AdapterInterface>(
    name: string,
    select: EnvironmentCapabilitySelectType<AdapterInterface>,
): CapabilityDefinitionInterface<AdapterInterface> {
    return {
        currentAdapter: function() {
            return environmentAnswer(name, select);
        },
    };
}
