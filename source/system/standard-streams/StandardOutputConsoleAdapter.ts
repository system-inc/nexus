/*
 * Standard output where the only way out is the console, a page's devtools or a Worker's log: the StandardOutput the
 * browser's and the Worker's environments hand in, beside StandardErrorConsoleAdapter.ts. Values go to console.log as
 * they are, so devtools keeps its expandable objects. Text has no stream to join, so a write without a line ends one of
 * its own; it is no terminal, and it has no window.
 */

// Dependencies - Nexus
import type { StandardOutputAdapterInterface } from '@nexus/source/system/standard-streams/StandardOutput';

// Text as the console shows it: bytes read as UTF-8, a trailing line feed left to the console's own.
export function consoleText(content: string | Uint8Array): string {
    const text = typeof content === 'string' ? content : new TextDecoder().decode(content);
    return text.endsWith('\n') ? text.slice(0, -1) : text;
}

export const StandardOutputConsoleAdapter: StandardOutputAdapterInterface = {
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
