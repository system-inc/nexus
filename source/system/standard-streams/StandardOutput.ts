/*
 * Writing to standard output, the stream a command answers on: StandardOutput, one of the three standard streams beside
 * StandardInput and StandardError. What a person reads goes here, and what a program reads from a pipe; a refusal or a
 * warning goes to StandardError, so a pipe carries only the answer.
 */

// Dependencies - Node
import * as NodeTty from 'node:tty';

// Dependencies - Nexus
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';

// Standard output's descriptor.
const standardOutputDescriptor = 1;

// The size of the terminal standard output draws on, in character cells.
export interface StandardOutputWindowInterface {
    readonly columns: number;
    readonly rows: number;
}

export interface StandardOutputInterface {
    // Writes text as UTF-8, or bytes as they are, with nothing added.
    readonly write: (content: string | Uint8Array) => void;
    // Writes text and a line feed after it; with no text, an empty line.
    readonly writeLine: (text?: string) => void;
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

export const StandardOutput: StandardOutputInterface = {
    write: function(content: string | Uint8Array): void {
        process.stdout.write(content);
    },
    writeLine: function(text = ''): void {
        process.stdout.write(`${text}\n`);
    },
    writeNow: function(content: string | Uint8Array): FileSystemResultType<{ readonly writtenBytes: number }> {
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
    isTerminal: function(): boolean {
        // The system's own answer for the descriptor: `process.stdout.isTTY` is typed a boolean but is undefined on a pipe.
        return NodeTty.isatty(standardOutputDescriptor);
    },
    window: function(): StandardOutputWindowInterface | undefined {
        if(!NodeTty.isatty(standardOutputDescriptor)) {
            return undefined;
        }
        return { columns: process.stdout.columns, rows: process.stdout.rows };
    },
};
