// Whole-file and path operations. Each call checks the case's filesystem policy and answers with its result.
// Asynchronous variants let the event loop serve other work during file I/O.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { BugError, rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { AsynchronousFileOperations } from '@nexus/source/file-system/AsynchronousFileOperations';
import {
    identifiedStatusOf,
    kindAt,
    kindOf,
    openFlags,
    readRangeFromDescriptor,
    refuseBadRange,
} from '@nexus/source/file-system/FileHandleOperations';
import { fileSystemPolicyRefusal } from '@nexus/source/file-system/FileSystemPolicy';
import { fileSystemFailure, type FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';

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

// The codes a file system answers when it can't flush a directory, which keeps its names by its own means.
const directoryFlushRefusals = new Set(['EINVAL', 'ENOTSUP', 'EPERM', 'EISDIR']);

/*
 * Flushes what is at path to disk through a descriptor of its own. The open doesn't wait, so a named pipe at the path
 * answers at once rather than holding the process until something writes to it.
 */
function flushPath(path: string): void {
    const descriptor = NodeFileSystem.openSync(
        path,
        NodeFileSystem.constants.O_RDONLY | NodeFileSystem.constants.O_NONBLOCK,
    );
    try {
        NodeFileSystem.fsyncSync(descriptor);
    }
    finally {
        NodeFileSystem.closeSync(descriptor);
    }
}

// Flushes a directory's names to disk, letting go of a file system that can't flush a directory.
function flushDirectory(directory: string): void {
    try {
        flushPath(directory);
    }
    catch(error) {
        if(isErrorNumberException(error) && typeof error.code === 'string' && directoryFlushRefusals.has(error.code)) {
            return;
        }
        throw error;
    }
}

// Writes content through an open descriptor, then sets exact permissions and flushes it to disk when asked.
function writeThroughDescriptor(
    descriptor: number,
    content: string | Uint8Array,
    options: FileWriteOptionsInterface,
): void {
    NodeFileSystem.writeFileSync(descriptor, content);
    if(options.exactPermissions === true && options.permissions !== undefined) {
        NodeFileSystem.fchmodSync(descriptor, options.permissions);
    }
    if(options.durable === true) {
        NodeFileSystem.fsyncSync(descriptor);
    }
}

/*
 * Writes content into a new file at path through a descriptor, flushing it to disk when durable, and fails `EEXIST`
 * when something is already there. A file it created and couldn't finish is removed, so no one later takes it for a
 * whole one.
 */
function writeNewFile(path: string, content: string | Uint8Array, options: FileWriteOptionsInterface): void {
    const descriptor = NodeFileSystem.openSync(path, 'wx', options.permissions);
    let written = false;
    try {
        writeThroughDescriptor(descriptor, content, options);
        written = true;
    }
    finally {
        NodeFileSystem.closeSync(descriptor);
        if(!written) {
            NodeFileSystem.rmSync(path, { force: true });
        }
    }
}

/*
 * Writes content over what the file at path holds, or into a new one, through a descriptor of its own, for a write that
 * sets exact permissions or flushes to disk before it answers, and then its directory when durable.
 */
function writeInPlace(path: string, content: string | Uint8Array, options: FileWriteOptionsInterface): void {
    if(options.onlyIfMissing === true) {
        writeNewFile(path, content, options);
    }
    else {
        const descriptor = NodeFileSystem.openSync(path, 'w', options.permissions);
        try {
            writeThroughDescriptor(descriptor, content, options);
        }
        finally {
            NodeFileSystem.closeSync(descriptor);
        }
    }
    if(options.durable === true) {
        flushDirectory(Path.directory(path || '.'));
    }
}

/*
 * Writes content beside path under a name only this writer holds, the process's id and a random UUID, then renames it
 * over path, or for onlyIfMissing links it there, which fails `EEXIST` when something is already at path. A name shared
 * between writers would let one rename the other's half-written file into place. When durable, the writing file is
 * flushed before it takes path's name and the directory after. The writing file is removed when anything fails.
 */
function writeAtomically(path: string, content: string | Uint8Array, options: FileWriteOptionsInterface): void {
    const writingPath = `${path}.${String(process.pid)}.${crypto.randomUUID()}.writing`;
    try {
        writeNewFile(writingPath, content, options);
        if(options.onlyIfMissing === true) {
            NodeFileSystem.linkSync(writingPath, path);
            NodeFileSystem.rmSync(writingPath, { force: true });
        }
        else {
            NodeFileSystem.renameSync(writingPath, path);
        }
        if(options.durable === true) {
            flushDirectory(Path.directory(path || '.'));
        }
    }
    catch(error) {
        NodeFileSystem.rmSync(writingPath, { force: true });
        throw error;
    }
}

export const File: FileInterface = {
    ...AsynchronousFileOperations,
    readText: function(path: string): FileSystemResultType<{ readonly text: string }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.readText', 'Read', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            return { outcome: 'Success', text: NodeFileSystem.readFileSync(path, 'utf8') };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', path);
        }
    },
    readBytes: function(path: string): FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.readBytes', 'Read', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            return { outcome: 'Success', bytes: NodeFileSystem.readFileSync(path) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', path);
        }
    },
    readByteRange: function(
        path: string,
        range: FileByteRangeInterface,
    ): FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }> {
        refuseBadRange('File.readByteRange', range);
        const refusal = fileSystemPolicyRefusal('Read', 'File.readByteRange', 'Read', path);
        if(refusal !== undefined) {
            return refusal;
        }
        let descriptor: number;
        try {
            descriptor = NodeFileSystem.openSync(path, 'r');
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', path);
        }
        try {
            return { outcome: 'Success', bytes: readRangeFromDescriptor(descriptor, range) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', path);
        }
        finally {
            NodeFileSystem.closeSync(descriptor);
        }
    },
    write: function(
        path: string,
        content: string | Uint8Array,
        options?: FileWriteOptionsInterface,
    ): FileSystemResultType {
        const refusal = fileSystemPolicyRefusal('Write', 'File.write', 'Write', path);
        if(refusal !== undefined) {
            return refusal;
        }
        if(options?.createDirectories === true) {
            try {
                NodeFileSystem.mkdirSync(Path.directory(path || '.'), { recursive: true });
            }
            catch(error) {
                rethrowIfBug(error);
                // A recursive mkdir meets `EEXIST` only where a file stands in a directory's place.
                return fileSystemFailure(error, 'Write', path, {
                    codeMeanings: { EEXIST: 'NotDirectory', ENOTDIR: 'NotDirectory' },
                });
            }
        }
        try {
            if(options?.atomic === true) {
                writeAtomically(path, content, options);
            }
            else if(options?.durable === true || options?.exactPermissions === true) {
                writeInPlace(path, content, options);
            }
            else {
                NodeFileSystem.writeFileSync(path, content, {
                    ...(options?.onlyIfMissing === true ? { flag: 'wx' } : {}),
                    ...(options?.permissions === undefined ? {} : { mode: options.permissions }),
                });
            }
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Write', path);
        }
    },
    append: function(path: string, content: string | Uint8Array): FileSystemResultType {
        const refusal = fileSystemPolicyRefusal('Write', 'File.append', 'Append', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            NodeFileSystem.appendFileSync(path, content);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Append', path);
        }
    },
    exists: function(path: string): boolean {
        if(fileSystemPolicyRefusal('Read', 'File.exists', 'LookFor', path) !== undefined) {
            return false;
        }
        return NodeFileSystem.existsSync(path);
    },
    missing: function(path: string): boolean {
        if(fileSystemPolicyRefusal('Read', 'File.missing', 'LookFor', path) !== undefined) {
            return true;
        }
        return !NodeFileSystem.existsSync(path);
    },
    isExecutable: function(path: string): boolean {
        if(fileSystemPolicyRefusal('Read', 'File.isExecutable', 'LookFor', path) !== undefined) {
            return false;
        }
        try {
            NodeFileSystem.accessSync(path, NodeFileSystem.constants.X_OK);
            return true;
        }
        catch(error) {
            // access answers a path that isn't there, or can't be run, with a code; anything else is a defect.
            if(!isErrorNumberException(error) || typeof error.code !== 'string') {
                throw error;
            }
            return false;
        }
    },
    status: function(path: string, options?: FileStatusOptionsInterface): FileSystemResultType<FileStatusInterface> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.status', 'ReadStatus', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            const status =
                options?.followSymbolicLinks === false ? NodeFileSystem.lstatSync(path) : NodeFileSystem.statSync(path);
            return {
                outcome: 'Success',
                type: kindOf(status),
                ownerUserId: status.uid,
                ownerGroupId: status.gid,
                hardLinkCount: status.nlink,
                sizeInBytes: status.size,
                accessedAtInMilliseconds: status.atimeMs,
                modifiedAtInMilliseconds: status.mtimeMs,
                permissions: status.mode & 0o7777,
            };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'ReadStatus', path);
        }
    },
    statusAsynchronously: async function(path, options) {
        const refusal = fileSystemPolicyRefusal('Read', 'File.statusAsynchronously', 'ReadStatus', path);
        if(refusal !== undefined) return refusal;
        try {
            return identifiedStatusOf(
                options?.followSymbolicLinks === false
                    ? await NodeFileSystem.promises.lstat(path, { bigint: true })
                    : await NodeFileSystem.promises.stat(path, { bigint: true }),
            );
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'ReadStatus', path);
        }
    },
    identifiedStatus: function(path, options) {
        const refusal = fileSystemPolicyRefusal('Read', 'File.identifiedStatus', 'ReadStatus', path);
        if(refusal !== undefined) return refusal;
        try {
            return identifiedStatusOf(
                options?.followSymbolicLinks === false
                    ? NodeFileSystem.lstatSync(path, { bigint: true })
                    : NodeFileSystem.statSync(path, { bigint: true }),
            );
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'ReadStatus', path);
        }
    },
    realPath: function(
        path: string,
        options?: FileRealPathOptionsInterface,
    ): FileSystemResultType<{ readonly realPath: string }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.realPath', 'Resolve', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            // Node's own realpath walks the path name by name and keeps each as given; the system's asks the disk.
            const realPath =
                options?.spelledAsOnDisk === true
                    ? NodeFileSystem.realpathSync.native(path)
                    : NodeFileSystem.realpathSync(path);
            return { outcome: 'Success', realPath };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Resolve', path);
        }
    },
    remove: function(path: string): FileSystemResultType<{ readonly removed: boolean }> {
        const refusal = fileSystemPolicyRefusal('Write', 'File.remove', 'Remove', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            NodeFileSystem.unlinkSync(path);
            return { outcome: 'Success', removed: true };
        }
        catch(error) {
            rethrowIfBug(error);
            if(isErrorNumberException(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
                return { outcome: 'Success', removed: false };
            }
            // unlink answers a directory with `EPERM` on macOS and `EISDIR` on Linux, so what is there decides the kind.
            if(
                isErrorNumberException(error) &&
                (error.code === 'EPERM' || error.code === 'EISDIR') &&
                kindAt(path) === 'Directory'
            ) {
                return fileSystemFailure(error, 'Remove', path, { codeMeanings: { [error.code]: 'IsDirectory' } });
            }
            return fileSystemFailure(error, 'Remove', path);
        }
    },
    move: function(from: string, to: string): FileSystemResultType {
        const refusal =
            fileSystemPolicyRefusal('Write', 'File.move', 'Move', from) ??
            fileSystemPolicyRefusal('Write', 'File.move', 'Move', to);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            NodeFileSystem.renameSync(from, to);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Move', from, { target: to });
        }
    },
    copy: function(from: string, to: string, options?: FileCopyOptionsInterface): FileSystemResultType {
        const refusal =
            fileSystemPolicyRefusal('Read', 'File.copy', 'Copy', from) ??
            fileSystemPolicyRefusal('Write', 'File.copy', 'Copy', to);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            NodeFileSystem.copyFileSync(
                from,
                to,
                options?.onlyIfMissing === true ? NodeFileSystem.constants.COPYFILE_EXCL : 0,
            );
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Copy', from, { target: to });
        }
    },
    setPermissions: function(path: string, permissions: number): FileSystemResultType {
        const refusal = fileSystemPolicyRefusal('Write', 'File.setPermissions', 'SetPermissions', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            NodeFileSystem.chmodSync(path, permissions);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'SetPermissions', path);
        }
    },
    setOwnership: function(path: string, ownerUserId: number, ownerGroupId: number): FileSystemResultType {
        const refusal = fileSystemPolicyRefusal('Write', 'File.setOwnership', 'SetOwnership', path);
        if(refusal !== undefined) return refusal;
        try {
            NodeFileSystem.chownSync(path, ownerUserId, ownerGroupId);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'SetOwnership', path);
        }
    },
    setTimes: function(
        path: string,
        times: FileTimesInterface,
        options?: FileStatusOptionsInterface,
    ): FileSystemResultType {
        const refusal = fileSystemPolicyRefusal('Write', 'File.setTimes', 'SetTimes', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            // utimes takes seconds, so a time that isn't a whole or half second may read back off by under a microsecond.
            const setTimes =
                options?.followSymbolicLinks === false ? NodeFileSystem.lutimesSync : NodeFileSystem.utimesSync;
            setTimes(path, times.accessedAtInMilliseconds / 1000, times.modifiedAtInMilliseconds / 1000);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'SetTimes', path);
        }
    },
    createSymbolicLink: function(target: string, path: string): FileSystemResultType {
        const refusal = fileSystemPolicyRefusal('Write', 'File.createSymbolicLink', 'Link', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            NodeFileSystem.symlinkSync(target, path);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Link', path, { target });
        }
    },
    createHardLink: function(existing: string, path: string): FileSystemResultType {
        // Both ends are judged as writes, since a write through the new name changes the file the existing one names.
        const refusal =
            fileSystemPolicyRefusal('Write', 'File.createHardLink', 'Link', existing) ??
            fileSystemPolicyRefusal('Write', 'File.createHardLink', 'Link', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            NodeFileSystem.linkSync(existing, path);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Link', path, { target: existing });
        }
    },
    readSymbolicLink: function(path: string): FileSystemResultType<{ readonly target: string }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.readSymbolicLink', 'ReadLink', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            return { outcome: 'Success', target: NodeFileSystem.readlinkSync(path) };
        }
        catch(error) {
            rethrowIfBug(error);
            // readlink answers `EINVAL` for a path that is there but isn't a link.
            return fileSystemFailure(error, 'ReadLink', path, { codeMeanings: { EINVAL: 'Other' } });
        }
    },
    flushToDisk: function(path: string): FileSystemResultType {
        const refusal = fileSystemPolicyRefusal('Write', 'File.flushToDisk', 'Flush', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            flushPath(path);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            if(
                isErrorNumberException(error) &&
                typeof error.code === 'string' &&
                directoryFlushRefusals.has(error.code) &&
                kindAt(path) === 'Directory'
            ) {
                return { outcome: 'Success' };
            }
            return fileSystemFailure(error, 'Flush', path);
        }
    },
    setSize: function(path, lengthInBytes) {
        if(!Number.isSafeInteger(lengthInBytes) || lengthInBytes < 0)
            throw new RangeError('File.setSize needs a nonnegative integer length');
        const refusal = fileSystemPolicyRefusal('Write', 'File.setSize', 'Write', path);
        if(refusal !== undefined) return refusal;
        try {
            NodeFileSystem.truncateSync(path, lengthInBytes);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Write', path);
        }
    },
    freeBytes: function(path: string): FileSystemResultType<{ readonly freeBytes: number }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.freeBytes', 'ReadFreeSpace', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            const volume = NodeFileSystem.statfsSync(path);
            // bavail leaves out the blocks the system keeps for its superuser, which bfree counts.
            return { outcome: 'Success', freeBytes: volume.bavail * volume.bsize };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'ReadFreeSpace', path);
        }
    },
    identity: function(
        path: string,
        options?: FileStatusOptionsInterface,
    ): FileSystemResultType<{ readonly identity: FileIdentityInterface }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.identity', 'ReadStatus', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            // Read as bigints, since an inode past 2^53 would round as a number and two files could read as one.
            const status =
                options?.followSymbolicLinks === false
                    ? NodeFileSystem.lstatSync(path, { bigint: true })
                    : NodeFileSystem.statSync(path, { bigint: true });
            return { outcome: 'Success', identity: { device: status.dev, inode: status.ino } };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'ReadStatus', path);
        }
    },
    writeAsynchronously: async function(
        path: string,
        content: string | Uint8Array,
        options?: FileOpenOptionsInterface & Pick<FileWriteOptionsInterface, 'exactPermissions' | 'durable'>,
    ): Promise<FileSystemResultType> {
        const operation = options?.append === true ? 'Append' : 'Write';
        const refusal = fileSystemPolicyRefusal('Write', 'File.writeAsynchronously', operation, path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            if(options?.durable || options?.exactPermissions) {
                if(options.exactPermissions && options.permissions === undefined) {
                    throw new BugError('File.writeAsynchronously: exact permissions need a mode');
                }
                const handle = await NodeFileSystem.promises.open(path, openFlags(options), options.permissions);
                try {
                    if(options.exactPermissions && options.permissions !== undefined)
                        await handle.chmod(options.permissions);
                    await handle.writeFile(content);
                    if(options.durable) await handle.sync();
                }
                finally {
                    await handle.close();
                }
                if(options.durable) return await File.flushToDiskAsynchronously(Path.directory(path || '.'));
                return { outcome: 'Success' };
            }
            await NodeFileSystem.promises.writeFile(path, content, {
                flag: openFlags(options),
                ...(options?.permissions === undefined ? {} : { mode: options.permissions }),
            });
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, operation, path);
        }
    },
};
