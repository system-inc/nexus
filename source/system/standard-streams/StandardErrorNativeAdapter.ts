/*
 * Standard error as Node runs it: its descriptor, 2, written through process.stderr, the StandardError Node's and the
 * test environment hand in. Values are made into text as console.error makes them, so a line moved from console.error
 * onto writeValues prints the same bytes.
 */

// Dependencies - Node
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import type { StandardErrorAdapterInterface } from '@nexus/source/system/standard-streams/StandardError';
import { hearWriteErrors, streamShowsColors } from '@nexus/source/system/standard-streams/StandardOutputNativeAdapter';

// Standard error's descriptor.
const standardErrorDescriptor = 2;

// Writes content to standard error, its write errors heard (see hearWriteErrors).
function writeError(content: string | Uint8Array): void {
    hearWriteErrors(process.stderr);
    process.stderr.write(content);
}

export const StandardErrorNativeAdapter: StandardErrorAdapterInterface = {
    write: function(content) {
        writeError(content);
    },
    writeLine: function(text = '') {
        writeError(`${text}\n`);
    },
    writeValues: function(...values) {
        writeError(`${NodeUtil.formatWithOptions({ colors: streamShowsColors(process.stderr) }, ...values)}\n`);
    },
    isTerminal: function() {
        return FileDescriptor.isTerminal(standardErrorDescriptor);
    },
};
