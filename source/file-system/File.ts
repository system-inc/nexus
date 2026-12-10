/*
 * Whole-file and path operations, each answering its result. File is what code calls: each call goes to the file system
 * this work is in (see FileSystem.ts), the machine's own unless the work was handed another, as a test's seal or a file
 * system in memory. Asynchronous variants let the event loop serve other work during file I/O.
 */

// Dependencies - Nexus
import { currentFileSystem } from '@nexus/source/file-system/FileSystem';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';

// What is at a path, as the system tells it. Other is what none of these names, as a door on Solaris.
export type FileKindType =
    'File' | 'Directory' | 'SymbolicLink' | 'NamedPipe' | 'Socket' | 'CharacterDevice' | 'BlockDevice' | 'Other';

export interface FileWriteOptionsInterface {
    // Creates the missing directories above the file first.
    readonly createDirectories?: boolean;
    // The mode of a file the write creates, masked by the process's umask, as the system does. A file already there
    // keeps its own, unless atomic replaces it with a new one.
    readonly permissions?: number;
    // Fails AlreadyExists when something is already at the path, rather than replacing it.
    readonly onlyIfMissing?: boolean;
    // Writes beside the file under a name only this writer holds, then renames it over the file, so a reader sees the
    // old content or the new, never part of it. The file is a new one, so it takes permissions, or the default mode.
    readonly atomic?: boolean;
    /*
     * Flushes the content to disk before the file takes its name, then flushes the directory that holds the name, so a
     * crash after the write answers can lose neither. A directory createDirectories makes is not flushed itself.
     */
    readonly durable?: boolean;
    /*
     * Sets permissions exactly, past the process's umask, through the descriptor the write opened, so a link put at the
     * path afterward can't turn the change onto another file.
     */
    readonly exactPermissions?: boolean;
}

// How FileStream.openWriter and FileDescriptor.openForChild open a file. Either way a file not there is created.
export interface FileOpenOptionsInterface {
    // Adds to the end of what the file holds, rather than emptying it first.
    readonly append?: boolean;
    // Fails AlreadyExists when something is already at the path, rather than opening it.
    readonly onlyIfMissing?: boolean;
    // The mode of a file the open creates, masked by the process's umask, as the system does.
    readonly permissions?: number;
}

export interface FileRealPathOptionsInterface {
    /*
     * Spells each name as the disk holds it, as the system's own realpath does, so a path given in another letter case
     * on a volume that ignores case answers the case on disk. Without it each name keeps the case it was given.
     */
    readonly spelledAsOnDisk?: boolean;
}

// When a file was last read and last changed, in milliseconds since 1970, as File.status answers them, so a status
// from one file sets another's times as it is.
export interface FileTimesInterface {
    readonly accessedAtInMilliseconds: number;
    readonly modifiedAtInMilliseconds: number;
}

// A file's identity on its machine, read exactly: the device that holds it and its inode there. Two paths with the same
// identity name one file, whatever their names.
export interface FileIdentityInterface {
    readonly device: bigint;
    readonly inode: bigint;
}

export interface FileStatusOptionsInterface {
    // Answers for the link itself when false; true, the default, answers for what the link points to.
    readonly followSymbolicLinks?: boolean;
}

export interface FileCopyOptionsInterface {
    // Fails AlreadyExists when something is already at the target, rather than replacing it.
    readonly onlyIfMissing?: boolean;
}

// Which bytes of a file to read: length bytes starting at fromByte, both whole numbers no less than zero.
export interface FileByteRangeInterface {
    readonly fromByte: number;
    readonly length: number;
}

export interface FileStatusInterface {
    readonly type: FileKindType;
    // Taken from the same stat as the kind and permissions, including when a reader holds the file open.
    readonly ownerUserId: number;
    readonly ownerGroupId: number;
    readonly hardLinkCount: number;
    readonly sizeInBytes: number;
    readonly accessedAtInMilliseconds: number;
    readonly modifiedAtInMilliseconds: number;
    // The mode's permission bits, mode & 0o7777.
    readonly permissions: number;
}

// Identity and permissions from the same operating-system call, including when a path is a symlink.
export interface IdentifiedFileStatusInterface extends FileStatusInterface {
    readonly identity: FileIdentityInterface;
}

export interface FileInterface {
    readonly readTextAsynchronously: (path: string) => Promise<FileSystemResultType<{ readonly text: string }>>;
    readonly readBytesAsynchronously: (
        path: string,
    ) => Promise<FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>>;
    readonly moveAsynchronously: (from: string, to: string) => Promise<FileSystemResultType>;
    readonly createHardLinkAsynchronously: (existing: string, path: string) => Promise<FileSystemResultType>;
    readonly removeAsynchronously: (path: string) => Promise<FileSystemResultType<{ readonly removed: boolean }>>;
    // The file's text, read as UTF-8.
    readonly readText: (path: string) => FileSystemResultType<{ readonly text: string }>;
    /*
     * The file's bytes, as Node's Buffer typed as the Uint8Array it is, with no copy. Its memory is a plain ArrayBuffer,
     * never a shared one, so a Blob or a request body takes it as it is.
     */
    readonly readBytes: (path: string) => FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>;
    /*
     * The bytes of one range of the file, read without reading the rest: fewer than length when the file ends first, and
     * none when the range starts at or past its end. A range that isn't whole numbers no less than zero is the caller's
     * defect, so it throws a RangeError.
     */
    readonly readByteRange: (
        path: string,
        range: FileByteRangeInterface,
    ) => FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>;
    // Writes text as UTF-8, or bytes as they are, replacing what the file held.
    readonly write: (
        path: string,
        content: string | Uint8Array,
        options?: FileWriteOptionsInterface,
    ) => FileSystemResultType;
    // Adds to the end of the file, creating it when it isn't there. It never truncates.
    readonly append: (path: string, content: string | Uint8Array) => FileSystemResultType;
    // Whether something is at the path. A path the process may not read answers false, as Node's existsSync does; a
    // caller that must tell the two apart reads File.status's failure.
    readonly exists: (path: string) => boolean;
    // Whether nothing is at the path, the reverse of exists.
    readonly missing: (path: string) => boolean;
    // Whether the process may run what is at the path: it is there and its permissions let this user execute it.
    readonly isExecutable: (path: string) => boolean;
    readonly status: (path: string, options?: FileStatusOptionsInterface) => FileSystemResultType<FileStatusInterface>;
    readonly statusAsynchronously: (
        path: string,
        options?: FileStatusOptionsInterface,
    ) => Promise<FileSystemResultType<IdentifiedFileStatusInterface>>;
    readonly volumeSpaceAsynchronously: (path: string) => Promise<
        FileSystemResultType<{
            readonly blocks: number;
            readonly freeBlocks: number;
            readonly availableBlocks: number;
            readonly blockSize: number;
        }>
    >;
    readonly setPermissionsAsynchronously: (path: string, permissions: number) => Promise<FileSystemResultType>;
    readonly identifiedStatus: (
        path: string,
        options?: FileStatusOptionsInterface,
    ) => FileSystemResultType<IdentifiedFileStatusInterface>;
    // The path with every symbolic link followed and every . and .. resolved.
    readonly realPath: (
        path: string,
        options?: FileRealPathOptionsInterface,
    ) => FileSystemResultType<{ readonly realPath: string }>;
    // Removes a file or a symbolic link. Nothing there succeeds with removed false, since nothing at the path is what
    // the caller wanted; a directory fails IsDirectory.
    readonly remove: (path: string) => FileSystemResultType<{ readonly removed: boolean }>;
    // Renames from to to, replacing a file at to.
    readonly move: (from: string, to: string) => FileSystemResultType;
    readonly copy: (from: string, to: string, options?: FileCopyOptionsInterface) => FileSystemResultType;
    readonly setPermissions: (path: string, permissions: number) => FileSystemResultType;
    // Sets the POSIX owner and group of the file the path names, following a symlink as chown does.
    readonly setOwnership: (path: string, ownerUserId: number, ownerGroupId: number) => FileSystemResultType;
    // Sets when the file at path was last read and last changed, following a symbolic link to what it points at.
    readonly setTimes: (
        path: string,
        times: FileTimesInterface,
        options?: FileStatusOptionsInterface,
    ) => FileSystemResultType;
    // Creates a symbolic link at path that points to target, written as given, so a relative target stays relative.
    readonly createSymbolicLink: (target: string, path: string) => FileSystemResultType;
    /*
     * Gives the file at existing a second name, path: both name the one file, so a write through either is seen through
     * the other. Fails AlreadyExists when something is at path, since a hard link never replaces, and fails Other with
     * `EXDEV` when the two are on different volumes, which a caller may answer with File.copy.
     */
    readonly createHardLink: (existing: string, path: string) => FileSystemResultType;
    // What the symbolic link at path points to, as it was written.
    readonly readSymbolicLink: (path: string) => FileSystemResultType<{ readonly target: string }>;
    /*
     * Flushes what is at path to disk: a file's content, or a directory's names, as after a move or a remove a crash
     * must not undo. A directory the file system can't flush succeeds, since some answer `EINVAL` or `ENOTSUP` for one
     * and keep their names by their own means.
     */
    readonly flushToDisk: (path: string) => FileSystemResultType;
    // A caller acknowledging durable publication must see any refusal to sync the containing directory.
    readonly flushToDiskAsynchronously: (path: string) => Promise<FileSystemResultType>;
    // Shortens a file or extends it with zero bytes to the requested length.
    readonly setSize: (path: string, lengthInBytes: number) => FileSystemResultType;
    // The bytes free to a writer without special privilege on the volume holding path.
    readonly freeBytes: (path: string) => FileSystemResultType<{ readonly freeBytes: number }>;
    // Which file is at the path, exactly, so two paths can be told to name one file or two.
    readonly identity: (
        path: string,
        options?: FileStatusOptionsInterface,
    ) => FileSystemResultType<{ readonly identity: FileIdentityInterface }>;
    // Copies as File.copy does, on a thread of the system's, so the process goes on while a large file copies.
    readonly copyAsynchronously: (
        from: string,
        to: string,
        options?: FileCopyOptionsInterface,
    ) => Promise<FileSystemResultType>;
    /*
     * Writes as File.write does, emptying the file first unless append, on a thread of the system's, so the process
     * goes on while a large file is written.
     */
    readonly writeAsynchronously: (
        path: string,
        content: string | Uint8Array,
        options?: FileOpenOptionsInterface & Pick<FileWriteOptionsInterface, 'exactPermissions' | 'durable'>,
    ) => Promise<FileSystemResultType>;
}

export const File: FileInterface = {
    readText: function(path) {
        return currentFileSystem().file.readText(path);
    },
    readBytes: function(path) {
        return currentFileSystem().file.readBytes(path);
    },
    readByteRange: function(path, range) {
        return currentFileSystem().file.readByteRange(path, range);
    },
    write: function(path, content, options) {
        return currentFileSystem().file.write(path, content, options);
    },
    append: function(path, content) {
        return currentFileSystem().file.append(path, content);
    },
    exists: function(path) {
        return currentFileSystem().file.exists(path);
    },
    missing: function(path) {
        return currentFileSystem().file.missing(path);
    },
    isExecutable: function(path) {
        return currentFileSystem().file.isExecutable(path);
    },
    status: function(path, options) {
        return currentFileSystem().file.status(path, options);
    },
    statusAsynchronously: function(path, options) {
        return currentFileSystem().file.statusAsynchronously(path, options);
    },
    identifiedStatus: function(path, options) {
        return currentFileSystem().file.identifiedStatus(path, options);
    },
    realPath: function(path, options) {
        return currentFileSystem().file.realPath(path, options);
    },
    remove: function(path) {
        return currentFileSystem().file.remove(path);
    },
    move: function(from, to) {
        return currentFileSystem().file.move(from, to);
    },
    copy: function(from, to, options) {
        return currentFileSystem().file.copy(from, to, options);
    },
    setPermissions: function(path, permissions) {
        return currentFileSystem().file.setPermissions(path, permissions);
    },
    setOwnership: function(path, ownerUserId, ownerGroupId) {
        return currentFileSystem().file.setOwnership(path, ownerUserId, ownerGroupId);
    },
    setTimes: function(path, times, options) {
        return currentFileSystem().file.setTimes(path, times, options);
    },
    createSymbolicLink: function(target, path) {
        return currentFileSystem().file.createSymbolicLink(target, path);
    },
    createHardLink: function(existing, path) {
        return currentFileSystem().file.createHardLink(existing, path);
    },
    readSymbolicLink: function(path) {
        return currentFileSystem().file.readSymbolicLink(path);
    },
    flushToDisk: function(path) {
        return currentFileSystem().file.flushToDisk(path);
    },
    setSize: function(path, lengthInBytes) {
        return currentFileSystem().file.setSize(path, lengthInBytes);
    },
    freeBytes: function(path) {
        return currentFileSystem().file.freeBytes(path);
    },
    identity: function(path, options) {
        return currentFileSystem().file.identity(path, options);
    },
    readTextAsynchronously: function(path) {
        return currentFileSystem().file.readTextAsynchronously(path);
    },
    readBytesAsynchronously: function(path) {
        return currentFileSystem().file.readBytesAsynchronously(path);
    },
    moveAsynchronously: function(from, to) {
        return currentFileSystem().file.moveAsynchronously(from, to);
    },
    createHardLinkAsynchronously: function(existing, path) {
        return currentFileSystem().file.createHardLinkAsynchronously(existing, path);
    },
    removeAsynchronously: function(path) {
        return currentFileSystem().file.removeAsynchronously(path);
    },
    volumeSpaceAsynchronously: function(path) {
        return currentFileSystem().file.volumeSpaceAsynchronously(path);
    },
    setPermissionsAsynchronously: function(path, permissions) {
        return currentFileSystem().file.setPermissionsAsynchronously(path, permissions);
    },
    flushToDiskAsynchronously: function(path) {
        return currentFileSystem().file.flushToDiskAsynchronously(path);
    },
    copyAsynchronously: function(from, to, options) {
        return currentFileSystem().file.copyAsynchronously(from, to, options);
    },
    writeAsynchronously: function(path, content, options) {
        return currentFileSystem().file.writeAsynchronously(path, content, options);
    },
};
