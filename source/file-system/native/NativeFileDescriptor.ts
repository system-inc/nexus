/*
 * FileDescriptor's operations on the machine's own descriptors: open them, hand one to a child, read and write them,
 * and ask whether one is a terminal.
 */

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodeTty from 'node:tty';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import type { FileOpenOptionsInterface, IdentifiedFileStatusInterface } from '@nexus/source/file-system/File';
import type {
    FileDescriptorAccessType,
    FileDescriptorInterface,
    FileDescriptorOpenOptionsInterface,
} from '@nexus/source/file-system/FileDescriptor';
import { fileSystemFailure, type FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { bytesOf } from '@nexus/source/file-system/PortableFileOperations';
import { descriptorStatus, openFlags } from '@nexus/source/file-system/native/NativeFileHandleOperations';

const flags = NodeFileSystem.constants;

const accessFlags: Readonly<Record<FileDescriptorAccessType, number>> = {
    Read: flags.O_RDONLY,
    ReadWrite: flags.O_RDWR,
    Create: flags.O_WRONLY | flags.O_CREAT | flags.O_TRUNC,
    CreateExclusive: flags.O_WRONLY | flags.O_CREAT | flags.O_EXCL,
    Append: flags.O_WRONLY | flags.O_CREAT | flags.O_APPEND,
};

// How a failure names a descriptor, where a file's names its path.
function descriptorName(descriptor: number): string {
    return `descriptor ${String(descriptor)}`;
}

export const NativeFileDescriptor: FileDescriptorInterface = {
    open(
        path: string,
        options: FileDescriptorOpenOptionsInterface,
    ): FileSystemResultType<{ readonly descriptor: number }> {
        const operation = options.access === 'Read' ? 'Read' : 'Write';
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
    isTerminal: function(descriptor: number): boolean {
        // The system's own answer for the descriptor, where a stream's `isTTY` is typed a boolean but is undefined on a pipe.
        return NodeTty.isatty(descriptor);
    },
};
