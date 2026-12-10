/*
 * Standard output and error where the only way out is the console, a page's devtools or a Worker's log: the
 * StandardOutput and StandardError the browser's and the Worker's environments hand in. Values go to console.log and
 * console.error as they are, so devtools keeps its expandable objects and an error's red. Text has no stream to join,
 * so a write without a line ends one of its own; neither is a terminal, and neither has a window.
 */

// Dependencies - Nexus
import type { StandardErrorInterface } from '@nexus/source/system/standard-streams/StandardError';
import type { StandardOutputInterface } from '@nexus/source/system/standard-streams/StandardOutput';

// Text as the console shows it: bytes read as UTF-8, a trailing line feed left to the console's own.
function consoleText(content: string | Uint8Array): string {
    const text = typeof content === 'string' ? content : new TextDecoder().decode(content);
    return text.endsWith('\n') ? text.slice(0, -1) : text;
}

export const NativeConsoleStandardOutput: StandardOutputInterface = {
    write: function(content) {
        console.log(consoleText(content));
    },
    writeLine: function(text = '') {
        console.log(text);
    },
    writeValues: function(...values) {
        console.log(...values);
    },
    writeNow: function(content) {
        console.log(consoleText(content));
        return {
            outcome: 'Success',
            writtenBytes: typeof content === 'string' ? new TextEncoder().encode(content).length : content.length,
        };
    },
    isTerminal: function() {
        return false;
    },
    window: function() {
        return undefined;
    },
};

export const NativeConsoleStandardError: StandardErrorInterface = {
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
