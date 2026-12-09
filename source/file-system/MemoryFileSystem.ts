/*
 * A file system held in memory: memoryFileSystem(seed) makes one, with the files seed names already written, for work
 * run against it with runWithFileSystem (see FileSystem.ts), as a test that must touch no disk does, and the shape a
 * browser's file system follows.
 *
 * Each operation it supports answers as the machine's own disk does for the same call: the same success, and the same
 * failure kind, code and message, as Missing with `ENOENT` for a path not there, NotDirectory with `ENOTDIR` for a
 * directory's operation given a file. Paths are absolute from its root, /; a relative path is taken from the root.
 * Created files and directories take the mode a process with the usual umask, 022, would give them.
 *
 * It holds files and directories, and hard links between files. It has no symbolic links, named pipes, descriptors,
 * watches, owners or volume, so those operations answer an Other failure naming the operation, "cannot create /a: not
 * supported by the memory file system (FilePipe.create)". A file never refers to a disk, so a flush has nothing to do.
 * Access and change times are read from the clock in effect (see Clock.ts), so a case on its manual clock sees them.
 */

// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import { BugError } from '@nexus/source/errors/Bug';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import type { DirectoryCreateOptionsInterface, DirectoryEntryInterface } from '@nexus/source/file-system/Directory';
import type {
    FileByteRangeInterface,
    FileInterface,
    FileKindType,
    FileStatusInterface,
    FileWriteOptionsInterface,
    IdentifiedFileStatusInterface,
} from '@nexus/source/file-system/File';
import type { FileDescriptorInterface } from '@nexus/source/file-system/FileDescriptor';
import type { FilePipeInterface } from '@nexus/source/file-system/FilePipe';
import type {
    FileSystemDirectoryInterface,
    FileSystemInterface,
    FileSystemStreamInterface,
} from '@nexus/source/file-system/FileSystem';
import type {
    FileSystemFailureInterface,
    FileSystemFailureOptionsInterface,
    FileSystemOperationType,
    FileSystemResultType,
} from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailureOf, fileSystemFailureOfCode } from '@nexus/source/file-system/FileSystemResult';
import type { FileWatchInterface } from '@nexus/source/file-system/FileWatch';
import { Path } from '@nexus/source/file-system/Path';
import {
    byEntryName,
    bytesOf,
    DefaultPieceSizeInBytes,
    refuseBadRange,
} from '@nexus/source/file-system/PortableFileOperations';
import { generateRandomToken } from '@nexus/source/security/random/Random';
import { currentClock } from '@nexus/source/time/Clock';

// The root every path is taken from, and where a bare temporary prefix goes, as a machine's /tmp.
const memoryRoot = '/';
const memoryTemporaryDirectory = '/tmp';

// The bits a new file or directory's mode loses, as the usual umask takes them.
const memoryUmask = 0o022;
const defaultFileMode = 0o666;
const defaultDirectoryMode = 0o777;

// A file's content and status, shared by every name a hard link gives it.
interface MemoryFileInterface {
    readonly type: 'File';
    readonly inode: bigint;
    bytes: Uint8Array<ArrayBuffer>;
    permissions: number;
    accessedAtInMilliseconds: number;
    modifiedAtInMilliseconds: number;
    // How many directory entries name the file.
    linkCount: number;
}

interface MemoryDirectoryInterface {
    readonly type: 'Directory';
    readonly inode: bigint;
    readonly children: Map<string, MemoryEntryType>;
    permissions: number;
    accessedAtInMilliseconds: number;
    modifiedAtInMilliseconds: number;
}

type MemoryEntryType = MemoryFileInterface | MemoryDirectoryInterface;

/*
 * What is at a path: an entry, with the directory that holds it (none for the root); nothing, in a directory that is
 * there; or no directory to hold it, with the code the system gives, `ENOENT` when a directory above is missing and
 * `ENOTDIR` when a file stands in one's place.
 */
type MemoryLookupType =
    | {
          readonly found: 'Entry';
          readonly entry: MemoryEntryType;
          readonly parent: MemoryDirectoryInterface | undefined;
          readonly name: string;
          readonly path: string;
      }
    | { readonly found: 'Nothing'; readonly parent: MemoryDirectoryInterface; readonly name: string }
    | { readonly found: 'NoParent'; readonly code: 'ENOENT' | 'ENOTDIR' };

// What an open for writing found: the file, or the code the system gives for the open.
type MemoryOpenType =
    | { readonly outcome: 'Success'; readonly file: MemoryFileInterface }
    | { readonly outcome: 'Failure'; readonly code: string };

// How an open for writing treats the file: emptied, refused when something is there, made with a mode, set exactly.
interface MemoryOpenOptionsInterface {
    readonly truncate: boolean;
    readonly onlyIfMissing: boolean;
    readonly permissions: number | undefined;
    readonly exactPermissions: boolean;
}

// What a recursive make of directories did: the first it made, or the code the system gives for where it stopped.
type MemoryMakeDirectoriesType =
    | { readonly outcome: 'Success'; readonly firstCreated: string | undefined }
    | { readonly outcome: 'Failure'; readonly code: string };

// The failure of an operation this file system doesn't have, naming the door's function.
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
        words: `not supported by the memory file system (${functionName})`,
    });
}

// How a failure names a descriptor, as the machine's own file system does.
function descriptorName(descriptor: number): string {
    return `descriptor ${String(descriptor)}`;
}

// The bytes content is written as, copied, so the caller changing its array after the write changes nothing here.
function copiedBytes(content: string | Uint8Array): Uint8Array<ArrayBuffer> {
    return new Uint8Array(bytesOf(content));
}

// Bytes with more written over them at an offset, grown when they reach past the end.
function bytesWrittenAt(bytes: Uint8Array<ArrayBuffer>, written: Uint8Array, offset: number): Uint8Array<ArrayBuffer> {
    const grown = new Uint8Array(Math.max(bytes.length, offset + written.length));
    grown.set(bytes);
    grown.set(written, offset);
    return grown;
}

// Text read as the system reads a file: as UTF-8, a byte order mark kept.
function textOf(bytes: Uint8Array): string {
    return bytesToUtf8(bytes, { invalidBytes: 'Replace', byteOrderMark: 'Keep' });
}

// The status of an entry, with its identity, as a stat answers it.
function identifiedStatusOf(entry: MemoryEntryType): { readonly outcome: 'Success' } & IdentifiedFileStatusInterface {
    return {
        outcome: 'Success',
        type: entry.type,
        ownerUserId: 0,
        ownerGroupId: 0,
        hardLinkCount:
            entry.type === 'File'
                ? entry.linkCount
                : 2 +
                  [...entry.children.values()].filter(function(child) {
                      return child.type === 'Directory';
                  }).length,
        sizeInBytes: entry.type === 'File' ? entry.bytes.length : 0,
        accessedAtInMilliseconds: entry.accessedAtInMilliseconds,
        modifiedAtInMilliseconds: entry.modifiedAtInMilliseconds,
        permissions: entry.permissions,
        identity: { device: 0n, inode: entry.inode },
    };
}

// A file system held in memory, with each file seed names written, its directories made as needed.
export function memoryFileSystem(seed?: Readonly<Record<string, string | Uint8Array>>): FileSystemInterface {
    let nextInode = 1n;

    const newDirectory = function(permissions: number): MemoryDirectoryInterface {
        const now = currentClock().nowInMilliseconds();
        return {
            type: 'Directory',
            inode: nextInode++,
            children: new Map(),
            permissions,
            accessedAtInMilliseconds: now,
            modifiedAtInMilliseconds: now,
        };
    };

    const newFile = function(bytes: Uint8Array<ArrayBuffer>, permissions: number): MemoryFileInterface {
        const now = currentClock().nowInMilliseconds();
        return {
            type: 'File',
            inode: nextInode++,
            bytes,
            permissions,
            accessedAtInMilliseconds: now,
            modifiedAtInMilliseconds: now,
            linkCount: 1,
        };
    };

    const root = newDirectory(0o755);

    // Marks an entry of this tree changed now.
    const touch = function(entry: MemoryEntryType): void {
        // cohere-disable-next-line nexus/correctness-no-caller-data-mutation -- the entry is this file system's own tree, which no caller outside it holds
        entry.modifiedAtInMilliseconds = currentClock().nowInMilliseconds();
    };

    // The path made absolute from the root, with every . and .. resolved.
    const absolutePath = function(path: string): string {
        return Path.absolute(path, memoryRoot);
    };

    const namesOf = function(absolute: string): string[] {
        return absolute.split(Path.separator).filter(function(name) {
            return name !== '';
        });
    };

    const lookup = function(path: string): MemoryLookupType {
        // The system finds nothing at an empty path.
        if(path === '') {
            return { found: 'NoParent', code: 'ENOENT' };
        }
        const absolute = absolutePath(path);
        const names = namesOf(absolute);
        let directory = root;
        for(const [index, name] of names.entries()) {
            const entry = directory.children.get(name);
            if(index === names.length - 1) {
                return entry === undefined
                    ? { found: 'Nothing', parent: directory, name }
                    : { found: 'Entry', entry, parent: directory, name, path: absolute };
            }
            if(entry === undefined) {
                return { found: 'NoParent', code: 'ENOENT' };
            }
            if(entry.type === 'File') {
                return { found: 'NoParent', code: 'ENOTDIR' };
            }
            directory = entry;
        }
        return { found: 'Entry', entry: root, parent: undefined, name: '', path: absolute };
    };

    // The code the system gives for a path that names nothing.
    const missingCode = function(found: Exclude<MemoryLookupType, { readonly found: 'Entry' }>): string {
        return found.found === 'NoParent' ? found.code : 'ENOENT';
    };

    // Makes path and every directory above it that is missing, as a recursive mkdir does.
    const makeDirectories = function(path: string, permissions: number): MemoryMakeDirectoriesType {
        if(path === '') {
            return { outcome: 'Failure', code: 'ENOENT' };
        }
        const names = namesOf(absolutePath(path));
        let directory = root;
        let walked = memoryRoot;
        let firstCreated: string | undefined;
        for(const [index, name] of names.entries()) {
            walked = Path.join(walked, name);
            const entry = directory.children.get(name);
            if(entry === undefined) {
                const made = newDirectory(permissions);
                directory.children.set(name, made);
                touch(directory);
                firstCreated ??= walked;
                directory = made;
            }
            else if(entry.type === 'File') {
                // A file where the path itself would be is `EEXIST`; one above it, `ENOTDIR`.
                return { outcome: 'Failure', code: index === names.length - 1 ? 'EEXIST' : 'ENOTDIR' };
            }
            else {
                directory = entry;
            }
        }
        return { outcome: 'Success', firstCreated };
    };

    // Takes one name off a file, as unlink does, and off the directory that held it.
    const unlinkEntry = function(parent: MemoryDirectoryInterface, name: string): void {
        const entry = parent.children.get(name);
        if(entry?.type === 'File') {
            entry.linkCount--;
        }
        // cohere-disable-next-line nexus/correctness-no-caller-data-mutation -- the directory is this file system's own tree, which no caller outside it holds
        parent.children.delete(name);
        touch(parent);
    };

    // Opens the file at path for writing, made when missing, as an open with `O_CREAT` does.
    const openForWriting = function(path: string, options: MemoryOpenOptionsInterface): MemoryOpenType {
        const found = lookup(path);
        if(found.found === 'NoParent') {
            return { outcome: 'Failure', code: found.code };
        }
        if(found.found === 'Entry') {
            if(options.onlyIfMissing) {
                return { outcome: 'Failure', code: 'EEXIST' };
            }
            if(found.entry.type === 'Directory') {
                return { outcome: 'Failure', code: 'EISDIR' };
            }
            if(options.truncate) {
                found.entry.bytes = new Uint8Array(0);
                touch(found.entry);
            }
            if(options.exactPermissions && options.permissions !== undefined) {
                found.entry.permissions = options.permissions;
            }
            return { outcome: 'Success', file: found.entry };
        }
        const mode = options.permissions ?? defaultFileMode;
        const file = newFile(new Uint8Array(0), options.exactPermissions ? mode : mode & ~memoryUmask);
        found.parent.children.set(found.name, file);
        touch(found.parent);
        return { outcome: 'Success', file };
    };

    // The file at path for reading, or the code the system gives: `EISDIR` for a directory, as reading one does.
    const readableFile = function(path: string): MemoryOpenType {
        const found = lookup(path);
        if(found.found !== 'Entry') {
            return { outcome: 'Failure', code: missingCode(found) };
        }
        if(found.entry.type === 'Directory') {
            return { outcome: 'Failure', code: 'EISDIR' };
        }
        found.entry.accessedAtInMilliseconds = currentClock().nowInMilliseconds();
        return { outcome: 'Success', file: found.entry };
    };

    // Writes content into a new file at path in place of what is there, as an atomic write's rename does.
    const replaceAtomically = function(
        path: string,
        content: string | Uint8Array,
        options: FileWriteOptionsInterface,
    ): FileSystemResultType {
        const found = lookup(path);
        if(found.found === 'NoParent') {
            return fileSystemFailureOfCode(found.code, 'Write', path);
        }
        if(found.found === 'Entry' && options.onlyIfMissing === true) {
            return fileSystemFailureOfCode('EEXIST', 'Write', path);
        }
        if(found.found === 'Entry' && found.entry.type === 'Directory') {
            return fileSystemFailureOfCode('EISDIR', 'Write', path);
        }
        if(found.parent === undefined) {
            return fileSystemFailureOfCode('EISDIR', 'Write', path);
        }
        const mode = options.permissions ?? defaultFileMode;
        const file = newFile(copiedBytes(content), options.exactPermissions === true ? mode : mode & ~memoryUmask);
        unlinkEntry(found.parent, found.name);
        found.parent.children.set(found.name, file);
        return { outcome: 'Success' };
    };

    // Writes content at path, emptying the file first or adding to its end, as File.write and File.append do.
    const writeContent = function(
        path: string,
        content: string | Uint8Array,
        operation: 'Write' | 'Append',
        options: MemoryOpenOptionsInterface,
    ): FileSystemResultType {
        const opened = openForWriting(path, options);
        if(opened.outcome === 'Failure') {
            return fileSystemFailureOfCode(opened.code, operation, path);
        }
        opened.file.bytes = bytesWrittenAt(opened.file.bytes, bytesOf(content), opened.file.bytes.length);
        touch(opened.file);
        return { outcome: 'Success' };
    };

    // Answers a path's entry, or the failure the system gives for operation there.
    const entryAt = function(
        path: string,
        operation: FileSystemOperationType,
        options?: FileSystemFailureOptionsInterface,
    ):
        | { readonly outcome: 'Success'; readonly entry: MemoryEntryType; readonly path: string }
        | FileSystemFailureInterface {
        const found = lookup(path);
        if(found.found !== 'Entry') {
            return fileSystemFailureOfCode(missingCode(found), operation, path, options);
        }
        return { outcome: 'Success', entry: found.entry, path: found.path };
    };

    const moveEntry = function(from: string, to: string): FileSystemResultType {
        const source = lookup(from);
        if(source.found !== 'Entry') {
            return fileSystemFailureOfCode(missingCode(source), 'Move', from, { target: to });
        }
        const target = lookup(to);
        if(target.found === 'NoParent') {
            return fileSystemFailureOfCode(target.code, 'Move', from, { target: to });
        }
        if(target.found === 'Entry' && target.entry === source.entry) {
            return { outcome: 'Success' };
        }
        if(source.parent === undefined || (target.found === 'Entry' && target.parent === undefined)) {
            return fileSystemFailureOfCode('EBUSY', 'Move', from, { target: to });
        }
        if(source.entry.type === 'Directory') {
            const targetPath = absolutePath(to);
            // A directory moved inside itself would hold itself.
            if(targetPath.startsWith(`${source.path}${Path.separator}`)) {
                return fileSystemFailureOfCode('EINVAL', 'Move', from, { target: to });
            }
            if(target.found === 'Entry' && target.entry.type === 'File') {
                return fileSystemFailureOfCode('ENOTDIR', 'Move', from, { target: to });
            }
            if(target.found === 'Entry' && target.entry.type === 'Directory' && target.entry.children.size > 0) {
                return fileSystemFailureOfCode('ENOTEMPTY', 'Move', from, { target: to });
            }
        }
        else if(target.found === 'Entry' && target.entry.type === 'Directory') {
            return fileSystemFailureOfCode('EISDIR', 'Move', from, { target: to });
        }
        const targetParent = target.parent ?? root;
        if(target.found === 'Entry') {
            unlinkEntry(targetParent, target.name);
        }
        source.parent.children.delete(source.name);
        touch(source.parent);
        targetParent.children.set(target.name, source.entry);
        touch(targetParent);
        return { outcome: 'Success' };
    };

    const copyFile = function(from: string, to: string, onlyIfMissing: boolean): FileSystemResultType {
        const source = readableFile(from);
        if(source.outcome === 'Failure') {
            return fileSystemFailureOfCode(source.code, 'Copy', from, { target: to });
        }
        const target = lookup(to);
        if(target.found === 'NoParent') {
            return fileSystemFailureOfCode(target.code, 'Copy', from, { target: to });
        }
        if(target.found === 'Entry') {
            if(onlyIfMissing) {
                return fileSystemFailureOfCode('EEXIST', 'Copy', from, { target: to });
            }
            if(target.entry.type === 'Directory') {
                return fileSystemFailureOfCode('EISDIR', 'Copy', from, { target: to });
            }
            // Copied over an existing file, the file keeps its own name and mode, as copyfile writes into it.
            target.entry.bytes = new Uint8Array(source.file.bytes);
            touch(target.entry);
            return { outcome: 'Success' };
        }
        target.parent.children.set(target.name, newFile(new Uint8Array(source.file.bytes), source.file.permissions));
        touch(target.parent);
        return { outcome: 'Success' };
    };

    const linkFile = function(existing: string, path: string): FileSystemResultType {
        const source = lookup(existing);
        if(source.found !== 'Entry') {
            return fileSystemFailureOfCode(missingCode(source), 'Link', path, { target: existing });
        }
        // A hard link to a directory is refused, as the system refuses one.
        if(source.entry.type === 'Directory') {
            return fileSystemFailureOfCode('EPERM', 'Link', path, { target: existing });
        }
        const target = lookup(path);
        if(target.found === 'NoParent') {
            return fileSystemFailureOfCode(target.code, 'Link', path, { target: existing });
        }
        if(target.found === 'Entry') {
            return fileSystemFailureOfCode('EEXIST', 'Link', path, { target: existing });
        }
        source.entry.linkCount++;
        target.parent.children.set(target.name, source.entry);
        touch(target.parent);
        return { outcome: 'Success' };
    };

    const removeFile = function(path: string): FileSystemResultType<{ readonly removed: boolean }> {
        const found = lookup(path);
        if(found.found !== 'Entry') {
            return { outcome: 'Success', removed: false };
        }
        if(found.entry.type === 'Directory' || found.parent === undefined) {
            return fileSystemFailureOfCode('EISDIR', 'Remove', path);
        }
        unlinkEntry(found.parent, found.name);
        return { outcome: 'Success', removed: true };
    };

    const listEntries = function(
        path: string,
        recursive: boolean,
        skipped: ReadonlySet<string>,
    ): FileSystemResultType<{ readonly entries: readonly DirectoryEntryInterface[] }> {
        const found = entryAt(path, 'List', { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        if(found.outcome === 'Failure') {
            return found;
        }
        if(found.entry.type === 'File') {
            return fileSystemFailureOfCode('ENOTDIR', 'List', path, { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        }
        const entries: DirectoryEntryInterface[] = [];
        const walk = function(directory: MemoryDirectoryInterface, relative: string): void {
            for(const [name, entry] of directory.children) {
                if(entry.type === 'Directory' && skipped.has(name)) {
                    continue;
                }
                const entryName = relative === '' ? name : Path.join(relative, name);
                const type: FileKindType = entry.type;
                entries.push({ name: entryName, type });
                if(recursive && entry.type === 'Directory') {
                    walk(entry, entryName);
                }
            }
        };
        walk(found.entry, '');
        found.entry.accessedAtInMilliseconds = currentClock().nowInMilliseconds();
        return { outcome: 'Success', entries: entries.sort(byEntryName) };
    };

    // Copies every entry of source into target, replacing a file and merging a directory, as a recursive cp does.
    const copyInto = function(source: MemoryDirectoryInterface, target: MemoryDirectoryInterface): string | undefined {
        for(const [name, entry] of source.children) {
            const there = target.children.get(name);
            if(entry.type === 'Directory') {
                if(there?.type === 'File') {
                    return 'ERR_FS_CP_DIR_TO_NON_DIR';
                }
                const into = there ?? newDirectory(entry.permissions);
                // cohere-disable-next-line nexus/correctness-no-caller-data-mutation -- the target is this file system's own tree, which no caller outside it holds
                target.children.set(name, into);
                const code = copyInto(entry, into);
                if(code !== undefined) {
                    return code;
                }
            }
            else {
                if(there?.type === 'Directory') {
                    return 'ERR_FS_CP_NON_DIR_TO_DIR';
                }
                if(there !== undefined) {
                    unlinkEntry(target, name);
                }
                // cohere-disable-next-line nexus/correctness-no-caller-data-mutation -- the target is this file system's own tree, which no caller outside it holds
                target.children.set(name, newFile(new Uint8Array(entry.bytes), entry.permissions));
            }
        }
        touch(target);
        return undefined;
    };

    const copyDirectory = function(from: string, to: string): FileSystemResultType {
        const source = lookup(from);
        if(source.found !== 'Entry') {
            return fileSystemFailureOfCode(missingCode(source), 'Copy', from, { target: to });
        }
        if(source.entry.type === 'File') {
            return fileSystemFailureOfCode('ENOTDIR', 'Copy', from, {
                target: to,
                codeMeanings: { ENOTDIR: 'NotDirectory' },
            });
        }
        const targetPath = to === '' ? '' : absolutePath(to);
        if(targetPath === source.path || targetPath.startsWith(`${source.path}${Path.separator}`)) {
            return fileSystemFailureOfCode('ERR_FS_CP_EINVAL', 'Copy', from, { target: to });
        }
        const target = lookup(to);
        if(target.found === 'Entry' && target.entry.type === 'File') {
            return fileSystemFailureOfCode('ERR_FS_CP_DIR_TO_NON_DIR', 'Copy', from, { target: to });
        }
        const made = makeDirectories(to, source.entry.permissions);
        if(made.outcome === 'Failure') {
            return fileSystemFailureOfCode(made.code, 'Copy', from, { target: to });
        }
        const into = lookup(to);
        if(into.found !== 'Entry' || into.entry.type !== 'Directory') {
            throw new BugError(`the memory file system made ${to} as a directory and then found none there`);
        }
        const code = copyInto(source.entry, into.entry);
        return code === undefined
            ? { outcome: 'Success' }
            : fileSystemFailureOfCode(code, 'Copy', from, { target: to });
    };

    // Removes a directory as Directory.remove does; through names how a path through a file answers.
    const removeDirectory = function(
        path: string,
        onlyIfEmpty: boolean,
        throughFile: 'Nothing' | 'NotDirectory',
    ): FileSystemResultType<{ readonly removed: boolean }> {
        const found = lookup(path);
        if(found.found === 'NoParent' && found.code === 'ENOTDIR' && throughFile === 'NotDirectory') {
            return fileSystemFailureOfCode('ENOTDIR', 'Remove', path, { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        }
        if(found.found !== 'Entry') {
            return { outcome: 'Success', removed: false };
        }
        if(found.entry.type === 'File') {
            return fileSystemFailureOfCode('ENOTDIR', 'Remove', path, { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        }
        if(onlyIfEmpty && found.entry.children.size > 0) {
            return fileSystemFailureOfCode('ENOTEMPTY', 'Remove', path);
        }
        if(found.parent === undefined) {
            return fileSystemFailureOfCode('EBUSY', 'Remove', path);
        }
        found.parent.children.delete(found.name);
        touch(found.parent);
        return { outcome: 'Success', removed: true };
    };

    const placeTemporaryPrefix = function(prefix: string): FileSystemResultType<{ readonly prefix: string }> {
        if(prefix !== '' && Path.name(prefix) !== prefix) {
            return { outcome: 'Success', prefix };
        }
        return { outcome: 'Success', prefix: Path.join(memoryTemporaryDirectory, prefix) };
    };

    const createTemporary = function(prefix: string): FileSystemResultType<{ readonly path: string }> {
        const placed = placeTemporaryPrefix(prefix);
        if(placed.outcome === 'Failure') {
            return placed;
        }
        // The temporary directory is there from the first bare prefix, as a machine's is always there.
        if(placed.prefix !== prefix) {
            const made = makeDirectories(memoryTemporaryDirectory, defaultDirectoryMode & ~memoryUmask);
            if(made.outcome === 'Failure') {
                return fileSystemFailureOfCode(made.code, 'CreateTemporary', placed.prefix);
            }
        }
        while(true) {
            const path = `${placed.prefix}${generateRandomToken(6)}`;
            const found = lookup(path);
            if(found.found === 'NoParent') {
                return fileSystemFailureOfCode(found.code, 'CreateTemporary', placed.prefix);
            }
            if(found.found === 'Nothing') {
                found.parent.children.set(found.name, newDirectory(0o700));
                touch(found.parent);
                return { outcome: 'Success', path: absolutePath(path) };
            }
        }
    };

    const createDirectory = function(
        path: string,
        options?: DirectoryCreateOptionsInterface,
    ): FileSystemResultType<{ readonly created: boolean }> {
        const mode = (options?.permissions ?? defaultDirectoryMode) & ~memoryUmask;
        const directoryCodeMeanings = { ENOTDIR: 'NotDirectory', EEXIST: 'NotDirectory' } as const;
        if(options?.onlyIfMissing !== true && options?.createParents !== false) {
            const made = makeDirectories(path, mode);
            if(made.outcome === 'Failure') {
                return fileSystemFailureOfCode(made.code, 'Create', path, { codeMeanings: directoryCodeMeanings });
            }
            return { outcome: 'Success', created: made.firstCreated !== undefined };
        }
        if(options?.createParents !== false) {
            const made = makeDirectories(Path.directory(path || '.'), mode);
            if(made.outcome === 'Failure') {
                return fileSystemFailureOfCode(made.code, 'Create', path, { codeMeanings: directoryCodeMeanings });
            }
        }
        const found = lookup(path);
        if(found.found === 'NoParent') {
            return fileSystemFailureOfCode(found.code, 'Create', path);
        }
        if(found.found === 'Entry') {
            if(found.entry.type === 'File') {
                return fileSystemFailureOfCode('EEXIST', 'Create', path, { codeMeanings: { EEXIST: 'NotDirectory' } });
            }
            if(options?.onlyIfMissing === true) {
                return fileSystemFailureOfCode('EEXIST', 'Create', path);
            }
            return { outcome: 'Success', created: false };
        }
        found.parent.children.set(found.name, newDirectory(mode));
        touch(found.parent);
        return { outcome: 'Success', created: true };
    };

    const file: FileInterface = {
        readText: function(path) {
            const read = readableFile(path);
            return read.outcome === 'Failure'
                ? fileSystemFailureOfCode(read.code, 'Read', path)
                : { outcome: 'Success', text: textOf(read.file.bytes) };
        },
        readBytes: function(path) {
            const read = readableFile(path);
            return read.outcome === 'Failure'
                ? fileSystemFailureOfCode(read.code, 'Read', path)
                : { outcome: 'Success', bytes: new Uint8Array(read.file.bytes) };
        },
        readByteRange: function(path, range) {
            refuseBadRange('File.readByteRange', range);
            const read = readableFile(path);
            return read.outcome === 'Failure'
                ? fileSystemFailureOfCode(read.code, 'Read', path)
                : { outcome: 'Success', bytes: read.file.bytes.slice(range.fromByte, range.fromByte + range.length) };
        },
        write: function(path, content, options) {
            if(options?.createDirectories === true) {
                const made = makeDirectories(Path.directory(path || '.'), defaultDirectoryMode & ~memoryUmask);
                if(made.outcome === 'Failure') {
                    return fileSystemFailureOfCode(made.code, 'Write', path, {
                        codeMeanings: { EEXIST: 'NotDirectory', ENOTDIR: 'NotDirectory' },
                    });
                }
            }
            if(options?.atomic === true) {
                return replaceAtomically(path, content, options);
            }
            return writeContent(path, content, 'Write', {
                truncate: true,
                onlyIfMissing: options?.onlyIfMissing === true,
                permissions: options?.permissions,
                exactPermissions: options?.exactPermissions === true,
            });
        },
        append: function(path, content) {
            return writeContent(path, content, 'Append', {
                truncate: false,
                onlyIfMissing: false,
                permissions: undefined,
                exactPermissions: false,
            });
        },
        exists: function(path) {
            return lookup(path).found === 'Entry';
        },
        missing: function(path) {
            return lookup(path).found !== 'Entry';
        },
        isExecutable: function(path) {
            const found = lookup(path);
            return found.found === 'Entry' && (found.entry.permissions & 0o111) !== 0;
        },
        status: function(path) {
            const found = entryAt(path, 'ReadStatus');
            if(found.outcome === 'Failure') {
                return found;
            }
            const status = identifiedStatusOf(found.entry);
            const fileStatus: { readonly outcome: 'Success' } & FileStatusInterface = {
                outcome: 'Success',
                type: status.type,
                ownerUserId: status.ownerUserId,
                ownerGroupId: status.ownerGroupId,
                hardLinkCount: status.hardLinkCount,
                sizeInBytes: status.sizeInBytes,
                accessedAtInMilliseconds: status.accessedAtInMilliseconds,
                modifiedAtInMilliseconds: status.modifiedAtInMilliseconds,
                permissions: status.permissions,
            };
            return fileStatus;
        },
        statusAsynchronously: async function(path, options) {
            return file.identifiedStatus(path, options);
        },
        identifiedStatus: function(path) {
            const found = entryAt(path, 'ReadStatus');
            return found.outcome === 'Failure' ? found : identifiedStatusOf(found.entry);
        },
        realPath: function(path) {
            const found = entryAt(path, 'Resolve');
            return found.outcome === 'Failure' ? found : { outcome: 'Success', realPath: found.path };
        },
        remove: function(path) {
            return removeFile(path);
        },
        move: function(from, to) {
            return moveEntry(from, to);
        },
        copy: function(from, to, options) {
            return copyFile(from, to, options?.onlyIfMissing === true);
        },
        setPermissions: function(path, permissions) {
            const found = entryAt(path, 'SetPermissions');
            if(found.outcome === 'Failure') {
                return found;
            }
            found.entry.permissions = permissions & 0o7777;
            return { outcome: 'Success' };
        },
        setOwnership: function(path) {
            return unsupported('SetOwnership', path, 'File.setOwnership');
        },
        setTimes: function(path, times) {
            const found = entryAt(path, 'SetTimes');
            if(found.outcome === 'Failure') {
                return found;
            }
            found.entry.accessedAtInMilliseconds = times.accessedAtInMilliseconds;
            found.entry.modifiedAtInMilliseconds = times.modifiedAtInMilliseconds;
            return { outcome: 'Success' };
        },
        createSymbolicLink: function(target, path) {
            return unsupported('Link', path, 'File.createSymbolicLink');
        },
        createHardLink: function(existing, path) {
            return linkFile(existing, path);
        },
        // Nothing here is a symbolic link, so a path that is there answers as the system answers for one that isn't.
        readSymbolicLink: function(path) {
            const found = entryAt(path, 'ReadLink');
            return found.outcome === 'Failure'
                ? found
                : fileSystemFailureOfCode('EINVAL', 'ReadLink', path, { codeMeanings: { EINVAL: 'Other' } });
        },
        flushToDisk: function(path) {
            const found = entryAt(path, 'Flush');
            return found.outcome === 'Failure' ? found : { outcome: 'Success' };
        },
        setSize: function(path, lengthInBytes) {
            if(!Number.isSafeInteger(lengthInBytes) || lengthInBytes < 0)
                throw new RangeError('File.setSize needs a nonnegative integer length');
            const found = entryAt(path, 'Write');
            if(found.outcome === 'Failure') {
                return found;
            }
            if(found.entry.type === 'Directory') {
                return fileSystemFailureOfCode('EISDIR', 'Write', path);
            }
            const resized = new Uint8Array(lengthInBytes);
            resized.set(found.entry.bytes.subarray(0, lengthInBytes));
            found.entry.bytes = resized;
            touch(found.entry);
            return { outcome: 'Success' };
        },
        freeBytes: function(path) {
            return unsupported('ReadFreeSpace', path, 'File.freeBytes');
        },
        identity: function(path) {
            const found = entryAt(path, 'ReadStatus');
            return found.outcome === 'Failure'
                ? found
                : { outcome: 'Success', identity: { device: 0n, inode: found.entry.inode } };
        },
        readTextAsynchronously: async function(path) {
            return file.readText(path);
        },
        readBytesAsynchronously: async function(path) {
            return file.readBytes(path);
        },
        moveAsynchronously: async function(from, to) {
            return moveEntry(from, to);
        },
        createHardLinkAsynchronously: async function(existing, path) {
            return linkFile(existing, path);
        },
        removeAsynchronously: async function(path) {
            return removeFile(path);
        },
        volumeSpaceAsynchronously: async function(path) {
            return unsupported('ReadFreeSpace', path, 'File.volumeSpaceAsynchronously');
        },
        setPermissionsAsynchronously: async function(path, permissions) {
            return file.setPermissions(path, permissions);
        },
        flushToDiskAsynchronously: async function(path) {
            return file.flushToDisk(path);
        },
        copyAsynchronously: async function(from, to, options) {
            return copyFile(from, to, options?.onlyIfMissing === true);
        },
        writeAsynchronously: async function(path, content, options) {
            if(options?.exactPermissions === true && options.permissions === undefined) {
                throw new BugError('File.writeAsynchronously: exact permissions need a mode');
            }
            return writeContent(path, content, options?.append === true ? 'Append' : 'Write', {
                truncate: options?.append !== true,
                onlyIfMissing: options?.onlyIfMissing === true,
                permissions: options?.permissions,
                exactPermissions: options?.exactPermissions === true,
            });
        },
    };

    const directory: FileSystemDirectoryInterface = {
        placeTemporaryPrefix,
        createTemporary,
        createTemporaryAsynchronously: async function(prefix) {
            return createTemporary(prefix);
        },
        list: function(path, options) {
            const recursive = options?.recursive === true;
            return listEntries(path, recursive, new Set(recursive ? (options?.skipDirectoriesNamed ?? []) : []));
        },
        listAsynchronously: async function(path) {
            return listEntries(path, false, new Set());
        },
        create: createDirectory,
        createAsynchronously: async function(path, options) {
            const made = makeDirectories(path, (options?.permissions ?? defaultDirectoryMode) & ~memoryUmask);
            if(made.outcome === 'Failure') {
                return fileSystemFailureOfCode(made.code, 'Create', path, {
                    codeMeanings: { ENOTDIR: 'NotDirectory', EEXIST: 'NotDirectory' },
                });
            }
            return {
                outcome: 'Success',
                created: made.firstCreated !== undefined,
                ...(made.firstCreated === undefined ? {} : { firstCreated: made.firstCreated }),
            };
        },
        copy: copyDirectory,
        remove: function(path, options) {
            return removeDirectory(path, options?.onlyIfEmpty === true, 'Nothing');
        },
        // The system's asynchronous remove asks what is at the path first, which a path through a file fails.
        removeAsynchronously: async function(path, options) {
            return removeDirectory(path, options?.onlyIfEmpty === true, 'NotDirectory');
        },
    };

    const stream: FileSystemStreamInterface = {
        openWriter: function(path, options) {
            const operation = options?.append === true ? 'Append' : 'Write';
            const opened = openForWriting(path, {
                truncate: options?.append !== true,
                onlyIfMissing: options?.onlyIfMissing === true,
                permissions: options?.permissions,
                exactPermissions: false,
            });
            if(opened.outcome === 'Failure') {
                return fileSystemFailureOfCode(opened.code, operation, path);
            }
            let closing = false;
            return {
                outcome: 'Success',
                writer: {
                    write: function(content) {
                        if(closing) {
                            throw new BugError(`FileStream.openWriter: wrote to ${path} after its writer was closed`);
                        }
                        opened.file.bytes = bytesWrittenAt(
                            opened.file.bytes,
                            bytesOf(content),
                            opened.file.bytes.length,
                        );
                        touch(opened.file);
                    },
                    close: async function() {
                        closing = true;
                        return { outcome: 'Success' };
                    },
                },
            };
        },
        readInPieces: async function(path, eachPiece, options) {
            const pieceSizeInBytes = options?.pieceSizeInBytes ?? DefaultPieceSizeInBytes;
            if(!Number.isSafeInteger(pieceSizeInBytes) || pieceSizeInBytes < 1) {
                throw new RangeError(
                    `FileStream.readInPieces takes a piece size that is a whole number above zero, not ${String(pieceSizeInBytes)}`,
                );
            }
            const read = readableFile(path);
            if(read.outcome === 'Failure') {
                return fileSystemFailureOfCode(read.code, 'Read', path);
            }
            // Read from the file as it is at each piece, as a read through a held descriptor sees what is written meanwhile.
            for(let offset = 0; offset < read.file.bytes.length; offset += pieceSizeInBytes) {
                await eachPiece(read.file.bytes.slice(offset, offset + pieceSizeInBytes));
            }
            return { outcome: 'Success' };
        },
        openAppender: function(path, options) {
            const operation = options?.append === true ? 'Append' : 'Write';
            const opened = openForWriting(path, {
                truncate: options?.append !== true,
                onlyIfMissing: options?.onlyIfMissing === true,
                permissions: options?.permissions,
                exactPermissions: false,
            });
            if(opened.outcome === 'Failure') {
                return fileSystemFailureOfCode(opened.code, operation, path);
            }
            let length = opened.file.bytes.length;
            let closed = false;
            const refuseClosed = function(call: string): void {
                if(closed) {
                    throw new BugError(`FileStream.openAppender: ${call} ${path} after its appender was closed`);
                }
            };
            return {
                outcome: 'Success',
                appender: {
                    append: function(content) {
                        refuseClosed('appended to');
                        const bytes = bytesOf(content);
                        opened.file.bytes = bytesWrittenAt(opened.file.bytes, bytes, length);
                        length += bytes.length;
                        touch(opened.file);
                        return { outcome: 'Success' };
                    },
                    cutBackTo: function(lengthInBytes) {
                        refuseClosed('cut back');
                        if(!Number.isSafeInteger(lengthInBytes) || lengthInBytes < 0 || lengthInBytes > length) {
                            throw new RangeError(
                                `FileStream.openAppender cuts ${path} back to a whole number from 0 to ${String(length)}, not ${String(lengthInBytes)}`,
                            );
                        }
                        opened.file.bytes = opened.file.bytes.slice(0, lengthInBytes);
                        length = lengthInBytes;
                        touch(opened.file);
                        return { outcome: 'Success' };
                    },
                    lengthInBytes: function() {
                        return length;
                    },
                    close: function() {
                        closed = true;
                        return { outcome: 'Success' };
                    },
                },
            };
        },
        openWriterAsynchronously: async function(path, options) {
            const operation = options?.append === true ? 'Append' : 'Write';
            const opened = openForWriting(path, {
                truncate: options?.append !== true,
                onlyIfMissing: options?.onlyIfMissing === true,
                permissions: options?.permissions,
                exactPermissions: false,
            });
            if(opened.outcome === 'Failure') {
                return fileSystemFailureOfCode(opened.code, operation, path);
            }
            let position = 0;
            let closing = false;
            const requireOpen = function(): void {
                if(closing) {
                    throw new BugError(`FileStream.openWriterAsynchronously: used after closing ${path}`);
                }
            };
            return {
                outcome: 'Success',
                writer: {
                    write: async function(bytes) {
                        requireOpen();
                        // Opened to append, every write goes to the end, wherever the last one left off.
                        if(options?.append === true) {
                            position = opened.file.bytes.length;
                        }
                        opened.file.bytes = bytesWrittenAt(opened.file.bytes, bytes, position);
                        position += bytes.length;
                        touch(opened.file);
                        return { outcome: 'Success', bytesWritten: bytes.length };
                    },
                    sizeInBytes: async function() {
                        requireOpen();
                        return { outcome: 'Success', sizeInBytes: opened.file.bytes.length };
                    },
                    flushToDisk: async function() {
                        requireOpen();
                        return { outcome: 'Success' };
                    },
                    close: async function() {
                        closing = true;
                        return { outcome: 'Success' };
                    },
                },
            };
        },
        openReaderAsynchronously: async function(path) {
            const found = entryAt(path, 'Read');
            if(found.outcome === 'Failure') {
                return found;
            }
            let closing = false;
            const requireOpen = function(): void {
                if(closing) {
                    throw new BugError(`FileStream.openReaderAsynchronously: read after closing ${path}`);
                }
            };
            // A directory opens, as the system opens one to read, and fails each read of bytes.
            const held = found.entry;
            return {
                outcome: 'Success',
                reader: {
                    status: async function() {
                        requireOpen();
                        return identifiedStatusOf(held);
                    },
                    readText: async function() {
                        requireOpen();
                        return held.type === 'Directory'
                            ? fileSystemFailureOfCode('EISDIR', 'Read', path)
                            : { outcome: 'Success', text: textOf(held.bytes) };
                    },
                    readInto: async function(bytes, fromByte) {
                        requireOpen();
                        refuseBadRange('FileStream.openReaderAsynchronously', { fromByte, length: bytes.length });
                        if(held.type === 'Directory') {
                            return fileSystemFailureOfCode('EISDIR', 'Read', path);
                        }
                        const read = held.bytes.subarray(fromByte, fromByte + bytes.length);
                        bytes.set(read);
                        return { outcome: 'Success', bytesRead: read.length };
                    },
                    close: async function() {
                        closing = true;
                        return { outcome: 'Success' };
                    },
                },
            };
        },
        openReader: function(path) {
            const found = entryAt(path, 'Read');
            if(found.outcome === 'Failure') {
                return found;
            }
            let closed = false;
            const refuseClosed = function(call: string): void {
                if(closed) {
                    throw new BugError(`FileStream.openReader: ${call} ${path} after its reader was closed`);
                }
            };
            const held = found.entry;
            return {
                outcome: 'Success',
                reader: {
                    readRange: function(range: FileByteRangeInterface) {
                        refuseBadRange('FileStream.openReader', range);
                        refuseClosed('read');
                        return held.type === 'Directory'
                            ? fileSystemFailureOfCode('EISDIR', 'Read', path)
                            : {
                                  outcome: 'Success',
                                  bytes: held.bytes.slice(range.fromByte, range.fromByte + range.length),
                              };
                    },
                    sizeInBytes: function() {
                        refuseClosed('asked the size of');
                        return { outcome: 'Success', sizeInBytes: held.type === 'File' ? held.bytes.length : 0 };
                    },
                    status: function() {
                        refuseClosed('asked the status of');
                        return identifiedStatusOf(held);
                    },
                    close: function() {
                        closed = true;
                    },
                },
            };
        },
    };

    const pipe: FilePipeInterface = {
        create: function(path) {
            return unsupported('Create', path, 'FilePipe.create');
        },
        openForWriting: function(path) {
            return unsupported('Write', path, 'FilePipe.openForWriting');
        },
        openForReading: function(path) {
            return unsupported('Read', path, 'FilePipe.openForReading');
        },
    };

    const descriptor: FileDescriptorInterface = {
        open: function(path, options) {
            return unsupported(options.access === 'Read' ? 'Read' : 'Write', path, 'FileDescriptor.open');
        },
        openForChild: function(path, start, options) {
            return unsupported(options?.append === true ? 'Append' : 'Write', path, 'FileDescriptor.openForChild');
        },
        status: function(openDescriptor) {
            return unsupported('ReadStatus', descriptorName(openDescriptor), 'FileDescriptor.status');
        },
        readInto: function(openDescriptor) {
            return unsupported('Read', descriptorName(openDescriptor), 'FileDescriptor.readInto');
        },
        readBytes: function(openDescriptor) {
            return unsupported('Read', descriptorName(openDescriptor), 'FileDescriptor.readBytes');
        },
        write: function(openDescriptor) {
            return unsupported('Write', descriptorName(openDescriptor), 'FileDescriptor.write');
        },
        setPermissions: function(openDescriptor) {
            return unsupported('SetPermissions', descriptorName(openDescriptor), 'FileDescriptor.setPermissions');
        },
        close: function(openDescriptor) {
            return unsupported('Close', descriptorName(openDescriptor), 'FileDescriptor.close');
        },
        // Memory holds no descriptor, so none is a terminal.
        isTerminal: function() {
            return false;
        },
    };

    const watch: FileWatchInterface = {
        watch: function(path) {
            return unsupported('Watch', path, 'FileWatch.watch');
        },
    };

    for(const [path, content] of Object.entries(seed ?? {})) {
        requireSuccessOutcome(file.write(path, copiedBytes(content), { createDirectories: true }));
    }

    return { file, directory, stream, pipe, descriptor, watch };
}
