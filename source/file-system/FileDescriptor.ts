/*
 * File descriptors passed to native calls or inherited by a child. The caller owns a successful open and closes it.
 * FileDescriptor is what code calls: each call goes to the file system this work is in (see FileSystem.ts).
 */

// Dependencies - Nexus
import type { FileOpenOptionsInterface, IdentifiedFileStatusInterface } from '@nexus/source/file-system/File';
import { currentFileSystem } from '@nexus/source/file-system/FileSystem';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';

export type FileDescriptorAccessType = 'Read' | 'ReadWrite' | 'Create' | 'CreateExclusive' | 'Append';

export interface FileDescriptorOpenOptionsInterface {
    readonly access: FileDescriptorAccessType;
    readonly directoryOnly?: boolean;
    readonly followSymbolicLinks?: boolean;
    readonly withoutBlocking?: boolean;
    readonly permissions?: number;
}

export interface FileDescriptorInterface {
    readonly open: (
        path: string,
        options: FileDescriptorOpenOptionsInterface,
    ) => FileSystemResultType<{ readonly descriptor: number }>;
    /*
     * Opens the file for a child process to write to, emptying it first unless append, hands its descriptor to start,
     * which spawns the child with it in its stdio, and closes this process's copy once start returns or throws. The
     * child keeps its own copy, made as it was spawned. Answers what start returned; start is not called when the open
     * fails.
     */
    readonly openForChild: <Started>(
        path: string,
        start: (descriptor: number) => Started,
        options?: FileOpenOptionsInterface,
    ) => FileSystemResultType<{ readonly started: Started }>;
    /*
     * The status of what an open descriptor this process holds names, as standard output's, with its identity. A
     * descriptor names no path, so the test's seal has none to judge, and a failure names it as 'descriptor 1'.
     */
    readonly status: (descriptor: number) => FileSystemResultType<IdentifiedFileStatusInterface>;
    readonly readInto: (descriptor: number, bytes: Uint8Array) => FileSystemResultType<{ readonly bytesRead: number }>;
    // Everything an open descriptor gives until it ends, as standard input's, waiting for its end.
    readonly readBytes: (descriptor: number) => FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>;
    /*
     * Writes content to an open descriptor before it answers, text as UTF-8 and bytes as they are, and answers how many
     * bytes went: fewer than the content's when the descriptor took only part, as a pipe without room does.
     */
    readonly write: (
        descriptor: number,
        content: string | Uint8Array,
    ) => FileSystemResultType<{ readonly writtenBytes: number }>;
    readonly setPermissions: (descriptor: number, permissions: number) => FileSystemResultType;
    readonly close: (descriptor: number) => FileSystemResultType;
    /*
     * Whether an open descriptor is a terminal, one a person reads or types at, rather than a pipe or a file, as the
     * system answers for it; false for a descriptor that isn't open.
     */
    readonly isTerminal: (descriptor: number) => boolean;
}

export const FileDescriptor: FileDescriptorInterface = {
    open: function(path, options) {
        return currentFileSystem().descriptor.open(path, options);
    },
    openForChild: function<Started>(
        path: string,
        start: (descriptor: number) => Started,
        options?: FileOpenOptionsInterface,
    ): FileSystemResultType<{ readonly started: Started }> {
        return currentFileSystem().descriptor.openForChild(path, start, options);
    },
    status: function(descriptor) {
        return currentFileSystem().descriptor.status(descriptor);
    },
    // Reads at the descriptor's current offset, advancing it by the number of bytes actually read.
    readInto: function(descriptor, bytes) {
        return currentFileSystem().descriptor.readInto(descriptor, bytes);
    },
    readBytes: function(descriptor) {
        return currentFileSystem().descriptor.readBytes(descriptor);
    },
    write: function(descriptor, content) {
        return currentFileSystem().descriptor.write(descriptor, content);
    },
    setPermissions: function(descriptor, permissions) {
        return currentFileSystem().descriptor.setPermissions(descriptor, permissions);
    },
    close: function(descriptor) {
        return currentFileSystem().descriptor.close(descriptor);
    },
    isTerminal: function(descriptor) {
        return currentFileSystem().descriptor.isTerminal(descriptor);
    },
};
