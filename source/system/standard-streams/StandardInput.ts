/*
 * What a command was handed on its standard input, read whole: StandardInput, one of the three standard streams beside
 * StandardOutput and StandardError, each call answering a result in Adamic's host shape rather than throwing, with the
 * file system's failure kinds (see FileSystemResult.ts), since a refused read of a descriptor fails as a file's does.
 * Reading waits until the input ends, so a command that reads it while a person is at the terminal waits for them to
 * end it; a caller that mustn't wait asks whether the input is a terminal first. Reading key by key as a person types
 * is StandardInputListening's.
 */

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodeTty from 'node:tty';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailure } from '@nexus/source/file-system/FileSystemResult';

// The name a failure gives standard input, where a file's failure gives its path.
const standardInputName = 'standard input';

// Standard input's descriptor.
const standardInputDescriptor = 0;

export interface StandardInputInterface {
    // Everything on standard input until it ends, read as UTF-8.
    readonly readText: () => FileSystemResultType<{ readonly text: string }>;
    // Everything on standard input until it ends, as bytes.
    readonly readBytes: () => FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>;
    // Whether standard input is a terminal a person types at, rather than a pipe or a file.
    readonly isTerminal: () => boolean;
}

export const StandardInput: StandardInputInterface = {
    readText: function(): FileSystemResultType<{ readonly text: string }> {
        try {
            return { outcome: 'Success', text: NodeFileSystem.readFileSync(standardInputDescriptor, 'utf8') };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', standardInputName);
        }
    },
    readBytes: function(): FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }> {
        try {
            return { outcome: 'Success', bytes: NodeFileSystem.readFileSync(standardInputDescriptor) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', standardInputName);
        }
    },
    isTerminal: function(): boolean {
        // The system's own answer for the descriptor: `process.stdin.isTTY` is typed a boolean but is undefined on a pipe.
        return NodeTty.isatty(standardInputDescriptor);
    },
};
