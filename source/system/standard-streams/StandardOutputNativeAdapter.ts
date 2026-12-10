/*
 * Standard output as Node runs it: its descriptor, 1, written through process.stdout, the StandardOutput Node's and the
 * test environment hand in. Values are made into text as console.log makes them, colors and all where the terminal
 * shows them, so a line moved from console.log onto writeValues prints the same bytes.
 */

// Dependencies - Node
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import { fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';
import type { StandardOutputAdapterInterface } from '@nexus/source/system/standard-streams/StandardOutput';

// Standard output's descriptor.
const standardOutputDescriptor = 1;

// The streams whose write errors are already heard.
const streamsHeard = new WeakSet<NodeJS.WriteStream>();

/*
 * Hears stream's write errors and lets them go, as console.log does with its own. A reader that leaves early, as
 * `| head` does, answers the next write with `EPIPE`; unheard, that is an uncaught error, which the bug boundary
 * reports on standard error, which in `2>&1` is the same closed pipe, which fails again, forever. So a program that
 * prints keeps running as it did when it printed through console, its output going nowhere once the reader has gone.
 */
export function hearWriteErrors(stream: NodeJS.WriteStream): void {
    if(streamsHeard.has(stream)) {
        return;
    }
    streamsHeard.add(stream);
    stream.on('error', function() {
        // A write error on standard output or error has no one left to tell; console lets it go the same way.
    });
}

// Whether console.log would color what it describes on this stream: a terminal that shows more than two colors.
export function streamShowsColors(stream: NodeJS.WriteStream): boolean {
    return stream.isTTY && (typeof stream.getColorDepth === 'function' ? stream.getColorDepth() > 2 : true);
}

// Writes content to standard output, its write errors heard.
function writeOut(content: string | Uint8Array): void {
    hearWriteErrors(process.stdout);
    process.stdout.write(content);
}

export const StandardOutputNativeAdapter: StandardOutputAdapterInterface = {
    write: function(content) {
        writeOut(content);
    },
    writeLine: function(text = '') {
        writeOut(`${text}\n`);
    },
    writeValues: function(...values) {
        writeOut(`${NodeUtil.formatWithOptions({ colors: streamShowsColors(process.stdout) }, ...values)}\n`);
    },
    writeNow: function(content) {
        const written = FileDescriptor.write(standardOutputDescriptor, content);
        if(written.outcome === 'Success') {
            return written;
        }
        // Named as standard output, where File names a descriptor by its number.
        return fileSystemFailureOf({
            failure: written.failure,
            code: written.code,
            operation: 'Write',
            path: 'standard output',
        });
    },
    isTerminal: function() {
        return FileDescriptor.isTerminal(standardOutputDescriptor);
    },
    window: function() {
        if(!FileDescriptor.isTerminal(standardOutputDescriptor)) {
            return undefined;
        }
        return { columns: process.stdout.columns, rows: process.stdout.rows };
    },
};
