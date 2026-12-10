/*
 * The log where the way out is a page's console, the Log the browser's environment hands in: each level goes to its
 * own console method with the values as they are, error to console.error, warning to console.warn, information to
 * console.log and debug to console.debug, so devtools keeps its expandable objects, an error's red and its stack, a
 * warning's yellow, and its filter by level.
 */

// Dependencies - Nexus
import type { LogAdapterInterface } from '@nexus/source/log/Log';

export const LogConsoleAdapter: LogAdapterInterface = {
    error: function(...values) {
        console.error(...values);
    },
    warning: function(...values) {
        console.warn(...values);
    },
    information: function(...values) {
        console.log(...values);
    },
    debug: function(...values) {
        console.debug(...values);
    },
};
