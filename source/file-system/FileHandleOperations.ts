// Native operations shared by the filesystem capabilities: status conversion, open flags, bounded reads and handle cleanup.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type {
    FileByteRangeInterface,
    FileKindType,
    FileOpenOptionsInterface,
    IdentifiedFileStatusInterface,
} from '@nexus/source/file-system/File';
import {
    fileSystemFailure,
    type FileSystemFailureInterface,
    fileSystemFailureOf,
    type FileSystemOperationType,
} from '@nexus/source/file-system/FileSystemResult';

// Reads length bytes at fromByte from an open descriptor, as many as the file holds, into one array.
export function readRangeFromDescriptor(descriptor: number, range: FileByteRangeInterface): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(range.length);
    let filled = 0;
    while(filled < range.length) {
        const read = NodeFileSystem.readSync(descriptor, bytes, filled, range.length - filled, range.fromByte + filled);
        if(read === 0) {
            break;
        }
        filled += read;
    }
    return filled === range.length ? bytes : bytes.subarray(0, filled);
}

// The failure an error told by an event means, as a watch's end or a writer's failed write: a system error by its code,
// and anything else as Other, since an event handler has no caller to throw to.
export function eventFailure(
    error: unknown,
    operation: FileSystemOperationType,
    path: string,
): FileSystemFailureInterface {
    if(isErrorNumberException(error) && typeof error.code === 'string') {
        return fileSystemFailure(error, operation, path);
    }
    return fileSystemFailureOf({ failure: 'Other', code: undefined, operation, path });
}

// The flags an open takes for its options: write or append, and exclusive for onlyIfMissing.
export function openFlags(options: FileOpenOptionsInterface | undefined): string {
    return `${options?.append === true ? 'a' : 'w'}${options?.onlyIfMissing === true ? 'x' : ''}`;
}

// The kind of what a status describes.
export function kindOf(status: NodeFileSystem.Stats | NodeFileSystem.BigIntStats): FileKindType {
    if(status.isFile()) {
        return 'File';
    }
    if(status.isDirectory()) {
        return 'Directory';
    }
    if(status.isSymbolicLink()) {
        return 'SymbolicLink';
    }
    if(status.isFIFO()) {
        return 'NamedPipe';
    }
    if(status.isSocket()) {
        return 'Socket';
    }
    if(status.isCharacterDevice()) {
        return 'CharacterDevice';
    }
    return status.isBlockDevice() ? 'BlockDevice' : 'Other';
}

/*
 * The status of what an open descriptor names, with its identity, read as bigints for an exact identity; the times come
 * from the nanoseconds, so none is lost to rounding. Throws what fstat throws.
 */
export function identifiedStatusOf(
    status: NodeFileSystem.BigIntStats,
): { readonly outcome: 'Success' } & IdentifiedFileStatusInterface {
    return {
        outcome: 'Success',
        type: kindOf(status),
        ownerUserId: Number(status.uid),
        ownerGroupId: Number(status.gid),
        hardLinkCount: Number(status.nlink),
        sizeInBytes: Number(status.size),
        accessedAtInMilliseconds: Number(status.atimeNs) / 1_000_000,
        modifiedAtInMilliseconds: Number(status.mtimeNs) / 1_000_000,
        permissions: Number(status.mode & 0o7777n),
        identity: { device: status.dev, inode: status.ino },
    };
}

export function descriptorStatus(descriptor: number): { readonly outcome: 'Success' } & IdentifiedFileStatusInterface {
    return identifiedStatusOf(NodeFileSystem.fstatSync(descriptor, { bigint: true }));
}

// Closes a descriptor, letting go of a close the system refuses, since the process's exit takes it back anyway.
export function closeQuietly(descriptor: number): void {
    try {
        NodeFileSystem.closeSync(descriptor);
    }
    catch(error) {
        if(isErrorNumberException(error) && typeof error.code === 'string') {
            return;
        }
        throw error;
    }
}

// The bytes content is written as: text as UTF-8, bytes as they are.
export function bytesOf(content: string | Uint8Array): Uint8Array {
    return typeof content === 'string' ? utf8ToBytes(content) : content;
}

// The most bytes a piece of a read in pieces holds when the caller names no size, as Node's own read stream reads.
export const defaultPieceSizeInBytes = 64 * 1024;

// Throws for a range that isn't whole numbers no less than zero, the caller's defect, naming the call that was given it.
export function refuseBadRange(call: string, range: FileByteRangeInterface): void {
    if(
        !Number.isSafeInteger(range.fromByte) ||
        !Number.isSafeInteger(range.length) ||
        range.fromByte < 0 ||
        range.length < 0
    ) {
        throw new RangeError(
            `${call} takes whole numbers no less than zero, not ${String(range.fromByte)} and ${String(range.length)}`,
        );
    }
}

/*
 * What is at the path itself, a symbolic link not followed, for a call to name what it met when the system's code could
 * mean more than one thing; undefined when nothing is there.
 */
export function kindAt(path: string): FileKindType | undefined {
    try {
        const status = NodeFileSystem.lstatSync(path, { throwIfNoEntry: false });
        return status === undefined ? undefined : kindOf(status);
    }
    catch(error) {
        // A path the system can't look at, as one through a file or a loop of links, holds nothing to name.
        if(isErrorNumberException(error) && typeof error.code === 'string') {
            return undefined;
        }
        throw error;
    }
}
