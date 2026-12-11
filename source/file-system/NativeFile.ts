// File's whole-file and path operations on the machine's own disk, through node:fs, each answering its result.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { BugError, rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type {
    FileByteRangeInterface,
    FileCopyOptionsInterface,
    FileIdentityInterface,
    FileInterface,
    FileOpenOptionsInterface,
    FileRealPathOptionsInterface,
    FileStatusInterface,
    FileStatusOptionsInterface,
    FileTimesInterface,
    FileWriteOptionsInterface,
} from '@nexus/source/file-system/File';
import { fileSystemFailure, type FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import {
    identifiedStatusOf,
    kindAt,
    kindOf,
    openFlags,
    readRangeFromDescriptor,
} from '@nexus/source/file-system/NativeFileHandleOperations';
import { Path } from '@nexus/source/file-system/Path';
import { refuseBadRange } from '@nexus/source/file-system/PortableFileOperations';
import { NativeAsynchronousFileOperations } from '@nexus/source/file-system/native-file/NativeAsynchronousFileOperations';
import { Random } from '@nexus/source/security/Random';
import { RandomNativeAdapter } from '@nexus/source/security/random/RandomNativeAdapter';

// The codes a file system answers when it can't flush a directory, which keeps its names by its own means.
const directoryFlushRefusals = new Set(['EINVAL', 'ENOTSUP', 'EPERM', 'EISDIR']);

// Whether a path holds a .. name, stepping back from the name before it. Windows separates names with either slash.
function stepsBack(path: string): boolean {
    return path.split(Path.separator === '/' ? '/' : /[\\/]/u).includes('..');
}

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
 * between writers would let one rename the other's half-written file into place, so the UUID draws from the platform's
 * own random: two works handed randoms on the same seed would draw the same name. When durable, the writing file is
 * flushed before it takes path's name and the directory after. The writing file is removed when anything fails.
 */
function writeAtomically(path: string, content: string | Uint8Array, options: FileWriteOptionsInterface): void {
    const writingPath = `${path}.${String(process.pid)}.${Random.uuid(RandomNativeAdapter.fillBytes)}.writing`;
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

export const NativeFile: FileInterface = {
    ...NativeAsynchronousFileOperations,
    readText: function(path: string): FileSystemResultType<{ readonly text: string }> {
        try {
            return { outcome: 'Success', text: NodeFileSystem.readFileSync(path, 'utf8') };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', path);
        }
    },
    readBytes: function(path: string): FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }> {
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
        return NodeFileSystem.existsSync(path);
    },
    missing: function(path: string): boolean {
        return !NodeFileSystem.existsSync(path);
    },
    isExecutable: function(path: string): boolean {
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
        try {
            /*
             * Node's own realpath before 26.14 folds each .. into the name before it without looking, so it resolves
             * `missing/../a.txt` where the system finds nothing at missing. A path that steps back is walked by the
             * system's first, so it fails where the system's does on every Node.
             */
            if(options?.spelledAsOnDisk !== true && stepsBack(path)) {
                NodeFileSystem.realpathSync.native(path);
            }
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
                if(options.durable) return await NativeFile.flushToDiskAsynchronously(Path.directory(path || '.'));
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
