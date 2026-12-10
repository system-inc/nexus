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
import type { StandardOutputInterface } from '@nexus/source/system/standard-streams/StandardOutput';

// Standard output's descriptor.
const standardOutputDescriptor = 1;

// Whether console.log would color what it describes on this stream: a terminal that shows more than two colors.
export function streamShowsColors(stream: NodeJS.WriteStream): boolean {
    return stream.isTTY && (typeof stream.getColorDepth === 'function' ? stream.getColorDepth() > 2 : true);
}

export const NativeStandardOutput: StandardOutputInterface = {
    write: function(content) {
        process.stdout.write(content);
    },
    writeLine: function(text = '') {
        process.stdout.write(`${text}\n`);
    },
    writeValues: function(...values) {
        process.stdout.write(
            `${NodeUtil.formatWithOptions({ colors: streamShowsColors(process.stdout) }, ...values)}\n`,
        );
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
