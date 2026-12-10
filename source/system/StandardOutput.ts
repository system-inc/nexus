/*
 * Writing to standard output, the stream a command answers on: StandardOutput, one of the three standard streams beside
 * StandardInput and StandardError. What a person reads goes here, and what a program reads from a pipe; a refusal or a
 * warning goes to StandardError, so a pipe carries only the answer.
 *
 * Standard output is a capability: StandardOutput is what code calls, each call asking currentStandardOutput(), the one
 * runWithStandardOutput handed the work or the entered environment's (see environment/Environment.ts): the process's
 * descriptor in Node's (StandardOutputNativeAdapter.ts), the console in a page's or a Worker's
 * (StandardOutputConsoleAdapter.ts). So a test can hold what its work printed, and code that prints says so in its
 * imports, where console.log reaches out unseen.
 *
 * A world provides what only it can: writing, writing values its own way (devtools keeps objects to expand, Node colors
 * them where the stream shows colors), writing at once, and whether it is a terminal and how large. writeLine is the
 * same in every world, the text and a line feed written, so StandardOutput writes it once over the adapter's write.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';

// The size of the terminal standard output draws on, in character cells.
export interface StandardOutputWindowInterface {
    readonly columns: number;
    readonly rows: number;
}

// Standard output as a world provides it.
export interface StandardOutputAdapterInterface {
    // Writes text as UTF-8, or bytes as they are, with nothing added.
    readonly write: (content: string | Uint8Array) => void;
    // Writes values as console.log does, each after a space and a line feed after them all: where code logged an object.
    readonly writeValues: (...values: unknown[]) => void;
    /*
     * Writes content before it answers, text as UTF-8 and bytes as they are, rather than queueing it as write does on a
     * pipe, and answers how many bytes went: fewer than the content's when the reader's pipe had room for only part. A
     * caller that must know its words were taken whole, before it marks them delivered, writes here.
     */
    readonly writeNow: (content: string | Uint8Array) => FileSystemResultType<{ readonly writtenBytes: number }>;
    // Whether standard output is a terminal a person reads, rather than a pipe or a file.
    readonly isTerminal: () => boolean;
    // The terminal's size, or undefined when standard output is no terminal and so has none.
    readonly window: () => StandardOutputWindowInterface | undefined;
}

const standardOutputs = defineCapability<StandardOutputAdapterInterface>('StandardOutput', function(environment) {
    return environment.standardOutput;
});

// The standard output this work was handed, the innermost when runs nest, or the entered environment's outside every
// run.
export function currentStandardOutput(): StandardOutputAdapterInterface {
    return standardOutputs.currentAdapter();
}

// Runs work, and everything it awaits or schedules, writing to standardOutput, answering what work answers.
export function runWithStandardOutput<Result>(
    standardOutput: StandardOutputAdapterInterface,
    work: () => Result,
): Result {
    return runWithEnvironment({ standardOutput }, work);
}

// StandardOutput as callers reach it: its adapter's members, and writeLine built over write.
export interface StandardOutputInterface extends StandardOutputAdapterInterface {
    // Writes text and a line feed after it; with no text, an empty line.
    readonly writeLine: (text?: string) => void;
}

// StandardOutput as callers reach it: each call writes to, or asks after, the standard output in effect.
export const StandardOutput: StandardOutputInterface = {
    write: function(content) {
        currentStandardOutput().write(content);
    },
    writeLine: function(text = '') {
        currentStandardOutput().write(`${text}\n`);
    },
    writeValues: function(...values) {
        currentStandardOutput().writeValues(...values);
    },
    writeNow: function(content) {
        return currentStandardOutput().writeNow(content);
    },
    isTerminal: function() {
        return currentStandardOutput().isTerminal();
    },
    window: function() {
        return currentStandardOutput().window();
    },
};
