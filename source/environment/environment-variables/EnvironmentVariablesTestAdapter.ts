/*
 * Environment variables of a test's own: a dictionary held in memory, handed in with runWithEnvironmentVariables, so
 * code that reads or sets a variable is tested against the variables the test chose, and this process's are left
 * alone. Setting one changes the dictionary, and only that.
 */

// Dependencies - Nexus
import type {
    EnvironmentVariablesAdapterInterface,
    EnvironmentVariablesType,
} from '@nexus/source/environment/EnvironmentVariables';

/**
 * Variables of a test's own, starting as variables, which are copied, so setting one leaves variables as it was.
 *
 * @example
 * const home = runWithEnvironmentVariables(environmentVariablesTestAdapter({ HOME: '/home/stand-in' }), function() {
 *     return EnvironmentVariables.get('HOME');
 * });
 */
export function environmentVariablesTestAdapter(
    variables: EnvironmentVariablesType = {},
): EnvironmentVariablesAdapterInterface {
    const held = new Map<string, string>();
    for(const [name, value] of Object.entries(variables)) {
        if(value !== undefined) {
            held.set(name, value);
        }
    }
    return {
        get: function(name) {
            return held.get(name);
        },
        all: function() {
            return Object.freeze(Object.fromEntries(held));
        },
        set: function(name, value) {
            if(value === undefined) {
                held.delete(name);
            }
            else {
                held.set(name, value);
            }
        },
    };
}
