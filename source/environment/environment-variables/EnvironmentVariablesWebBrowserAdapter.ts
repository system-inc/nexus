/*
 * A page's environment variables, which are none. A page runs in no process, so it is handed no variables as it
 * runs. What a build gives a page, `process.env.NODE_ENV` and every `process.env.NEXT_PUBLIC_` name, it writes into the
 * code as text at each place the code reads one by its literal name; a name asked for at run time reaches nothing the
 * build wrote. So every name answers undefined, which is what the page has, rather than a value it might have had, and
 * code shipped to a page reads a build's variable by its literal name.
 *
 * Setting one is refused, since a page has no variables to set, and a value held only in the page would pass for one
 * the build gave it.
 */

// Dependencies - Nexus
import type {
    EnvironmentVariablesAdapterInterface,
    EnvironmentVariablesType,
} from '@nexus/source/environment/EnvironmentVariables';

// The page's variables: none.
const pageVariables: EnvironmentVariablesType = Object.freeze({});

export const EnvironmentVariablesWebBrowserAdapter: EnvironmentVariablesAdapterInterface = {
    get: function() {
        return undefined;
    },
    all: function() {
        return pageVariables;
    },
    set: function(name) {
        throw new Error(
            `EnvironmentVariables.set('${name}') isn't in the WebBrowser environment, where a page has no variables; ` +
                'hand work variables of its own with runWithEnvironmentVariables',
        );
    },
};
