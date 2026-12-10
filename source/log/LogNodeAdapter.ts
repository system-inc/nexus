/*
 * The log as Node runs it, the Log Node's and the test environment hand in: each level goes where console sends it,
 * information and debug to standard output as console.log and console.debug do, warning and error to standard error as
 * console.warn and console.error do, its values made into text as console makes them, colors and all where the stream
 * shows them. So a line moved from console onto Log prints the same bytes to the same stream.
 */

// Dependencies - Node
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import type { LogAdapterInterface } from '@nexus/source/log/Log';
import { hearWriteErrors, streamShowsColors } from '@nexus/source/system/standard-streams/StandardOutputNativeAdapter';

// Writes values to stream as one line, as console writes them there, its write errors heard (see hearWriteErrors).
function writeValues(stream: NodeJS.WriteStream, values: unknown[]): void {
    hearWriteErrors(stream);
    stream.write(`${NodeUtil.formatWithOptions({ colors: streamShowsColors(stream) }, ...values)}\n`);
}

export const LogNodeAdapter: LogAdapterInterface = {
    error: function(...values) {
        writeValues(process.stderr, values);
    },
    warning: function(...values) {
        writeValues(process.stderr, values);
    },
    information: function(...values) {
        writeValues(process.stdout, values);
    },
    debug: function(...values) {
        writeValues(process.stdout, values);
    },
};
