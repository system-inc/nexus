/*
 * A web browser's own file system: fileSystemWebBrowserAdapter(directory) answers the file system capability from a
 * directory handle the browser gave, thin over the browser's file system API, so work run against it with
 * runWithFileSystem (see FileSystem.ts) reads and writes what the browser keeps. Two roots give a handle, and
 * FileSystemWebBrowserRoots asks for either: the site's private storage, and a folder the person picks, which is a file
 * system held to that folder. The WebBrowser environment carries neither, so this module's code enters only a bundle
 * that imports it: a page that wants files asks for one here and runs its work under it:
 *
 *     await runWithFileSystem(FileSystemWebBrowserRoots.privateStorage(), saveDraft);
 *
 * It is asynchronous only. A page and a SharedWorker reach the browser's files only through promises, and synchronous
 * access is a dedicated worker's alone, so every synchronous member refuses by name, saying which asynchronous one to
 * call. A file has a size and the time it last changed, and no mode, owner, link or descriptor, so the asynchronous
 * calls for those answer an Other failure naming the call, "cannot link /b: not supported by a web browser's file
 * system (File.createHardLinkAsynchronously)". A write goes to a copy the browser keeps beside the file and replaces the
 * file as the writer closes, so a reader sees the old content or the new.
 *
 * Paths are written with /, absolute from the handle's root, and a relative one is taken from the root, as
 * PortablePath writes them. Names are read here rather than through Path.ts, whose weight every page and SharedWorker
 * bundle would carry. Failures name the path as the caller gave it, with the browser's error name, as `NotFoundError`,
 * for code. Only this module touches the browser's globals.
 */

// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import { BugError, rethrowIfBug } from '@nexus/source/errors/Bug';
import type { DirectoryEntryInterface } from '@nexus/source/file-system/Directory';
import type { FileInterface, FileKindType, IdentifiedFileStatusInterface } from '@nexus/source/file-system/File';
import type { FileDescriptorInterface } from '@nexus/source/file-system/FileDescriptor';
import type { FilePipeInterface } from '@nexus/source/file-system/FilePipe';
import type {
    FileSystemAdapterInterface,
    FileSystemDirectoryInterface,
    FileSystemStreamInterface,
} from '@nexus/source/file-system/FileSystem';
import type {
    FileSystemFailureInterface,
    FileSystemFailureKindType,
    FileSystemOperationType,
    FileSystemResultType,
} from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';
import type { FileWatchInterface } from '@nexus/source/file-system/FileWatch';
import {
    byEntryName,
    bytesOf,
    DefaultPieceSizeInBytes,
    refuseBadRange,
} from '@nexus/source/file-system/PortableFileOperations';
import { Random } from '@nexus/source/security/Random';

// What a file handle's getFile answers: the file's bytes as they were when asked, and when it last changed.
export interface FileSystemWebBrowserFileContentInterface {
    readonly size: number;
    readonly lastModified: number;
    readonly slice: (start: number, end: number) => { readonly arrayBuffer: () => Promise<ArrayBuffer> };
    readonly arrayBuffer: () => Promise<ArrayBuffer>;
}

// One write to a writable: bytes at a position.
export interface FileSystemWebBrowserWriteInterface {
    readonly type: 'write';
    readonly position: number;
    readonly data: Uint8Array<ArrayBuffer>;
}

// What createWritable answers: writes go to a copy beside the file, which replaces the file at close, or is let go at
// abort.
export interface FileSystemWebBrowserWritableInterface {
    readonly write: (chunk: FileSystemWebBrowserWriteInterface) => Promise<void>;
    readonly close: () => Promise<void>;
    readonly abort: () => Promise<void>;
}

// The browser's FileSystemFileHandle, as much of it as this reads.
export interface FileSystemWebBrowserFileHandleInterface {
    readonly kind: 'file';
    readonly getFile: () => Promise<FileSystemWebBrowserFileContentInterface>;
    // With keepExistingData, the copy starts as the file is; without it, empty.
    readonly createWritable: (options: {
        readonly keepExistingData: boolean;
    }) => Promise<FileSystemWebBrowserWritableInterface>;
}

// The browser's FileSystemDirectoryHandle, as much of it as this reads. Each lookup fails with a `DOMException`:
// `NotFoundError` for a name not there, `TypeMismatchError` for a name of the other kind.
export interface FileSystemWebBrowserDirectoryHandleInterface {
    readonly kind: 'directory';
    readonly getFileHandle: (
        name: string,
        options: { readonly create: boolean },
    ) => Promise<FileSystemWebBrowserFileHandleInterface>;
    readonly getDirectoryHandle: (
        name: string,
        options: { readonly create: boolean },
    ) => Promise<FileSystemWebBrowserDirectoryHandleInterface>;
    // Without recursive, a directory that holds entries fails `InvalidModificationError`.
    readonly removeEntry: (name: string, options: { readonly recursive: boolean }) => Promise<void>;
    readonly entries: () => AsyncIterable<
        [string, FileSystemWebBrowserFileHandleInterface | FileSystemWebBrowserDirectoryHandleInterface]
    >;
}

type WebBrowserHandleType = FileSystemWebBrowserFileHandleInterface | FileSystemWebBrowserDirectoryHandleInterface;

/*
 * What is at a path: an entry, with the directory that holds it (none for the root); nothing, in a directory that is
 * there; or no directory to hold it, a directory above missing or a file standing in one's place.
 */
type WebBrowserLookupType =
    | {
          readonly found: 'Entry';
          readonly handle: WebBrowserHandleType;
          readonly parent: FileSystemWebBrowserDirectoryHandleInterface | undefined;
          readonly name: string;
          readonly path: string;
      }
    | {
          readonly found: 'Nothing';
          readonly parent: FileSystemWebBrowserDirectoryHandleInterface;
          readonly name: string;
          readonly path: string;
      }
    | { readonly found: 'NoParent'; readonly throughFile: boolean };

// Where a bare temporary prefix goes, as a machine's /tmp.
const webBrowserTemporaryDirectory = '/tmp';

// The modes a status answers, since the browser keeps none: those the memory file system gives new entries.
const fileMode = 0o644;
const directoryMode = 0o755;

// What a page and a SharedWorker have instead of synchronous access, said by every synchronous refusal.
const asynchronousOnlyWords =
    "a web browser's file system answers only asynchronously on a page and in a SharedWorker, since synchronous " +
    "access is a dedicated worker's alone";

// A synchronous member, which throws when called, naming the call and the asynchronous one that answers instead.
function refuseSynchronous(call: string, asynchronousCall: string | undefined): () => never {
    const instead =
        asynchronousCall === undefined ? 'nothing answers it there' : `${asynchronousCall} answers it there`;
    return function() {
        throw new BugError(`${call} is synchronous, and ${asynchronousOnlyWords}; ${instead}`);
    };
}

// A member the browser's files have nothing for, which throws when called, naming the call and why.
function refuseAbsent(call: string, why: string): () => never {
    return function() {
        throw new BugError(`${call} isn't in a web browser's file system: ${why}`);
    };
}

// The failure of an operation the browser's file system doesn't have, naming the capability's function.
function unsupported(
    operation: FileSystemOperationType,
    path: string,
    functionName: string,
): FileSystemFailureInterface {
    return fileSystemFailureOf({
        failure: 'Other',
        code: undefined,
        operation,
        path,
        words: `not supported by a web browser's file system (${functionName})`,
    });
}

// A failure of kind, with the browser's error name as its code, or none when the browser threw nothing.
function failureOf(
    failure: FileSystemFailureKindType,
    code: string | undefined,
    operation: FileSystemOperationType,
    path: string,
    target?: string,
): FileSystemFailureInterface {
    return fileSystemFailureOf({ failure, code, operation, path, ...(target === undefined ? {} : { target }) });
}

// The name of what the browser threw, as `NotFoundError`, or undefined when it threw something with none.
function thrownName(error: unknown): string | undefined {
    return typeof error === 'object' && error !== null && 'name' in error && typeof error.name === 'string'
        ? error.name
        : undefined;
}

// The kind each error name the browser's file system throws means; any other reads as Other.
const failureKindOfName: ReadonlyMap<string, FileSystemFailureKindType> = new Map([
    ['NotFoundError', 'NotFound'],
    ['NotAllowedError', 'AccessDenied'],
    ['SecurityError', 'AccessDenied'],
    ['QuotaExceededError', 'QuotaExceeded'],
    ['InvalidModificationError', 'NotEmpty'],
    // Another writer holds the file, as a dedicated worker's synchronous access does.
    ['NoModificationAllowedError', 'Busy'],
]);

/*
 * Runs work, answering what it answers, or the failure what the browser threw means for the call, its kind read from
 * the error's name. A bug, a TypeError or a RangeError, is thrown on, as is anything thrown with no name.
 */
async function answerOrFailure<Fields extends object>(
    operation: FileSystemOperationType,
    path: string,
    target: string | undefined,
    work: () => Promise<FileSystemResultType<Fields>>,
): Promise<FileSystemResultType<Fields>> {
    try {
        return await work();
    }
    catch(error) {
        rethrowIfBug(error);
        const name = thrownName(error);
        if(name === undefined) {
            throw error;
        }
        return failureOf(failureKindOfName.get(name) ?? 'Other', name, operation, path, target);
    }
}

// The names of path from the root, with every . and .. resolved, or undefined for the empty path, which names nothing.
function namesOf(path: string): string[] | undefined {
    if(path === '') {
        return undefined;
    }
    const names: string[] = [];
    for(const name of path.split('/')) {
        if(name === '..') {
            names.pop();
        }
        else if(name !== '' && name !== '.') {
            names.push(name);
        }
    }
    return names;
}

// The path the names make, absolute from the root.
function pathOf(names: readonly string[]): string {
    return `/${names.join('/')}`;
}

// Text read as the system reads a file: as UTF-8, a byte order mark kept.
function textOf(bytes: Uint8Array): string {
    return bytesToUtf8(bytes, { invalidBytes: 'Replace', byteOrderMark: 'Keep' });
}

// What the browser answers for a name in directory: its handle, or undefined when nothing is there.
async function childOf(
    directory: FileSystemWebBrowserDirectoryHandleInterface,
    name: string,
): Promise<WebBrowserHandleType | undefined> {
    try {
        return await directory.getFileHandle(name, { create: false });
    }
    catch(error) {
        rethrowIfBug(error);
        const errorName = thrownName(error);
        if(errorName === 'NotFoundError') {
            return undefined;
        }
        // Anything but a directory at the name is the browser's own failure.
        if(errorName !== 'TypeMismatchError') {
            throw error;
        }
    }
    return directory.getDirectoryHandle(name, { create: false });
}

// Writes bytes to the file, after what it holds when appending, in place of it otherwise; a write that fails is let go.
async function writeWhole(
    handle: FileSystemWebBrowserFileHandleInterface,
    bytes: Uint8Array,
    append: boolean,
): Promise<void> {
    const position = append ? (await handle.getFile()).size : 0;
    const writable = await handle.createWritable({ keepExistingData: append });
    try {
        await writable.write({ type: 'write', position, data: new Uint8Array(bytes) });
    }
    catch(error) {
        rethrowIfBug(error);
        // The copy the write went to is let go, and the file is as it was; the write's own failure is the answer.
        await writable.abort();
        throw error;
    }
    await writable.close();
}

// Copies the file at from into a new file named name in into, replacing one there.
async function copyFileInto(
    from: FileSystemWebBrowserFileHandleInterface,
    into: FileSystemWebBrowserDirectoryHandleInterface,
    name: string,
): Promise<void> {
    const bytes = new Uint8Array(await (await from.getFile()).arrayBuffer());
    await writeWhole(await into.getFileHandle(name, { create: true }), bytes, false);
}

// Copies everything in from into into, directories made as needed.
async function copyDirectoryInto(
    from: FileSystemWebBrowserDirectoryHandleInterface,
    into: FileSystemWebBrowserDirectoryHandleInterface,
): Promise<void> {
    for await(const [name, handle] of from.entries()) {
        if(handle.kind === 'file') {
            await copyFileInto(handle, into, name);
        }
        else {
            await copyDirectoryInto(handle, await into.getDirectoryHandle(name, { create: true }));
        }
    }
}

// Whether directory holds anything, read from its first entry alone.
async function holdsEntries(directory: FileSystemWebBrowserDirectoryHandleInterface): Promise<boolean> {
    const entries = directory.entries()[Symbol.asyncIterator]();
    const first = await entries.next();
    await entries.return?.();
    return first.done !== true;
}

// A file system over the directory the browser handed, held to it: the site's private storage, or a picked folder.
export function fileSystemWebBrowserAdapter(
    directory: FileSystemWebBrowserDirectoryHandleInterface | Promise<FileSystemWebBrowserDirectoryHandleInterface>,
): FileSystemAdapterInterface {
    // With no links, each path names its own file, so a file's identity is its path's, numbered as it is first asked.
    const inodes = new Map<string, bigint>();

    const identityOf = function(path: string): bigint {
        const known = inodes.get(path);
        if(known !== undefined) {
            return known;
        }
        const inode = BigInt(inodes.size + 1);
        inodes.set(path, inode);
        return inode;
    };

    const lookup = async function(path: string): Promise<WebBrowserLookupType> {
        const names = namesOf(path);
        if(names === undefined) {
            return { found: 'NoParent', throughFile: false };
        }
        const root = await directory;
        const name = names.at(-1);
        if(name === undefined) {
            return { found: 'Entry', handle: root, parent: undefined, name: '', path: '/' };
        }
        let parent = root;
        for(const above of names.slice(0, -1)) {
            const child = await childOf(parent, above);
            if(child === undefined) {
                return { found: 'NoParent', throughFile: false };
            }
            if(child.kind === 'file') {
                return { found: 'NoParent', throughFile: true };
            }
            parent = child;
        }
        const handle = await childOf(parent, name);
        return handle === undefined
            ? { found: 'Nothing', parent, name, path: pathOf(names) }
            : { found: 'Entry', handle, parent, name, path: pathOf(names) };
    };

    // The failure for a path that names nothing: NotFound, or throughFileIs where the path runs through a file.
    const missing = function(
        found: Exclude<WebBrowserLookupType, { readonly found: 'Entry' }>,
        operation: FileSystemOperationType,
        path: string,
        throughFileIs: 'NotFound' | 'NotDirectory',
        target?: string,
    ): FileSystemFailureInterface {
        if(found.found === 'NoParent' && found.throughFile) {
            return failureOf(throughFileIs, 'TypeMismatchError', operation, path, target);
        }
        return failureOf('NotFound', 'NotFoundError', operation, path, target);
    };

    // The file at path, or the failure the call answers: NotFound when nothing is there, IsDirectory for a directory.
    const fileAt = async function(
        path: string,
        operation: FileSystemOperationType,
    ): Promise<
        FileSystemResultType<{ readonly handle: FileSystemWebBrowserFileHandleInterface; readonly path: string }>
    > {
        const found = await lookup(path);
        if(found.found !== 'Entry') {
            return missing(found, operation, path, 'NotFound');
        }
        if(found.handle.kind === 'directory') {
            return failureOf('IsDirectory', 'TypeMismatchError', operation, path);
        }
        return { outcome: 'Success', handle: found.handle, path: found.path };
    };

    // The file at path for writing, made when missing, or the failure the call answers.
    const writableFileAt = async function(
        path: string,
        operation: FileSystemOperationType,
        onlyIfMissing: boolean,
    ): Promise<FileSystemResultType<{ readonly handle: FileSystemWebBrowserFileHandleInterface }>> {
        const found = await lookup(path);
        if(found.found === 'NoParent') {
            return missing(found, operation, path, 'NotFound');
        }
        if(found.found === 'Entry') {
            if(onlyIfMissing) {
                return failureOf('AlreadyExists', undefined, operation, path);
            }
            if(found.handle.kind === 'directory') {
                return failureOf('IsDirectory', 'TypeMismatchError', operation, path);
            }
            return { outcome: 'Success', handle: found.handle };
        }
        return { outcome: 'Success', handle: await found.parent.getFileHandle(found.name, { create: true }) };
    };

    const statusOf = async function(
        handle: WebBrowserHandleType,
        path: string,
    ): Promise<{ readonly outcome: 'Success' } & IdentifiedFileStatusInterface> {
        // A directory has no size or times in the browser's API, so it answers none.
        const content = handle.kind === 'file' ? await handle.getFile() : undefined;
        const type: FileKindType = handle.kind === 'file' ? 'File' : 'Directory';
        return {
            outcome: 'Success',
            type,
            ownerUserId: 0,
            ownerGroupId: 0,
            hardLinkCount: 1,
            sizeInBytes: content?.size ?? 0,
            accessedAtInMilliseconds: content?.lastModified ?? 0,
            modifiedAtInMilliseconds: content?.lastModified ?? 0,
            permissions: handle.kind === 'file' ? fileMode : directoryMode,
            identity: { device: 0n, inode: identityOf(path) },
        };
    };

    const readBytes = function(
        path: string,
    ): Promise<FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>> {
        return answerOrFailure('Read', path, undefined, async function() {
            const opened = await fileAt(path, 'Read');
            if(opened.outcome === 'Failure') {
                return opened;
            }
            const content = await opened.handle.getFile();
            return { outcome: 'Success', bytes: new Uint8Array(await content.arrayBuffer()) };
        });
    };

    const removeFile = function(path: string): Promise<FileSystemResultType<{ readonly removed: boolean }>> {
        return answerOrFailure('Remove', path, undefined, async function() {
            const found = await lookup(path);
            if(found.found !== 'Entry') {
                return { outcome: 'Success', removed: false };
            }
            if(found.handle.kind === 'directory' || found.parent === undefined) {
                return failureOf('IsDirectory', 'TypeMismatchError', 'Remove', path);
            }
            await found.parent.removeEntry(found.name, { recursive: false });
            return { outcome: 'Success', removed: true };
        });
    };

    // Copies the file at from to to, as File.copyAsynchronously does.
    const copyFile = function(from: string, to: string, onlyIfMissing: boolean): Promise<FileSystemResultType> {
        return answerOrFailure('Copy', from, to, async function() {
            const source = await fileAt(from, 'Copy');
            if(source.outcome === 'Failure') {
                return failureOf(source.failure, source.code, 'Copy', from, to);
            }
            const target = await lookup(to);
            if(target.found === 'NoParent') {
                return missing(target, 'Copy', from, 'NotFound', to);
            }
            if(target.found === 'Entry') {
                if(onlyIfMissing) {
                    return failureOf('AlreadyExists', undefined, 'Copy', from, to);
                }
                if(target.handle.kind === 'directory' || target.parent === undefined) {
                    return failureOf('IsDirectory', 'TypeMismatchError', 'Copy', from, to);
                }
                if(target.path === source.path) {
                    return { outcome: 'Success' };
                }
            }
            await copyFileInto(source.handle, target.parent ?? (await directory), target.name);
            return { outcome: 'Success' };
        });
    };

    /*
     * Moves from to to, a file or a directory with everything in it, replacing a file at to or an empty directory. The
     * browser's API has no rename, so the move copies and then removes, and a move cut short can leave both.
     */
    const moveEntry = function(from: string, to: string): Promise<FileSystemResultType> {
        return answerOrFailure('Move', from, to, async function() {
            const source = await lookup(from);
            if(source.found !== 'Entry') {
                return missing(source, 'Move', from, 'NotFound', to);
            }
            const target = await lookup(to);
            if(target.found === 'NoParent') {
                return missing(target, 'Move', from, 'NotFound', to);
            }
            if(target.found === 'Entry' && target.path === source.path) {
                return { outcome: 'Success' };
            }
            if(source.parent === undefined || (target.found === 'Entry' && target.parent === undefined)) {
                return failureOf('Busy', undefined, 'Move', from, to);
            }
            const targetParent = target.parent ?? (await directory);
            if(source.handle.kind === 'file') {
                if(target.found === 'Entry' && target.handle.kind === 'directory') {
                    return failureOf('IsDirectory', 'TypeMismatchError', 'Move', from, to);
                }
                await copyFileInto(source.handle, targetParent, target.name);
                await source.parent.removeEntry(source.name, { recursive: false });
                return { outcome: 'Success' };
            }
            // A directory moved inside itself would hold itself.
            if(target.path.startsWith(`${source.path}/`)) {
                return fileSystemFailureOf({
                    failure: 'Other',
                    code: undefined,
                    operation: 'Move',
                    path: from,
                    target: to,
                    words: 'a directory cannot move inside itself',
                });
            }
            if(target.found === 'Entry') {
                if(target.handle.kind === 'file') {
                    return failureOf('NotDirectory', 'TypeMismatchError', 'Move', from, to);
                }
                if(await holdsEntries(target.handle)) {
                    return failureOf('NotEmpty', undefined, 'Move', from, to);
                }
            }
            await copyDirectoryInto(
                source.handle,
                await targetParent.getDirectoryHandle(target.name, { create: true }),
            );
            await source.parent.removeEntry(source.name, { recursive: true });
            return { outcome: 'Success' };
        });
    };

    // Makes path and every directory above it that is missing, as a recursive mkdir does.
    const createDirectories = function(
        path: string,
    ): Promise<FileSystemResultType<{ readonly created: boolean; readonly firstCreated?: string }>> {
        return answerOrFailure('Create', path, undefined, async function() {
            const names = namesOf(path);
            if(names === undefined) {
                return failureOf('NotFound', 'NotFoundError', 'Create', path);
            }
            let parent = await directory;
            let firstCreated: string | undefined;
            for(const [index, name] of names.entries()) {
                const child = await childOf(parent, name);
                if(child?.kind === 'file') {
                    return failureOf('NotDirectory', 'TypeMismatchError', 'Create', path);
                }
                if(child === undefined) {
                    firstCreated ??= pathOf(names.slice(0, index + 1));
                }
                parent = child ?? (await parent.getDirectoryHandle(name, { create: true }));
            }
            return {
                outcome: 'Success',
                created: firstCreated !== undefined,
                ...(firstCreated === undefined ? {} : { firstCreated }),
            };
        });
    };

    // Where createTemporary makes a directory for prefix, a question answered without touching a file.
    const placeTemporaryPrefix = function(prefix: string): FileSystemResultType<{ readonly prefix: string }> {
        if(prefix.includes('/')) {
            return { outcome: 'Success', prefix };
        }
        return { outcome: 'Success', prefix: `${webBrowserTemporaryDirectory}/${prefix}` };
    };

    const file: FileInterface = {
        readBytesAsynchronously: readBytes,
        readTextAsynchronously: async function(path) {
            const read = await readBytes(path);
            return read.outcome === 'Failure' ? read : { outcome: 'Success', text: textOf(read.bytes) };
        },
        writeAsynchronously: function(path, content, options) {
            const append = options?.append === true;
            const operation = append ? 'Append' : 'Write';
            return answerOrFailure(operation, path, undefined, async function() {
                const opened = await writableFileAt(path, operation, options?.onlyIfMissing === true);
                if(opened.outcome === 'Failure') {
                    return opened;
                }
                await writeWhole(opened.handle, bytesOf(content), append);
                return { outcome: 'Success' };
            });
        },
        statusAsynchronously: function(path) {
            return answerOrFailure('ReadStatus', path, undefined, async function() {
                const found = await lookup(path);
                if(found.found !== 'Entry') {
                    return missing(found, 'ReadStatus', path, 'NotFound');
                }
                return statusOf(found.handle, found.path);
            });
        },
        removeAsynchronously: removeFile,
        moveAsynchronously: moveEntry,
        copyAsynchronously: function(from, to, options) {
            return copyFile(from, to, options?.onlyIfMissing === true);
        },
        // Every write reaches the file as its writer closes, so a file that is there has nothing left to flush.
        flushToDiskAsynchronously: function(path) {
            return answerOrFailure('Flush', path, undefined, async function() {
                const found = await lookup(path);
                return found.found === 'Entry' ? { outcome: 'Success' } : missing(found, 'Flush', path, 'NotFound');
            });
        },
        createHardLinkAsynchronously: async function(existing, path) {
            return unsupported('Link', path, 'File.createHardLinkAsynchronously');
        },
        volumeSpaceAsynchronously: async function(path) {
            return unsupported('ReadFreeSpace', path, 'File.volumeSpaceAsynchronously');
        },
        setPermissionsAsynchronously: async function(path) {
            return unsupported('SetPermissions', path, 'File.setPermissionsAsynchronously');
        },
        readText: refuseSynchronous('File.readText', 'File.readTextAsynchronously'),
        readBytes: refuseSynchronous('File.readBytes', 'File.readBytesAsynchronously'),
        readByteRange: refuseSynchronous('File.readByteRange', 'FileStream.openReaderAsynchronously'),
        write: refuseSynchronous('File.write', 'File.writeAsynchronously'),
        append: refuseSynchronous('File.append', 'File.writeAsynchronously with append'),
        exists: refuseSynchronous('File.exists', 'File.statusAsynchronously'),
        missing: refuseSynchronous('File.missing', 'File.statusAsynchronously'),
        isExecutable: refuseSynchronous('File.isExecutable', undefined),
        status: refuseSynchronous('File.status', 'File.statusAsynchronously'),
        identifiedStatus: refuseSynchronous('File.identifiedStatus', 'File.statusAsynchronously'),
        realPath: refuseSynchronous('File.realPath', undefined),
        remove: refuseSynchronous('File.remove', 'File.removeAsynchronously'),
        move: refuseSynchronous('File.move', 'File.moveAsynchronously'),
        copy: refuseSynchronous('File.copy', 'File.copyAsynchronously'),
        setPermissions: refuseSynchronous('File.setPermissions', undefined),
        setOwnership: refuseSynchronous('File.setOwnership', undefined),
        setTimes: refuseSynchronous('File.setTimes', undefined),
        createSymbolicLink: refuseSynchronous('File.createSymbolicLink', undefined),
        createHardLink: refuseSynchronous('File.createHardLink', undefined),
        readSymbolicLink: refuseSynchronous('File.readSymbolicLink', undefined),
        flushToDisk: refuseSynchronous('File.flushToDisk', 'File.flushToDiskAsynchronously'),
        setSize: refuseSynchronous('File.setSize', undefined),
        freeBytes: refuseSynchronous('File.freeBytes', undefined),
        identity: refuseSynchronous('File.identity', 'File.statusAsynchronously'),
    };

    const directoryOperations: FileSystemDirectoryInterface = {
        placeTemporaryPrefix,
        listAsynchronously: function(path) {
            return answerOrFailure('List', path, undefined, async function() {
                const found = await lookup(path);
                if(found.found !== 'Entry') {
                    return missing(found, 'List', path, 'NotDirectory');
                }
                if(found.handle.kind === 'file') {
                    return failureOf('NotDirectory', 'TypeMismatchError', 'List', path);
                }
                const entries: DirectoryEntryInterface[] = [];
                for await(const [name, handle] of found.handle.entries()) {
                    entries.push({ name, type: handle.kind === 'file' ? 'File' : 'Directory' });
                }
                return { outcome: 'Success', entries: entries.sort(byEntryName) };
            });
        },
        createAsynchronously: createDirectories,
        createTemporaryAsynchronously: function(prefix) {
            const placed = placeTemporaryPrefix(prefix);
            if(placed.outcome === 'Failure') {
                return Promise.resolve(placed);
            }
            return answerOrFailure('CreateTemporary', placed.prefix, undefined, async function() {
                // The temporary directory is there from the first bare prefix, as a machine's is always there.
                if(placed.prefix !== prefix) {
                    const made = await createDirectories(webBrowserTemporaryDirectory);
                    if(made.outcome === 'Failure') {
                        return failureOf(made.failure, made.code, 'CreateTemporary', placed.prefix);
                    }
                }
                while(true) {
                    const found = await lookup(`${placed.prefix}${Random.token(6)}`);
                    if(found.found === 'NoParent') {
                        return missing(found, 'CreateTemporary', placed.prefix, 'NotFound');
                    }
                    if(found.found === 'Nothing') {
                        await found.parent.getDirectoryHandle(found.name, { create: true });
                        return { outcome: 'Success', path: found.path };
                    }
                }
            });
        },
        removeAsynchronously: function(path, options) {
            return answerOrFailure('Remove', path, undefined, async function() {
                const found = await lookup(path);
                if(found.found === 'NoParent' && found.throughFile) {
                    return failureOf('NotDirectory', 'TypeMismatchError', 'Remove', path);
                }
                if(found.found !== 'Entry') {
                    return { outcome: 'Success', removed: false };
                }
                if(found.handle.kind === 'file') {
                    return failureOf('NotDirectory', 'TypeMismatchError', 'Remove', path);
                }
                if(found.parent === undefined) {
                    return failureOf('Busy', undefined, 'Remove', path);
                }
                // Without recursive, the browser refuses a directory that holds entries, as onlyIfEmpty asks.
                await found.parent.removeEntry(found.name, { recursive: options?.onlyIfEmpty !== true });
                return { outcome: 'Success', removed: true };
            });
        },
        list: refuseSynchronous('Directory.list', 'Directory.listAsynchronously'),
        create: refuseSynchronous('Directory.create', 'Directory.createAsynchronously'),
        copy: refuseSynchronous('Directory.copy', undefined),
        remove: refuseSynchronous('Directory.remove', 'Directory.removeAsynchronously'),
        createTemporary: refuseSynchronous('Directory.createTemporary', 'Directory.createTemporaryAsynchronously'),
    };

    const stream: FileSystemStreamInterface = {
        readInPieces: async function(path, eachPiece, options) {
            const pieceSizeInBytes = options?.pieceSizeInBytes ?? DefaultPieceSizeInBytes;
            if(!Number.isSafeInteger(pieceSizeInBytes) || pieceSizeInBytes < 1) {
                throw new RangeError(
                    `FileStream.readInPieces takes a piece size that is a whole number above zero, not ${String(pieceSizeInBytes)}`,
                );
            }
            const opened = await answerOrFailure('Read', path, undefined, async function() {
                const found = await fileAt(path, 'Read');
                return found.outcome === 'Failure'
                    ? found
                    : { outcome: 'Success' as const, content: await found.handle.getFile() };
            });
            if(opened.outcome === 'Failure') {
                return opened;
            }
            // What eachPiece throws is its own, so only the browser's reads are read as failures.
            for(let offset = 0; offset < opened.content.size; offset += pieceSizeInBytes) {
                const piece = await answerOrFailure('Read', path, undefined, async function() {
                    const bytes = await opened.content.slice(offset, offset + pieceSizeInBytes).arrayBuffer();
                    return { outcome: 'Success' as const, bytes: new Uint8Array(bytes) };
                });
                if(piece.outcome === 'Failure') {
                    return piece;
                }
                await eachPiece(piece.bytes);
            }
            return { outcome: 'Success' };
        },
        openWriterAsynchronously: async function(path, options) {
            const append = options?.append === true;
            const operation = append ? 'Append' : 'Write';
            const opened = await answerOrFailure(operation, path, undefined, async function() {
                const found = await writableFileAt(path, operation, options?.onlyIfMissing === true);
                if(found.outcome === 'Failure') {
                    return found;
                }
                return {
                    outcome: 'Success' as const,
                    sizeInBytes: append ? (await found.handle.getFile()).size : 0,
                    writable: await found.handle.createWritable({ keepExistingData: append }),
                };
            });
            if(opened.outcome === 'Failure') {
                return opened;
            }
            let sizeInBytes = opened.sizeInBytes;
            let position = 0;
            let closed: Promise<FileSystemResultType> | undefined;
            const requireOpen = function(): void {
                if(closed !== undefined) {
                    throw new BugError(`FileStream.openWriterAsynchronously: used after closing ${path}`);
                }
            };
            return {
                outcome: 'Success',
                writer: {
                    write: function(bytes) {
                        requireOpen();
                        // Opened to append, every write goes to the end, wherever the last one left off.
                        if(append) {
                            position = sizeInBytes;
                        }
                        const writtenAt = position;
                        position += bytes.length;
                        sizeInBytes = Math.max(sizeInBytes, position);
                        return answerOrFailure(operation, path, undefined, async function() {
                            await opened.writable.write({
                                type: 'write',
                                position: writtenAt,
                                data: new Uint8Array(bytes),
                            });
                            return { outcome: 'Success', bytesWritten: bytes.length };
                        });
                    },
                    sizeInBytes: async function() {
                        requireOpen();
                        return { outcome: 'Success', sizeInBytes };
                    },
                    // What was written reaches the file only as the writer closes, so nothing can reach it sooner.
                    flushToDisk: async function() {
                        requireOpen();
                        return unsupported('Flush', path, 'a writer before it closes');
                    },
                    close: function() {
                        closed ??= answerOrFailure(operation, path, undefined, async function() {
                            await opened.writable.close();
                            return { outcome: 'Success' };
                        });
                        return closed;
                    },
                },
            };
        },
        openReaderAsynchronously: async function(path) {
            const opened = await answerOrFailure('Read', path, undefined, async function() {
                const found = await fileAt(path, 'Read');
                if(found.outcome === 'Failure') {
                    return found;
                }
                // The reader holds the file as it is at the open, as the browser answers it.
                return {
                    outcome: 'Success' as const,
                    content: await found.handle.getFile(),
                    status: await statusOf(found.handle, found.path),
                };
            });
            if(opened.outcome === 'Failure') {
                return opened;
            }
            let closing = false;
            const requireOpen = function(): void {
                if(closing) {
                    throw new BugError(`FileStream.openReaderAsynchronously: read after closing ${path}`);
                }
            };
            return {
                outcome: 'Success',
                reader: {
                    status: async function() {
                        requireOpen();
                        return opened.status;
                    },
                    readText: function() {
                        requireOpen();
                        return answerOrFailure('Read', path, undefined, async function() {
                            return {
                                outcome: 'Success',
                                text: textOf(new Uint8Array(await opened.content.arrayBuffer())),
                            };
                        });
                    },
                    readInto: function(bytes, fromByte) {
                        requireOpen();
                        refuseBadRange('FileStream.openReaderAsynchronously', { fromByte, length: bytes.length });
                        return answerOrFailure('Read', path, undefined, async function() {
                            const read = await opened.content.slice(fromByte, fromByte + bytes.length).arrayBuffer();
                            bytes.set(new Uint8Array(read));
                            return { outcome: 'Success', bytesRead: read.byteLength };
                        });
                    },
                    close: async function() {
                        closing = true;
                        return { outcome: 'Success' };
                    },
                },
            };
        },
        openWriter: refuseSynchronous('FileStream.openWriter', 'FileStream.openWriterAsynchronously'),
        openAppender: refuseSynchronous('FileStream.openAppender', 'FileStream.openWriterAsynchronously with append'),
        openReader: refuseSynchronous('FileStream.openReader', 'FileStream.openReaderAsynchronously'),
    };

    const namedPipeWords = 'a web browser has no named pipes';
    const pipe: FilePipeInterface = {
        create: refuseAbsent('FilePipe.create', namedPipeWords),
        openForWriting: refuseAbsent('FilePipe.openForWriting', namedPipeWords),
        openForReading: refuseAbsent('FilePipe.openForReading', namedPipeWords),
    };

    const descriptorWords = 'a web browser hands out no file descriptors';
    const descriptor: FileDescriptorInterface = {
        open: refuseAbsent('FileDescriptor.open', descriptorWords),
        openForChild: refuseAbsent('FileDescriptor.openForChild', descriptorWords),
        status: refuseAbsent('FileDescriptor.status', descriptorWords),
        readInto: refuseAbsent('FileDescriptor.readInto', descriptorWords),
        readBytes: refuseAbsent('FileDescriptor.readBytes', descriptorWords),
        write: refuseAbsent('FileDescriptor.write', descriptorWords),
        setPermissions: refuseAbsent('FileDescriptor.setPermissions', descriptorWords),
        close: refuseAbsent('FileDescriptor.close', descriptorWords),
        // A question with an answer: a web browser holds no descriptor, so none is a terminal.
        isTerminal: function() {
            return false;
        },
    };

    const watch: FileWatchInterface = {
        watch: refuseAbsent('FileWatch.watch', "the browser's file system API tells no one of changes"),
    };

    return { file, directory: directoryOperations, stream, pipe, descriptor, watch };
}

/*
 * What the roots read from the browser: its storage, which holds the site's private storage where getDirectory is
 * there, and its folder picker, each undefined where the browser lacks it.
 */
export interface FileSystemWebBrowserHostInterface {
    readonly storage:
        { readonly getDirectory?: () => Promise<FileSystemWebBrowserDirectoryHandleInterface> } | undefined;
    readonly showDirectoryPicker:
        | ((options: { readonly mode: 'readwrite' }) => Promise<FileSystemWebBrowserDirectoryHandleInterface>)
        | undefined;
}

// The two places a web browser gives files from, each as a file system.
export interface FileSystemWebBrowserRootsInterface {
    // Whether this browser has the site's private storage: Chrome, Safari and Firefox do, on https or localhost.
    readonly hasPrivateStorage: () => boolean;
    /*
     * The site's private storage, the Origin Private File System: the site's own files, which no other site and no
     * folder on the machine sees. The browser keeps them as it keeps the site's other storage, so it may clear them
     * when space runs short unless the site has asked to keep them (`navigator.storage.persist()`). Refuses where the
     * browser lacks it, which hasPrivateStorage tells first.
     */
    readonly privateStorage: () => FileSystemAdapterInterface;
    // Whether this browser lets a site ask for a folder: Chromium's browsers do, on a page; Safari and Firefox don't.
    readonly hasFolderPicker: () => boolean;
    /*
     * A folder the person picks, as a file system held to it, to read and write; undefined when they close the picker
     * without choosing. The browser shows a picker only while it handles a click or a key press, so this is called
     * inside that handler, and the picker opens before this awaits anything. Refuses outside one, and in a browser
     * without a picker.
     */
    readonly pickFolder: () => Promise<FileSystemAdapterInterface | undefined>;
}

// The roots of the browser host gives, read when each is asked.
export function fileSystemWebBrowserRoots(host: FileSystemWebBrowserHostInterface): FileSystemWebBrowserRootsInterface {
    return {
        hasPrivateStorage: function() {
            return host.storage?.getDirectory !== undefined;
        },
        privateStorage: function() {
            if(host.storage?.getDirectory === undefined) {
                throw new Error(
                    "the site's private storage isn't in this web browser: a page or a worker has it on https or " +
                        'localhost, in a browser that answers navigator.storage.getDirectory',
                );
            }
            return fileSystemWebBrowserAdapter(host.storage.getDirectory());
        },
        hasFolderPicker: function() {
            return host.showDirectoryPicker !== undefined;
        },
        pickFolder: async function() {
            if(host.showDirectoryPicker === undefined) {
                throw new Error(
                    "a picked folder isn't in this web browser: only Chromium's browsers let a page ask for one",
                );
            }
            try {
                return fileSystemWebBrowserAdapter(await host.showDirectoryPicker({ mode: 'readwrite' }));
            }
            catch(error) {
                rethrowIfBug(error);
                const name = thrownName(error);
                // The person closed the picker without choosing.
                if(name === 'AbortError') {
                    return undefined;
                }
                if(name === 'SecurityError') {
                    throw new BugError(
                        'a folder can only be picked during a click or a key press: the browser shows its picker only ' +
                            'while it handles one, so FileSystemWebBrowserRoots.pickFolder is called inside that handler',
                    );
                }
                throw error;
            }
        },
    };
}

/*
 * The page or worker this runs in, with what this reads from it typed here, since nexus compiles without the DOM
 * library: the site's private storage, which a page served over plain http or a browser too old to have it lacks, and
 * the folder picker Chromium's browsers add to a page.
 */
const webBrowser = globalThis as typeof globalThis & {
    readonly navigator?: {
        readonly storage?: { readonly getDirectory?: () => Promise<FileSystemWebBrowserDirectoryHandleInterface> };
    };
    readonly showDirectoryPicker?: (options: {
        readonly mode: 'readwrite';
    }) => Promise<FileSystemWebBrowserDirectoryHandleInterface>;
};

// The roots of the web browser this runs in, each read as the browser has it.
export const FileSystemWebBrowserRoots: FileSystemWebBrowserRootsInterface = fileSystemWebBrowserRoots({
    storage: webBrowser.navigator?.storage,
    showDirectoryPicker: webBrowser.showDirectoryPicker?.bind(webBrowser),
});
