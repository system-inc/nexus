/*
 * Standard error where the only way out is the console, a page's devtools or a Worker's log: the StandardError the
 * browser's and the Worker's environments hand in. Values go to console.error as they are, so devtools keeps its
 * expandable objects and an error's red. Text has no stream to join, so a write without a line ends one of its own, and
 * it is no terminal.
 */

// Dependencies - Nexus
import type { StandardErrorAdapterInterface } from '@nexus/source/system/standard-streams/StandardError';
import { consoleText } from '@nexus/source/system/standard-streams/StandardOutputConsoleAdapter';

export const StandardErrorConsoleAdapter: StandardErrorAdapterInterface = {
    write: function(content) {
        console.error(consoleText(content));
    },
    writeLine: function(text = '') {
        console.error(text);
    },
    writeValues: function(...values) {
        console.error(...values);
    },
    isTerminal: function() {
        return false;
    },
};
