/*
 * The log where the way out is a page's console, the Log the WebBrowser environment hands in: each level goes to its
 * own console method with the values as they are, error to console.error, warning to console.warn, information to
 * console.log and debug to console.debug, so devtools keeps its expandable objects, an error's red and its stack, a
 * warning's yellow, and its filter by level.
 */

// Dependencies - Nexus
import type { LogAdapterInterface, LogLevelType } from '@nexus/source/log/Log';

// Hands values to the console method each level goes to, reading the method as it says, so a page's console replaced
// after this loads is the one said to.
const consoleSays: Readonly<Record<LogLevelType, (values: readonly unknown[]) => void>> = {
    Error: function(values) {
        console.error(...values);
    },
    Warning: function(values) {
        console.warn(...values);
    },
    Information: function(values) {
        console.log(...values);
    },
    Debug: function(values) {
        console.debug(...values);
    },
};

export const LogConsoleAdapter: LogAdapterInterface = {
    say: function(level, values) {
        consoleSays[level](values);
    },
};
