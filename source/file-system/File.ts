/*
 * What you do to a file, and the questions you ask of any path, through the house's file system: `File`, each call
 * answering a result in Adamic's host shape (see FileSystemResult.ts) rather than throwing, except `exists` and
 * `missing`, which answer a question. It is the proving ground for Adamic's `adamic:file-system/File`, and every call
 * passes the test's seal first (see FileSystemPolicy.ts). Synchronous, as Adamic's host is today, except a writer's
 * writes, which reach the disk while the process goes on, so a long write in pieces never holds up its event loop.
 */

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { BugError, rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { fileSystemPolicyRefusal } from '@nexus/source/file-system/FileSystemPolicy';
import type {
    FileSystemFailureInterface,
    FileSystemOperationType,
    FileSystemResultType,
} from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailure, fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';

// What is at a path, as the system tells it.
export type FileKindType = 'File' | 'Directory' | 'SymbolicLink' | 'Other';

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
}

// How File.openWriter and File.openForChild open a file. Either way a file not there is created.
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

// A file open for writing in pieces, closed by the caller that opened it.
export interface FileWriterInterface {
    /*
     * Adds content after what came before it: text as UTF-8, bytes as they are. The write reaches the disk while the
     * process goes on, and a failure is kept for close to answer, so after one the rest is let go. Writing to a closed
     * writer is the caller's defect, so it throws.
     */
    readonly write: (content: string | Uint8Array) => void;
    /*
     * Ends the writer once what was written has reached the file, and answers the first failure a write met, or
     * Success. Called again, it answers the same.
     */
    readonly close: () => Promise<FileSystemResultType>;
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

// What a watch tells its caller.
export interface FileWatchHandlersInterface {
    /*
     * Told each change at the path. For a directory, name is the entry inside it that changed, when the system says
     * which; for a file it is the file's own name, or undefined.
     */
    readonly changed: (name: string | undefined) => void;
    /*
     * Told once when the watch ends by itself, as when what it watched is removed or renamed on a system that ends the
     * watch for it. The watch is stopped by then. Absent, the end is let go quietly.
     */
    readonly ended?: (failure: FileSystemFailureInterface) => void;
}

// A watch in progress, stopped by its caller when it no longer needs to hear.
export interface FileWatcherInterface {
    readonly stop: () => void;
}

export interface FileStatusInterface {
    readonly type: FileKindType;
    readonly sizeInBytes: number;
    readonly accessedAtInMilliseconds: number;
    readonly modifiedAtInMilliseconds: number;
    // The mode's permission bits, mode & 0o7777.
    readonly permissions: number;
}

export interface FileInterface {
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
    // Sets when the file at path was last read and last changed, following a symbolic link to what it points at.
    readonly setTimes: (path: string, times: FileTimesInterface) => FileSystemResultType;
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
     * Watches a file or a directory for changes, telling handlers each one until the watcher is stopped. Fails Missing
     * when nothing is at the path to watch.
     */
    readonly watch: (
        path: string,
        handlers: FileWatchHandlersInterface,
    ) => FileSystemResultType<{ readonly watcher: FileWatcherInterface }>;
    /*
     * Flushes what is at path to disk: a file's content, or a directory's names, as after a move or a remove a crash
     * must not undo. A directory the file system can't flush succeeds, since some answer `EINVAL` or `ENOTSUP` for one
     * and keep their names by their own means.
     */
    readonly flushToDisk: (path: string) => FileSystemResultType;
    // The bytes free to a writer without special privilege on the volume holding path.
    readonly freeBytes: (path: string) => FileSystemResultType<{ readonly freeBytes: number }>;
    /*
     * Opens the file for writing in pieces, emptying it first unless append. The open answers at once, so a missing
     * directory or a refused permission is a failure here rather than later; what the writer meets after is answered by
     * its close.
     */
    readonly openWriter: (
        path: string,
        options?: FileOpenOptionsInterface,
    ) => FileSystemResultType<{ readonly writer: FileWriterInterface }>;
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
}

// Reads length bytes at fromByte from an open descriptor, as many as the file holds, into one array.
function readRangeFromDescriptor(descriptor: number, range: FileByteRangeInterface): Uint8Array<ArrayBuffer> {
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
function eventFailure(error: unknown, operation: FileSystemOperationType, path: string): FileSystemFailureInterface {
    if(isErrorNumberException(error) && typeof error.code === 'string') {
        return fileSystemFailure(error, operation, path);
    }
    return fileSystemFailureOf({ failure: 'Other', code: undefined, operation, path });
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

// The flags an open takes for its options: write or append, and exclusive for onlyIfMissing.
function openFlags(options: FileOpenOptionsInterface | undefined): string {
    return `${options?.append === true ? 'a' : 'w'}${options?.onlyIfMissing === true ? 'x' : ''}`;
}

/*
 * Writes content into a new file at path through a descriptor, flushing it to disk when durable, and fails `EEXIST`
 * when something is already there. A file it created and couldn't finish is removed, so no one later takes it for a
 * whole one.
 */
function writeNewFile(
    path: string,
    content: string | Uint8Array,
    permissions: number | undefined,
    durable: boolean,
): void {
    const descriptor = NodeFileSystem.openSync(path, 'wx', permissions);
    let written = false;
    try {
        NodeFileSystem.writeFileSync(descriptor, content);
        if(durable) {
            NodeFileSystem.fsyncSync(descriptor);
        }
        written = true;
    }
    finally {
        NodeFileSystem.closeSync(descriptor);
        if(!written) {
            NodeFileSystem.rmSync(path, { force: true });
        }
    }
}

// Writes content over what the file at path holds, or into a new one, flushing it to disk before it answers.
function writeDurablyInPlace(path: string, content: string | Uint8Array, options: FileWriteOptionsInterface): void {
    if(options.onlyIfMissing === true) {
        writeNewFile(path, content, options.permissions, true);
    }
    else {
        const descriptor = NodeFileSystem.openSync(path, 'w', options.permissions);
        try {
            NodeFileSystem.writeFileSync(descriptor, content);
            NodeFileSystem.fsyncSync(descriptor);
        }
        finally {
            NodeFileSystem.closeSync(descriptor);
        }
    }
    flushDirectory(NodePath.dirname(path));
}

// The kind of what a status describes.
function kindOf(status: NodeFileSystem.Stats): FileKindType {
    if(status.isFile()) {
        return 'File';
    }
    if(status.isDirectory()) {
        return 'Directory';
    }
    return status.isSymbolicLink() ? 'SymbolicLink' : 'Other';
}

// Whether a directory is at the path itself, a symbolic link not followed, for File.remove to name what it met.
function isDirectoryAt(path: string): boolean {
    try {
        return NodeFileSystem.lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;
    }
    catch(error) {
        // A path the system can't look at, as one through a file or a loop of links, holds no directory to name.
        if(isErrorNumberException(error) && typeof error.code === 'string') {
            return false;
        }
        throw error;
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
        writeNewFile(writingPath, content, options.permissions, options.durable === true);
        if(options.onlyIfMissing === true) {
            NodeFileSystem.linkSync(writingPath, path);
            NodeFileSystem.rmSync(writingPath, { force: true });
        }
        else {
            NodeFileSystem.renameSync(writingPath, path);
        }
        if(options.durable === true) {
            flushDirectory(NodePath.dirname(path));
        }
    }
    catch(error) {
        NodeFileSystem.rmSync(writingPath, { force: true });
        throw error;
    }
}

export const File: FileInterface = {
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
        if(
            !Number.isSafeInteger(range.fromByte) ||
            !Number.isSafeInteger(range.length) ||
            range.fromByte < 0 ||
            range.length < 0
        ) {
            throw new RangeError(
                `File.readByteRange takes whole numbers no less than zero, not ${String(range.fromByte)} and ${String(range.length)}`,
            );
        }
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
                NodeFileSystem.mkdirSync(NodePath.dirname(path), { recursive: true });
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
            else if(options?.durable === true) {
                writeDurablyInPlace(path, content, options);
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
                isDirectoryAt(path)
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
    setTimes: function(path: string, times: FileTimesInterface): FileSystemResultType {
        const refusal = fileSystemPolicyRefusal('Write', 'File.setTimes', 'SetTimes', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            // utimes takes seconds, so a time that isn't a whole or half second may read back off by under a microsecond.
            NodeFileSystem.utimesSync(
                path,
                times.accessedAtInMilliseconds / 1000,
                times.modifiedAtInMilliseconds / 1000,
            );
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
    watch: function(
        path: string,
        handlers: FileWatchHandlersInterface,
    ): FileSystemResultType<{ readonly watcher: FileWatcherInterface }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.watch', 'Watch', path);
        if(refusal !== undefined) {
            return refusal;
        }
        let watching: NodeFileSystem.FSWatcher;
        try {
            watching = NodeFileSystem.watch(path, { recursive: false }, function(eventType, name) {
                handlers.changed(name ?? undefined);
            });
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Watch', path);
        }
        let stopped = false;
        const stop = function(): void {
            if(!stopped) {
                stopped = true;
                watching.close();
            }
        };
        // A watch's error comes as an event, which with no listener would end this process.
        watching.on('error', function(error) {
            stop();
            handlers.ended?.(eventFailure(error, 'Watch', path));
        });
        return { outcome: 'Success', watcher: { stop } };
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
                isDirectoryAt(path)
            ) {
                return { outcome: 'Success' };
            }
            return fileSystemFailure(error, 'Flush', path);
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
    openWriter: function(
        path: string,
        options?: FileOpenOptionsInterface,
    ): FileSystemResultType<{ readonly writer: FileWriterInterface }> {
        const operation = options?.append === true ? 'Append' : 'Write';
        const refusal = fileSystemPolicyRefusal('Write', 'File.openWriter', operation, path);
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
        // The stream owns the descriptor from here, and closes it when it ends or fails.
        const stream = NodeFileSystem.createWriteStream(path, { fd: descriptor });
        let failure: FileSystemFailureInterface | undefined;
        let closing = false;
        // A stream's error comes as an event, which with no listener would end this process.
        stream.on('error', function(error) {
            failure ??= eventFailure(error, operation, path);
        });
        const closed = new Promise<FileSystemResultType>(function(resolve) {
            stream.once('close', function() {
                resolve(failure ?? { outcome: 'Success' });
            });
        });
        return {
            outcome: 'Success',
            writer: {
                write: function(content: string | Uint8Array): void {
                    if(closing) {
                        throw new BugError(`File.openWriter: wrote to ${path} after its writer was closed`);
                    }
                    if(failure === undefined) {
                        stream.write(content);
                    }
                },
                close: function(): Promise<FileSystemResultType> {
                    if(!closing) {
                        closing = true;
                        stream.end();
                    }
                    return closed;
                },
            },
        };
    },
    openForChild: function<Started>(
        path: string,
        start: (descriptor: number) => Started,
        options?: FileOpenOptionsInterface,
    ): FileSystemResultType<{ readonly started: Started }> {
        const operation = options?.append === true ? 'Append' : 'Write';
        const refusal = fileSystemPolicyRefusal('Write', 'File.openForChild', operation, path);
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
};
