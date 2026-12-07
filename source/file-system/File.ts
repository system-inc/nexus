/*
 * What you do to a file, and the questions you ask of any path, through the house's file system: `File`, each call
 * answering a result in Adamic's host shape (see FileSystemResult.ts) rather than throwing, except `exists` and
 * `missing`, which answer a question. It is the proving ground for Adamic's `adamic:file-system/File`, and every call
 * passes the test's seal first (see FileSystemPolicy.ts). Synchronous, as Adamic's host is today, except a writer's
 * writes, a read in pieces and a copy in the background, which go on while the process does, so a long one never holds
 * up its event loop.
 */

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { BugError, rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { fileSystemPolicyRefusal } from '@nexus/source/file-system/FileSystemPolicy';
import type {
    FileSystemFailureInterface,
    FileSystemOperationType,
    FileSystemResultType,
} from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailure, fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';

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

// A file open for adding to its end in order, which can cut what it holds back to an earlier length; closed by its owner.
export interface FileAppenderInterface {
    /*
     * Adds content at the end, text as UTF-8 and bytes as they are, before it answers. A failure leaves the length at what
     * did reach the file.
     */
    readonly append: (content: string | Uint8Array) => FileSystemResultType;
    /*
     * Cuts the file back to lengthInBytes, and the next append goes on from there. A length that isn't a whole number
     * between zero and the length now is the caller's defect, so it throws a RangeError.
     */
    readonly cutBackTo: (lengthInBytes: number) => FileSystemResultType;
    // How long the file is, as this appender has added to it and cut it.
    readonly lengthInBytes: () => number;
    // Closes the file; called again, it answers Success. Appending or cutting after is the caller's defect, so it throws.
    readonly close: () => FileSystemResultType;
}

// A file open for reading at chosen places, through one descriptor, closed by its owner.
export interface FileReaderInterface {
    /*
     * The bytes of one range, as File.readByteRange reads them: fewer than length when the file ends first, none from at
     * or past its end. A range that isn't whole numbers no less than zero, or a read after close, is the caller's
     * defect, so it throws.
     */
    readonly readRange: (
        range: FileByteRangeInterface,
    ) => FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>;
    // How long the file is now. Asking after close is the caller's defect, so it throws.
    readonly sizeInBytes: () => FileSystemResultType<{ readonly sizeInBytes: number }>;
    /*
     * The status of what this reader holds open, as File.statusOfDescriptor answers it, so what was opened is judged
     * rather than whatever the path names since. Asking after close is the caller's defect, so it throws.
     */
    readonly status: () => FileSystemResultType<FileStatusInterface & { readonly identity: FileIdentityInterface }>;
    // Closes the file. A close the system refuses is let go, since nothing was written.
    readonly close: () => void;
}

// A file's identity on its machine, read exactly: the device that holds it and its inode there. Two paths with the same
// identity name one file, whatever their names.
export interface FileIdentityInterface {
    readonly device: bigint;
    readonly inode: bigint;
}

export interface FileReadInPiecesOptionsInterface {
    // The most bytes one piece holds, a whole number above zero: 64 KiB unless given.
    readonly pieceSizeInBytes?: number;
}

export interface FileNamedPipeCreateOptionsInterface {
    // The pipe's mode, exactly as given, since the system's mkfifo sets it past the process's umask.
    readonly permissions?: number;
}

export interface FilePipeWriteOptionsInterface {
    /*
     * Opens even when nothing reads the pipe yet, by holding a read end of its own, so what is written waits in the pipe
     * for a reader to come, and a reader never sees the pipe end while this writer holds it.
     */
    readonly evenWithoutReader?: boolean;
}

// A named pipe open for writing, closed by its owner.
export interface FilePipeWriterInterface {
    /*
     * Puts content in the pipe without waiting, text as UTF-8 and bytes as they are, and answers how many bytes went in:
     * fewer than the content's when the pipe had room for only part. A pipe with no room fails Other with `EAGAIN`.
     * Writing after close is the caller's defect, so it throws.
     */
    readonly write: (content: string | Uint8Array) => FileSystemResultType<{ readonly writtenBytes: number }>;
    // Closes this end. A close the system refuses is let go, since the process's exit takes the descriptor back anyway.
    readonly close: () => void;
}

// A named pipe open for reading, closed by its owner.
export interface FilePipeReaderInterface {
    /*
     * What has reached the pipe since the last read, without waiting: no bytes when nothing has. Reading after close is
     * the caller's defect, so it throws.
     */
    readonly read: () => FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>;
    // Closes this end. A close the system refuses is let go, since the process's exit takes the descriptor back anyway.
    readonly close: () => void;
}

export interface FileStatusOptionsInterface {
    // Answers for the link itself when false; true, the default, answers for what the link points to.
    readonly followSymbolicLinks?: boolean;
}

// How File.openReader opens a file.
export interface FileReaderOpenOptionsInterface {
    /*
     * Fails IsSymbolicLink when false and a link is at the path, opened with `O_NOFOLLOW`, so a link put there after the
     * path was looked at is refused rather than read through. A link in a directory above the path is still followed.
     * True, the default, opens what a link points to.
     */
    readonly followSymbolicLinks?: boolean;
    /*
     * Opens with `O_NONBLOCK`, so a named pipe nothing writes to answers at once rather than holding the process until
     * something does. A regular file reads as it would without it.
     */
    readonly withoutBlocking?: boolean;
}

export interface FileWatchOptionsInterface {
    /*
     * Hears every directory below a watched directory too, naming a change by its path below the watched one, as
     * 'a/b.ts'. Node watches this way through the system's own on macOS and Windows, and on Linux since Node 20 by
     * watching each directory below; on any other system the watch throws, Node's refusal of a feature it lacks.
     */
    readonly recursive?: boolean;
    /*
     * Keeps the process running while the watch goes on when true, the default; false lets the process end with the
     * watch still on, as a service that watches beside its real work wants.
     */
    readonly persistent?: boolean;
}

/*
 * What a change at a watched path was, as the system tells it: Renamed when a name came or went, as a file created,
 * removed or renamed, which for a watched file means its name no longer names what was watched; Changed when the
 * content or the status of what is there changed. macOS folds a rename made close behind a write into one event, which
 * Node says as Changed, under the new name when the system gives it, so a caller that must not miss a rename also asks
 * whether the name it watched still names the file.
 */
export type FileWatchChangeType = 'Changed' | 'Renamed';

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
     * Told each change at the path. For a directory, name is the entry inside it that changed, or with recursive its
     * path below the directory, when the system says which; for a file it is the file's own name, or undefined. change
     * says what kind of change it was.
     */
    readonly changed: (name: string | undefined, change: FileWatchChangeType) => void;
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
        options?: FileWatchOptionsInterface,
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
    // Which file is at the path, exactly, so two paths can be told to name one file or two.
    readonly identity: (
        path: string,
        options?: FileStatusOptionsInterface,
    ) => FileSystemResultType<{ readonly identity: FileIdentityInterface }>;
    /*
     * Reads the file a piece at a time, in order, handing each to eachPiece, so a file of any size never sits in memory
     * whole. A piece eachPiece answers with a promise is waited on before the next is read, so a slow consumer slows the
     * read rather than letting pieces pile up. Answers Success once the last piece is handed over, or the failure that
     * stopped the read; what eachPiece throws goes on up, as its own.
     */
    readonly readInPieces: (
        path: string,
        eachPiece: (bytes: Uint8Array<ArrayBuffer>) => void | Promise<void>,
        options?: FileReadInPiecesOptionsInterface,
    ) => Promise<FileSystemResultType>;
    /*
     * Reads the file as UTF-8 a line at a time, in order, handing each to eachLine without its line feed, or the carriage
     * return before one, and the text after the last line feed as a last line when there is any. Answers as readInPieces
     * does.
     */
    readonly readLines: (
        path: string,
        eachLine: (line: string) => void,
        options?: FileReadInPiecesOptionsInterface,
    ) => Promise<FileSystemResultType>;
    // Copies as File.copy does, on a thread of the system's, so the process goes on while a large file copies.
    readonly copyInBackground: (
        from: string,
        to: string,
        options?: FileCopyOptionsInterface,
    ) => Promise<FileSystemResultType>;
    // Opens the file to add to its end in order and cut back, emptying it first unless append.
    readonly openAppender: (
        path: string,
        options?: FileOpenOptionsInterface,
    ) => FileSystemResultType<{ readonly appender: FileAppenderInterface }>;
    /*
     * Creates a named pipe at the path, through the system's mkfifo, since Node makes none. Fails AlreadyExists when
     * something is already there, and Missing when the directory above isn't.
     */
    readonly createNamedPipe: (path: string, options?: FileNamedPipeCreateOptionsInterface) => FileSystemResultType;
    /*
     * Opens the named pipe at the path for writing without waiting. Fails NoReader when nothing holds it open to read,
     * unless evenWithoutReader; Missing when nothing is there; NotNamedPipe when something else is.
     */
    readonly openPipeForWriting: (
        path: string,
        options?: FilePipeWriteOptionsInterface,
    ) => FileSystemResultType<{ readonly pipe: FilePipeWriterInterface }>;
    // Opens the named pipe at the path for reading without waiting, whether or not anything writes to it.
    readonly openPipeForReading: (path: string) => FileSystemResultType<{ readonly pipe: FilePipeReaderInterface }>;
    /*
     * Opens the file to read ranges of it through one descriptor, as a pack read at many places needs, and to ask the
     * status of what it opened.
     */
    readonly openReader: (
        path: string,
        options?: FileReaderOpenOptionsInterface,
    ) => FileSystemResultType<{ readonly reader: FileReaderInterface }>;
    /*
     * Writes as File.write does, emptying the file first unless append, on a thread of the system's, so the process
     * goes on while a large file is written.
     */
    readonly writeInBackground: (
        path: string,
        content: string | Uint8Array,
        options?: FileOpenOptionsInterface,
    ) => Promise<FileSystemResultType>;
    /*
     * The status of what an open descriptor this process holds names, as standard output's, with its identity. A
     * descriptor names no path, so the test's seal has none to judge, and a failure names it as 'descriptor 1'.
     */
    readonly statusOfDescriptor: (
        descriptor: number,
    ) => FileSystemResultType<FileStatusInterface & { readonly identity: FileIdentityInterface }>;
    // Everything an open descriptor gives until it ends, as standard input's, waiting for its end.
    readonly readFromDescriptor: (
        descriptor: number,
    ) => FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>;
    /*
     * Writes content to an open descriptor before it answers, text as UTF-8 and bytes as they are, and answers how many
     * bytes went: fewer than the content's when the descriptor took only part, as a pipe without room does.
     */
    readonly writeToDescriptor: (
        descriptor: number,
        content: string | Uint8Array,
    ) => FileSystemResultType<{ readonly writtenBytes: number }>;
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
        flushDirectory(NodePath.dirname(path));
    }
}

// The kind of what a status describes.
function kindOf(status: NodeFileSystem.Stats | NodeFileSystem.BigIntStats): FileKindType {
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
function descriptorStatus(
    descriptor: number,
): { readonly outcome: 'Success' } & FileStatusInterface & { readonly identity: FileIdentityInterface } {
    const status = NodeFileSystem.fstatSync(descriptor, { bigint: true });
    return {
        outcome: 'Success',
        type: kindOf(status),
        sizeInBytes: Number(status.size),
        accessedAtInMilliseconds: Number(status.atimeNs) / 1_000_000,
        modifiedAtInMilliseconds: Number(status.mtimeNs) / 1_000_000,
        permissions: Number(status.mode & 0o7777n),
        identity: { device: status.dev, inode: status.ino },
    };
}

// Closes a descriptor, letting go of a close the system refuses, since the process's exit takes it back anyway.
function closeQuietly(descriptor: number): void {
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

// Closes a file a read in pieces opened, letting go of a close the system refuses, since what was read is read.
async function closeHandleQuietly(handle: NodeFileSystem.promises.FileHandle): Promise<void> {
    try {
        await handle.close();
    }
    catch(error) {
        if(isErrorNumberException(error) && typeof error.code === 'string') {
            return;
        }
        throw error;
    }
}

// The bytes content is written as: text as UTF-8, bytes as they are.
function bytesOf(content: string | Uint8Array): Uint8Array {
    return typeof content === 'string' ? utf8ToBytes(content) : content;
}

// The most bytes a piece of a read in pieces holds when the caller names no size, as Node's own read stream reads.
const defaultPieceSizeInBytes = 64 * 1024;

/*
 * Opens a named pipe without waiting, with the access flags given, and answers its descriptor, or the failure: Missing
 * when nothing is at the path, NoReader for a write end nothing reads, NotNamedPipe when something else is there.
 */
function openNamedPipe(
    path: string,
    accessFlags: number,
    operation: FileSystemOperationType,
): FileSystemResultType<{ readonly descriptor: number }> {
    let descriptor: number;
    try {
        descriptor = NodeFileSystem.openSync(path, accessFlags | NodeFileSystem.constants.O_NONBLOCK);
    }
    catch(error) {
        rethrowIfBug(error);
        // A write end opened without waiting answers `ENXIO` while nothing holds the pipe open to read.
        return fileSystemFailure(error, operation, path, { codeMeanings: { ENXIO: 'NoReader' } });
    }
    try {
        // What was opened is asked, not the path, so a pipe swapped for a file between the two is still caught.
        if(NodeFileSystem.fstatSync(descriptor).isFIFO()) {
            return { outcome: 'Success', descriptor };
        }
    }
    catch(error) {
        rethrowIfBug(error);
        closeQuietly(descriptor);
        return fileSystemFailure(error, operation, path);
    }
    closeQuietly(descriptor);
    return fileSystemFailureOf({ failure: 'NotNamedPipe', code: undefined, operation, path });
}

// How a failure names a descriptor, where a file's names its path.
function descriptorName(descriptor: number): string {
    return `descriptor ${String(descriptor)}`;
}

// Throws for a range that isn't whole numbers no less than zero, the caller's defect, naming the call that was given it.
function refuseBadRange(call: string, range: FileByteRangeInterface): void {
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

// Throws for a call on a named pipe's end after its close, the caller's defect.
function refuseClosedPipe(closed: boolean, call: string, path: string): void {
    if(closed) {
        throw new BugError(`${call}: used the pipe at ${path} after it was closed`);
    }
}

/*
 * What is at the path itself, a symbolic link not followed, for a call to name what it met when the system's code could
 * mean more than one thing; undefined when nothing is there.
 */
function kindAt(path: string): FileKindType | undefined {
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
        options?: FileWatchOptionsInterface,
    ): FileSystemResultType<{ readonly watcher: FileWatcherInterface }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.watch', 'Watch', path);
        if(refusal !== undefined) {
            return refusal;
        }
        let watching: NodeFileSystem.FSWatcher;
        try {
            watching = NodeFileSystem.watch(
                path,
                { recursive: options?.recursive === true, persistent: options?.persistent !== false },
                function(eventType, name) {
                    handlers.changed(name ?? undefined, eventType === 'rename' ? 'Renamed' : 'Changed');
                },
            );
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
                kindAt(path) === 'Directory'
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
    readInPieces: async function(
        path: string,
        eachPiece: (bytes: Uint8Array<ArrayBuffer>) => void | Promise<void>,
        options?: FileReadInPiecesOptionsInterface,
    ): Promise<FileSystemResultType> {
        const pieceSizeInBytes = options?.pieceSizeInBytes ?? defaultPieceSizeInBytes;
        if(!Number.isSafeInteger(pieceSizeInBytes) || pieceSizeInBytes < 1) {
            throw new RangeError(
                `File.readInPieces takes a piece size that is a whole number above zero, not ${String(pieceSizeInBytes)}`,
            );
        }
        const refusal = fileSystemPolicyRefusal('Read', 'File.readInPieces', 'Read', path);
        if(refusal !== undefined) {
            return refusal;
        }
        let handle: NodeFileSystem.promises.FileHandle;
        try {
            handle = await NodeFileSystem.promises.open(path, 'r');
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', path);
        }
        try {
            while(true) {
                // A new array for each piece, since eachPiece may keep it, as a writer it hands it to does.
                const bytes = new Uint8Array(pieceSizeInBytes);
                let readBytes: number;
                try {
                    readBytes = (await handle.read(bytes, 0, pieceSizeInBytes, null)).bytesRead;
                }
                catch(error) {
                    rethrowIfBug(error);
                    return fileSystemFailure(error, 'Read', path);
                }
                if(readBytes === 0) {
                    return { outcome: 'Success' };
                }
                await eachPiece(readBytes === pieceSizeInBytes ? bytes : bytes.subarray(0, readBytes));
            }
        }
        finally {
            await closeHandleQuietly(handle);
        }
    },
    readLines: async function(
        path: string,
        eachLine: (line: string) => void,
        options?: FileReadInPiecesOptionsInterface,
    ): Promise<FileSystemResultType> {
        // The decoder holds a character split between two pieces until the rest of it arrives.
        const decoder = new TextDecoder('utf-8');
        let partial = '';
        const handLines = function(text: string): void {
            const lines = (partial + text).split('\n');
            partial = lines.pop() ?? '';
            for(const line of lines) {
                eachLine(line.endsWith('\r') ? line.slice(0, -1) : line);
            }
        };
        const read = await File.readInPieces(
            path,
            function(bytes) {
                handLines(decoder.decode(bytes, { stream: true }));
            },
            options,
        );
        if(read.outcome === 'Failure') {
            return read;
        }
        handLines(decoder.decode());
        if(partial !== '') {
            eachLine(partial.endsWith('\r') ? partial.slice(0, -1) : partial);
        }
        return { outcome: 'Success' };
    },
    copyInBackground: async function(
        from: string,
        to: string,
        options?: FileCopyOptionsInterface,
    ): Promise<FileSystemResultType> {
        const refusal =
            fileSystemPolicyRefusal('Read', 'File.copyInBackground', 'Copy', from) ??
            fileSystemPolicyRefusal('Write', 'File.copyInBackground', 'Copy', to);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            await NodeFileSystem.promises.copyFile(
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
    openAppender: function(
        path: string,
        options?: FileOpenOptionsInterface,
    ): FileSystemResultType<{ readonly appender: FileAppenderInterface }> {
        const operation = options?.append === true ? 'Append' : 'Write';
        const refusal = fileSystemPolicyRefusal('Write', 'File.openAppender', operation, path);
        if(refusal !== undefined) {
            return refusal;
        }
        // Never opened to append, whose writes go to the end wherever they ask to, so a cut back is written over.
        const flags =
            NodeFileSystem.constants.O_WRONLY |
            NodeFileSystem.constants.O_CREAT |
            (options?.append === true ? 0 : NodeFileSystem.constants.O_TRUNC) |
            (options?.onlyIfMissing === true ? NodeFileSystem.constants.O_EXCL : 0);
        let descriptor: number;
        let length: number;
        try {
            descriptor = NodeFileSystem.openSync(path, flags, options?.permissions);
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, operation, path);
        }
        try {
            length = NodeFileSystem.fstatSync(descriptor).size;
        }
        catch(error) {
            rethrowIfBug(error);
            closeQuietly(descriptor);
            return fileSystemFailure(error, operation, path);
        }
        let closed = false;
        const refuseClosed = function(call: string): void {
            if(closed) {
                throw new BugError(`File.openAppender: ${call} ${path} after its appender was closed`);
            }
        };
        return {
            outcome: 'Success',
            appender: {
                append: function(content: string | Uint8Array): FileSystemResultType {
                    refuseClosed('appended to');
                    const bytes = bytesOf(content);
                    let written = 0;
                    try {
                        while(written < bytes.length) {
                            written += NodeFileSystem.writeSync(
                                descriptor,
                                bytes,
                                written,
                                bytes.length - written,
                                length + written,
                            );
                        }
                        length += written;
                        return { outcome: 'Success' };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        length += written;
                        return fileSystemFailure(error, 'Append', path);
                    }
                },
                cutBackTo: function(lengthInBytes: number): FileSystemResultType {
                    refuseClosed('cut back');
                    if(!Number.isSafeInteger(lengthInBytes) || lengthInBytes < 0 || lengthInBytes > length) {
                        throw new RangeError(
                            `File.openAppender cuts ${path} back to a whole number from 0 to ${String(length)}, not ${String(lengthInBytes)}`,
                        );
                    }
                    try {
                        NodeFileSystem.ftruncateSync(descriptor, lengthInBytes);
                        length = lengthInBytes;
                        return { outcome: 'Success' };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'Write', path);
                    }
                },
                lengthInBytes: function(): number {
                    return length;
                },
                close: function(): FileSystemResultType {
                    if(closed) {
                        return { outcome: 'Success' };
                    }
                    closed = true;
                    try {
                        NodeFileSystem.closeSync(descriptor);
                        return { outcome: 'Success' };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, operation, path);
                    }
                },
            },
        };
    },
    createNamedPipe: function(path: string, options?: FileNamedPipeCreateOptionsInterface): FileSystemResultType {
        const refusal = fileSystemPolicyRefusal('Write', 'File.createNamedPipe', 'Create', path);
        if(refusal !== undefined) {
            return refusal;
        }
        // What is at the path, and above it, is asked first, so mkfifo's refusals read as a file system's would.
        try {
            if(NodeFileSystem.lstatSync(path, { throwIfNoEntry: false }) !== undefined) {
                return fileSystemFailureOf({ failure: 'AlreadyExists', code: 'EEXIST', operation: 'Create', path });
            }
            if(!NodeFileSystem.statSync(NodePath.dirname(path)).isDirectory()) {
                return fileSystemFailureOf({ failure: 'NotDirectory', code: 'ENOTDIR', operation: 'Create', path });
            }
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Create', path);
        }
        const made = NodeChildProcess.spawnSync(
            'mkfifo',
            [...(options?.permissions === undefined ? [] : ['-m', options.permissions.toString(8)]), '--', path],
            { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] },
        );
        if(made.error !== undefined) {
            rethrowIfBug(made.error);
            return fileSystemFailureOf({
                failure: 'Other',
                code: undefined,
                operation: 'Create',
                path,
                words: `failed, since mkfifo could not run (${made.error.message})`,
            });
        }
        if(made.status !== 0) {
            return fileSystemFailureOf({
                failure: 'Other',
                code: undefined,
                operation: 'Create',
                path,
                words: `failed (mkfifo: ${made.stderr.trim()})`,
            });
        }
        return { outcome: 'Success' };
    },
    openPipeForWriting: function(
        path: string,
        options?: FilePipeWriteOptionsInterface,
    ): FileSystemResultType<{ readonly pipe: FilePipeWriterInterface }> {
        const refusal = fileSystemPolicyRefusal('Write', 'File.openPipeForWriting', 'Write', path);
        if(refusal !== undefined) {
            return refusal;
        }
        const opened = openNamedPipe(
            path,
            options?.evenWithoutReader === true ? NodeFileSystem.constants.O_RDWR : NodeFileSystem.constants.O_WRONLY,
            'Write',
        );
        if(opened.outcome === 'Failure') {
            return opened;
        }
        let closed = false;
        return {
            outcome: 'Success',
            pipe: {
                write: function(content: string | Uint8Array): FileSystemResultType<{ readonly writtenBytes: number }> {
                    refuseClosedPipe(closed, 'File.openPipeForWriting', path);
                    try {
                        return {
                            outcome: 'Success',
                            writtenBytes: NodeFileSystem.writeSync(opened.descriptor, bytesOf(content)),
                        };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'Write', path);
                    }
                },
                close: function(): void {
                    if(!closed) {
                        closed = true;
                        closeQuietly(opened.descriptor);
                    }
                },
            },
        };
    },
    openPipeForReading: function(path: string): FileSystemResultType<{ readonly pipe: FilePipeReaderInterface }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.openPipeForReading', 'Read', path);
        if(refusal !== undefined) {
            return refusal;
        }
        const opened = openNamedPipe(path, NodeFileSystem.constants.O_RDONLY, 'Read');
        if(opened.outcome === 'Failure') {
            return opened;
        }
        let closed = false;
        return {
            outcome: 'Success',
            pipe: {
                read: function(): FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }> {
                    refuseClosedPipe(closed, 'File.openPipeForReading', path);
                    const pieces: Uint8Array<ArrayBuffer>[] = [];
                    try {
                        while(true) {
                            const piece = new Uint8Array(defaultPieceSizeInBytes);
                            // Zero bytes is no writer holding the pipe, and nothing left in it.
                            const readBytes = NodeFileSystem.readSync(opened.descriptor, piece);
                            if(readBytes === 0) {
                                break;
                            }
                            pieces.push(piece.subarray(0, readBytes));
                        }
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        // A pipe a writer holds with nothing in it answers `EAGAIN` rather than waiting.
                        if(!(isErrorNumberException(error) && error.code === 'EAGAIN')) {
                            return fileSystemFailure(error, 'Read', path);
                        }
                    }
                    return { outcome: 'Success', bytes: concatenateBytes(pieces) };
                },
                close: function(): void {
                    if(!closed) {
                        closed = true;
                        closeQuietly(opened.descriptor);
                    }
                },
            },
        };
    },
    openReader: function(
        path: string,
        options?: FileReaderOpenOptionsInterface,
    ): FileSystemResultType<{ readonly reader: FileReaderInterface }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.openReader', 'Read', path);
        if(refusal !== undefined) {
            return refusal;
        }
        const followsSymbolicLinks = options?.followSymbolicLinks !== false;
        const flags =
            NodeFileSystem.constants.O_RDONLY |
            (followsSymbolicLinks ? 0 : NodeFileSystem.constants.O_NOFOLLOW) |
            (options?.withoutBlocking === true ? NodeFileSystem.constants.O_NONBLOCK : 0);
        let descriptor: number;
        try {
            descriptor = NodeFileSystem.openSync(path, flags);
        }
        catch(error) {
            rethrowIfBug(error);
            /*
             * `O_NOFOLLOW` meeting a link answers `ELOOP` on macOS and Linux and `EMLINK` on FreeBSD, codes a loop of
             * links above the path answers too, so what is at the path decides the kind.
             */
            if(
                !followsSymbolicLinks &&
                isErrorNumberException(error) &&
                (error.code === 'ELOOP' || error.code === 'EMLINK') &&
                kindAt(path) === 'SymbolicLink'
            ) {
                return fileSystemFailure(error, 'Read', path, { codeMeanings: { [error.code]: 'IsSymbolicLink' } });
            }
            return fileSystemFailure(error, 'Read', path);
        }
        let closed = false;
        const refuseClosed = function(call: string): void {
            if(closed) {
                throw new BugError(`File.openReader: ${call} ${path} after its reader was closed`);
            }
        };
        return {
            outcome: 'Success',
            reader: {
                readRange: function(
                    range: FileByteRangeInterface,
                ): FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }> {
                    refuseBadRange('File.openReader', range);
                    refuseClosed('read');
                    try {
                        return { outcome: 'Success', bytes: readRangeFromDescriptor(descriptor, range) };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'Read', path);
                    }
                },
                sizeInBytes: function(): FileSystemResultType<{ readonly sizeInBytes: number }> {
                    refuseClosed('asked the size of');
                    try {
                        return { outcome: 'Success', sizeInBytes: NodeFileSystem.fstatSync(descriptor).size };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'ReadStatus', path);
                    }
                },
                status: function(): FileSystemResultType<
                    FileStatusInterface & { readonly identity: FileIdentityInterface }
                > {
                    refuseClosed('asked the status of');
                    try {
                        return descriptorStatus(descriptor);
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'ReadStatus', path);
                    }
                },
                close: function(): void {
                    if(!closed) {
                        closed = true;
                        closeQuietly(descriptor);
                    }
                },
            },
        };
    },
    writeInBackground: async function(
        path: string,
        content: string | Uint8Array,
        options?: FileOpenOptionsInterface,
    ): Promise<FileSystemResultType> {
        const operation = options?.append === true ? 'Append' : 'Write';
        const refusal = fileSystemPolicyRefusal('Write', 'File.writeInBackground', operation, path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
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
    statusOfDescriptor: function(
        descriptor: number,
    ): FileSystemResultType<FileStatusInterface & { readonly identity: FileIdentityInterface }> {
        try {
            return descriptorStatus(descriptor);
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'ReadStatus', descriptorName(descriptor));
        }
    },
    readFromDescriptor: function(
        descriptor: number,
    ): FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }> {
        try {
            return { outcome: 'Success', bytes: NodeFileSystem.readFileSync(descriptor) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', descriptorName(descriptor));
        }
    },
    writeToDescriptor: function(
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
};
