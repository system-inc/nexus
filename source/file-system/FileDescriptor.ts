// File descriptors passed to native calls or inherited by a child. The caller owns a successful open and closes it.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import type { FileOpenOptionsInterface, IdentifiedFileStatusInterface } from '@nexus/source/file-system/File';
import { bytesOf, descriptorStatus, openFlags } from '@nexus/source/file-system/FileHandleOperations';
import { fileSystemPolicyRefusal } from '@nexus/source/file-system/FileSystemPolicy';
import { fileSystemFailure, type FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';

export type FileDescriptorAccessType = 'Read' | 'ReadWrite' | 'Create' | 'CreateExclusive' | 'Append';

export interface FileDescriptorOpenOptionsInterface {
    readonly access: FileDescriptorAccessType;
    readonly directoryOnly?: boolean;
    readonly followSymbolicLinks?: boolean;
    readonly withoutBlocking?: boolean;
    readonly permissions?: number;
}

const flags = NodeFileSystem.constants;

const accessFlags: Readonly<Record<FileDescriptorAccessType, number>> = {
    Read: flags.O_RDONLY,
    ReadWrite: flags.O_RDWR,
    Create: flags.O_WRONLY | flags.O_CREAT | flags.O_TRUNC,
    CreateExclusive: flags.O_WRONLY | flags.O_CREAT | flags.O_EXCL,
    Append: flags.O_WRONLY | flags.O_CREAT | flags.O_APPEND,
};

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
}

// How a failure names a descriptor, where a file's names its path.
function descriptorName(descriptor: number): string {
    return `descriptor ${String(descriptor)}`;
}

export const FileDescriptor: FileDescriptorInterface = {
    open(
        path: string,
        options: FileDescriptorOpenOptionsInterface,
    ): FileSystemResultType<{ readonly descriptor: number }> {
        const operation = options.access === 'Read' ? 'Read' : 'Write';
        const readRefusal =
            options.access === 'ReadWrite'
                ? fileSystemPolicyRefusal('Read', 'FileDescriptor.open', 'Read', path)
                : undefined;
        const refusal = readRefusal ?? fileSystemPolicyRefusal(operation, 'FileDescriptor.open', operation, path);
        if(refusal !== undefined) {
            return refusal;
        }
        const access =
            accessFlags[options.access] |
            (options.directoryOnly === true ? flags.O_DIRECTORY : 0) |
            (options.followSymbolicLinks === false ? flags.O_NOFOLLOW : 0) |
            (options.withoutBlocking === true ? flags.O_NONBLOCK : 0);
        try {
            return { outcome: 'Success', descriptor: NodeFileSystem.openSync(path, access, options.permissions) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, operation, path);
        }
    },
    openForChild: function<Started>(
        path: string,
        start: (descriptor: number) => Started,
        options?: FileOpenOptionsInterface,
    ): FileSystemResultType<{ readonly started: Started }> {
        const operation = options?.append === true ? 'Append' : 'Write';
        const refusal = fileSystemPolicyRefusal('Write', 'FileDescriptor.openForChild', operation, path);
        if(refusal !== undefined) {
            return refusal;
        }
        let descriptor: number;
        try {
            descriptor = NodeFileSystem.openSync(path, openFlags(options), options?.permissions);
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, operation, path);
        }
        try {
            return { outcome: 'Success', started: start(descriptor) };
        }
        finally {
            NodeFileSystem.closeSync(descriptor);
        }
    },
    status: function(descriptor: number): FileSystemResultType<IdentifiedFileStatusInterface> {
        try {
            return descriptorStatus(descriptor);
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'ReadStatus', descriptorName(descriptor));
        }
    },
    // Reads at the descriptor's current offset, advancing it by the number of bytes actually read.
    readInto(descriptor: number, bytes: Uint8Array): FileSystemResultType<{ readonly bytesRead: number }> {
        try {
            const bytesRead = NodeFileSystem.readSync(descriptor, bytes, 0, bytes.length, null);
            return { outcome: 'Success', bytesRead };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', `descriptor ${descriptor}`);
        }
    },
    readBytes: function(descriptor: number): FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }> {
        try {
            return { outcome: 'Success', bytes: NodeFileSystem.readFileSync(descriptor) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', descriptorName(descriptor));
        }
    },
    write: function(
        descriptor: number,
        content: string | Uint8Array,
    ): FileSystemResultType<{ readonly writtenBytes: number }> {
        try {
            return { outcome: 'Success', writtenBytes: NodeFileSystem.writeSync(descriptor, bytesOf(content)) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Write', descriptorName(descriptor));
        }
    },
    setPermissions(descriptor: number, permissions: number): FileSystemResultType {
        try {
            NodeFileSystem.fchmodSync(descriptor, permissions);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'SetPermissions', `descriptor ${descriptor}`);
        }
    },
    close(descriptor: number): FileSystemResultType {
        try {
            NodeFileSystem.closeSync(descriptor);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Close', `descriptor ${descriptor}`);
        }
    },
};
