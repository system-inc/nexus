/*
 * What a command was handed on its standard input, read whole or a line at a time: StandardInput, one of the three
 * standard streams beside StandardOutput and StandardError, each call answering a result in Adamic's host shape rather
 * than throwing, with the file system's failure kinds (see FileSystemResult.ts) for a whole read, since a refused read
 * of a descriptor fails as a file's does, and StreamLines.ts's for a read by line. Reading whole waits until the input
 * ends, so a command that reads it while a person is at the terminal waits for them to end it; a caller that mustn't
 * wait asks whether the input is a terminal first. Asking the person a question is StandardInputPrompt's, and reading
 * key by key as they type is StandardInputEventReading's.
 */

// Dependencies - Node
import * as NodeTty from 'node:tty';

// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import type { FileKindType } from '@nexus/source/file-system/File';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';
import type { StreamLineResultType, StreamLinesOptionsInterface } from '@nexus/source/streams/StreamLines';
import { readLines } from '@nexus/source/streams/StreamLines';

// The name a failure gives standard input, where a file's failure gives its path.
const standardInputName = 'standard input';

// Standard input's descriptor.
const standardInputDescriptor = 0;

export interface StandardInputInterface {
    // Everything on standard input until it ends, read as UTF-8.
    readonly readText: () => FileSystemResultType<{ readonly text: string }>;
    // Everything on standard input until it ends, as bytes.
    readonly readBytes: () => FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>;
    /*
     * Each line of standard input as it arrives, then the end, or a failure that ends the read (see StreamLines.ts). A
     * loop that stops early leaves the input open, and what it hadn't read yet there, for the next reader.
     */
    readonly readLines: (
        options?: StreamLinesOptionsInterface,
    ) => AsyncGenerator<StreamLineResultType, void, undefined>;
    // Whether standard input is a terminal a person types at, rather than a pipe or a file.
    readonly isTerminal: () => boolean;
    /*
     * What standard input is: NamedPipe for a pipe, File for a file, and Other for a terminal, a socket or /dev/null,
     * none of which a command should read whole, since each may never end.
     */
    readonly kind: () => FileSystemResultType<{ readonly kind: FileKindType }>;
}

export const StandardInput: StandardInputInterface = {
    readText: function(): FileSystemResultType<{ readonly text: string }> {
        const read = StandardInput.readBytes();
        // A byte order mark is kept, as Node's own UTF-8 read of the descriptor kept it.
        return read.outcome === 'Failure'
            ? read
            : { outcome: 'Success', text: bytesToUtf8(read.bytes, { byteOrderMark: 'Keep' }) };
    },
    readBytes: function(): FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }> {
        const read = FileDescriptor.readBytes(standardInputDescriptor);
        if(read.outcome === 'Success') {
            return read;
        }
        // Named as standard input, where File names a descriptor by its number.
        return fileSystemFailureOf({
            failure: read.failure,
            code: read.code,
            operation: 'Read',
            path: standardInputName,
        });
    },
    readLines: function(options = {}) {
        return readLines(process.stdin.iterator({ destroyOnReturn: false }), options);
    },
    isTerminal: function(): boolean {
        // The system's own answer for the descriptor: `process.stdin.isTTY` is typed a boolean but is undefined on a pipe.
        return NodeTty.isatty(standardInputDescriptor);
    },
    kind: function(): FileSystemResultType<{ readonly kind: FileKindType }> {
        const status = FileDescriptor.status(standardInputDescriptor);
        if(status.outcome === 'Success') {
            return { outcome: 'Success', kind: status.type };
        }
        // Named as standard input, where File names a descriptor by its number.
        return fileSystemFailureOf({
            failure: status.failure,
            code: status.code,
            operation: 'ReadStatus',
            path: standardInputName,
        });
    },
};
