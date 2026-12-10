// Directory's operations on the machine's own disk, through node:fs: list, create, copy, remove and make temporary ones.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type {
    DirectoryCreateOptionsInterface,
    DirectoryEntryInterface,
    DirectoryListOptionsInterface,
    DirectoryRemoveOptionsInterface,
} from '@nexus/source/file-system/Directory';
import type { FileKindType } from '@nexus/source/file-system/File';
import type { FileSystemDirectoryInterface } from '@nexus/source/file-system/FileSystem';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailure, fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import { byEntryName } from '@nexus/source/file-system/PortableFileOperations';
import { NativeFile } from '@nexus/source/file-system/native/NativeFile';
import { Machine } from '@nexus/source/system/Machine';
import { ProcessNativeAdapter } from '@nexus/source/system/process/ProcessNativeAdapter';

// The kind of what a directory entry is.
function kindOfEntry(entry: NodeFileSystem.Dirent): FileKindType {
    if(entry.isFile()) {
        return 'File';
    }
    if(entry.isDirectory()) {
        return 'Directory';
    }
    if(entry.isSymbolicLink()) {
        return 'SymbolicLink';
    }
    if(entry.isFIFO()) {
        return 'NamedPipe';
    }
    if(entry.isSocket()) {
        return 'Socket';
    }
    if(entry.isCharacterDevice()) {
        return 'CharacterDevice';
    }
    return entry.isBlockDevice() ? 'BlockDevice' : 'Other';
}

// Every entry below root, named relative to it, walking into no directory whose name skipped holds.
function listSkipping(root: string, skipped: ReadonlySet<string>): DirectoryEntryInterface[] {
    const entries: DirectoryEntryInterface[] = [];
    const walk = function(relative: string): void {
        for(const entry of NodeFileSystem.readdirSync(Path.join(root || '.', relative), { withFileTypes: true })) {
            if(entry.isDirectory() && skipped.has(entry.name)) {
                continue;
            }
            const name = relative === '' ? entry.name : Path.join(relative, entry.name);
            entries.push({ name, type: kindOfEntry(entry) });
            if(entry.isDirectory()) {
                walk(name);
            }
        }
    };
    walk('');
    return entries;
}

// Whether the system says something other than a directory, or a link to one, is at the path.
function isOtherThanDirectoryThere(path: string): boolean {
    try {
        return NodeFileSystem.statSync(path, { throwIfNoEntry: false })?.isDirectory() === false;
    }
    catch(error) {
        // A path the system can't look at, as one through a file or a loop of links, says nothing is there.
        if(isErrorNumberException(error) && typeof error.code === 'string') {
            return false;
        }
        throw error;
    }
}

// Where the path itself must be a directory, `ENOTDIR` says it isn't one, and a recursive mkdir meets `EEXIST` only where
// a file stands in a directory's place.
const directoryCodeMeanings = { ENOTDIR: 'NotDirectory', EEXIST: 'NotDirectory' } as const;

export const NativeDirectory: FileSystemDirectoryInterface = {
    /*
     * A bare name goes under the system's temporary directory, by its real path (see Machine.temporaryDirectory), so no
     * caller joins the two by hand. A temporary directory the machine can't find fails in the machine's own words, as a
     * failure to create there.
     */
    placeTemporaryPrefix: function(prefix: string): FileSystemResultType<{ readonly prefix: string }> {
        if(prefix !== '' && Path.name(prefix) !== prefix) {
            return { outcome: 'Success', prefix };
        }
        const temporary = Machine.temporaryDirectory();
        if(temporary.outcome === 'Success') {
            return { outcome: 'Success', prefix: Path.join(temporary.path, prefix) };
        }
        return fileSystemFailureOf({
            failure: temporary.failure === 'NotFound' || temporary.failure === 'Sealed' ? temporary.failure : 'Other',
            code: temporary.code,
            operation: 'CreateTemporary',
            path: prefix,
            words: temporary.message,
        });
    },
    createTemporaryAsynchronously: async function(prefix) {
        const placed = NativeDirectory.placeTemporaryPrefix(prefix);
        if(placed.outcome === 'Failure') return placed;
        try {
            return { outcome: 'Success', path: await NodeFileSystem.promises.mkdtemp(placed.prefix) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'CreateTemporary', placed.prefix);
        }
    },
    removeAsynchronously: async function(path, options) {
        try {
            if(options?.onlyIfEmpty) await NodeFileSystem.promises.rmdir(path);
            else {
                const status = await NodeFileSystem.promises.lstat(path);
                if(!status.isDirectory())
                    return fileSystemFailureOf({ failure: 'NotDirectory', code: 'ENOTDIR', operation: 'Remove', path });
                await NodeFileSystem.promises.rm(path, { recursive: true });
            }
            return { outcome: 'Success', removed: true };
        }
        catch(error) {
            rethrowIfBug(error);
            if(isErrorNumberException(error) && error.code === 'ENOENT') return { outcome: 'Success', removed: false };
            return fileSystemFailure(error, 'Remove', path, { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        }
    },
    listAsynchronously: async function(path) {
        try {
            const children = await NodeFileSystem.promises.readdir(path, { withFileTypes: true });
            return {
                outcome: 'Success',
                entries: children.map((entry) => ({ name: entry.name, type: kindOfEntry(entry) })).sort(byEntryName),
            };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'List', path, { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        }
    },
    createAsynchronously: async function(path, options) {
        try {
            const firstCreated = await NodeFileSystem.promises.mkdir(path, {
                recursive: true,
                mode: options?.permissions,
            });
            return {
                outcome: 'Success',
                created: firstCreated !== undefined,
                ...(firstCreated === undefined ? {} : { firstCreated }),
            };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Create', path, { codeMeanings: directoryCodeMeanings });
        }
    },
    list: function(
        path: string,
        options?: DirectoryListOptionsInterface,
    ): FileSystemResultType<{ readonly entries: readonly DirectoryEntryInterface[] }> {
        try {
            const recursive = options?.recursive === true;
            if(recursive && options?.skipDirectoriesNamed !== undefined) {
                return {
                    outcome: 'Success',
                    entries: listSkipping(path, new Set(options.skipDirectoriesNamed)).sort(byEntryName),
                };
            }
            // node:fs resolves a relative path against the machine's own working directory, so the root is read there too.
            const root = recursive && path !== '' ? Path.absolute(path, ProcessNativeAdapter.workingDirectory()) : path;
            const entries = NodeFileSystem.readdirSync(path, { withFileTypes: true, recursive }).map(
                function(entry): DirectoryEntryInterface {
                    return {
                        name: recursive
                            ? Path.relative(
                                  // node:fs answered this entry's parent against the same working directory.
                                  Path.absolute(
                                      Path.join(entry.parentPath, entry.name),
                                      ProcessNativeAdapter.workingDirectory(),
                                  ),
                                  root,
                              )
                            : entry.name,
                        type: kindOfEntry(entry),
                    };
                },
            );
            return { outcome: 'Success', entries: entries.sort(byEntryName) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'List', path, { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        }
    },
    create: function(
        path: string,
        options?: DirectoryCreateOptionsInterface,
    ): FileSystemResultType<{ readonly created: boolean }> {
        if(options?.onlyIfMissing !== true && options?.createParents !== false) {
            try {
                // A recursive mkdir answers the first directory it created, or undefined when every one was there.
                const created = NodeFileSystem.mkdirSync(path, { recursive: true, mode: options?.permissions });
                return { outcome: 'Success', created: created !== undefined };
            }
            catch(error) {
                rethrowIfBug(error);
                return fileSystemFailure(error, 'Create', path, { codeMeanings: directoryCodeMeanings });
            }
        }
        try {
            if(options?.createParents !== false)
                NodeFileSystem.mkdirSync(Path.directory(path || '.'), { recursive: true, mode: options?.permissions });
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Create', path, { codeMeanings: directoryCodeMeanings });
        }
        try {
            NodeFileSystem.mkdirSync(path, { mode: options?.permissions });
            return { outcome: 'Success', created: true };
        }
        catch(error) {
            rethrowIfBug(error);
            // `EEXIST` is the answer a lock's caller wants when a directory is there, and a mistake when a file is.
            const existing =
                isErrorNumberException(error) && error.code === 'EEXIST' ? NativeFile.status(path) : undefined;
            if(options?.onlyIfMissing !== true && existing?.outcome === 'Success' && existing.type === 'Directory')
                return { outcome: 'Success', created: false };
            const fileThere = existing?.outcome === 'Success' && existing.type !== 'Directory';
            return fileSystemFailure(
                error,
                'Create',
                path,
                fileThere ? { codeMeanings: { EEXIST: 'NotDirectory' } } : {},
            );
        }
    },
    copy: function(from: string, to: string): FileSystemResultType {
        if(isOtherThanDirectoryThere(from)) {
            return fileSystemFailureOf({
                failure: 'NotDirectory',
                code: 'ENOTDIR',
                operation: 'Copy',
                path: from,
                target: to,
            });
        }
        try {
            NodeFileSystem.cpSync(from, to, { recursive: true });
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Copy', from, { target: to });
        }
    },
    remove: function(
        path: string,
        options?: DirectoryRemoveOptionsInterface,
    ): FileSystemResultType<{ readonly removed: boolean }> {
        let status: NodeFileSystem.Stats | undefined;
        try {
            status = NodeFileSystem.lstatSync(path, { throwIfNoEntry: false });
        }
        catch(error) {
            rethrowIfBug(error);
            // A path through something that isn't a directory has nothing at it.
            if(isErrorNumberException(error) && error.code === 'ENOTDIR') {
                return { outcome: 'Success', removed: false };
            }
            return fileSystemFailure(error, 'Remove', path);
        }
        if(status === undefined) {
            return { outcome: 'Success', removed: false };
        }
        if(!status.isDirectory()) {
            // `ENOTDIR` is what rmdir answers for the same path; the module asks first, so a file is never removed here.
            return fileSystemFailureOf({ failure: 'NotDirectory', code: 'ENOTDIR', operation: 'Remove', path });
        }
        try {
            if(options?.onlyIfEmpty === true) {
                NodeFileSystem.rmdirSync(path);
            }
            else {
                NodeFileSystem.rmSync(path, { recursive: true });
            }
            return { outcome: 'Success', removed: true };
        }
        catch(error) {
            rethrowIfBug(error);
            // Removed by someone else between the look and the remove, the goal holds.
            if(isErrorNumberException(error) && error.code === 'ENOENT') {
                return { outcome: 'Success', removed: false };
            }
            return fileSystemFailure(error, 'Remove', path, { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        }
    },
    createTemporary: function(prefix: string): FileSystemResultType<{ readonly path: string }> {
        const placed = NativeDirectory.placeTemporaryPrefix(prefix);
        if(placed.outcome === 'Failure') {
            return placed;
        }
        try {
            return { outcome: 'Success', path: NodeFileSystem.mkdtempSync(placed.prefix) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'CreateTemporary', placed.prefix);
        }
    },
};
