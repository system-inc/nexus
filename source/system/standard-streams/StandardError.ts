/*
 * Writing to standard error, the stream a command says what went wrong on: StandardError, one of the three standard
 * streams beside StandardInput and StandardOutput. A refusal, a warning or progress goes here, so a pipe reading
 * standard output carries only the answer.
 */

// Dependencies - Node
import * as NodeTty from 'node:tty';

// Standard error's descriptor.
const standardErrorDescriptor = 2;

export interface StandardErrorInterface {
    // Writes text as UTF-8, or bytes as they are, with nothing added.
    readonly write: (content: string | Uint8Array) => void;
    // Writes text and a line feed after it; with no text, an empty line.
    readonly writeLine: (text?: string) => void;
    // Whether standard error is a terminal a person reads, rather than a pipe or a file.
    readonly isTerminal: () => boolean;
}

export const StandardError: StandardErrorInterface = {
    write: function(content: string | Uint8Array): void {
        process.stderr.write(content);
    },
    writeLine: function(text = ''): void {
        process.stderr.write(`${text}\n`);
    },
    isTerminal: function(): boolean {
        // The system's own answer for the descriptor: `process.stderr.isTTY` is typed a boolean but is undefined on a pipe.
        return NodeTty.isatty(standardErrorDescriptor);
    },
};
