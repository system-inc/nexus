/*
 * What you do to a file, and the questions you ask of any path, through the house's file system: `File`, each call
 * answering a result in Adamic's host shape (see FileSystemResult.ts) rather than throwing, except `exists` and
 * `missing`, which answer a question. It is the proving ground for Adamic's `adamic:file-system/File`, and every call
 * passes the test's seal first (see FileSystemPolicy.ts). Synchronous only, as Adamic's host is today.
 */

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { fileSystemPolicyRefusal } from '@nexus/source/file-system/FileSystemPolicy';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailure } from '@nexus/source/file-system/FileSystemResult';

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
}

export interface FileStatusOptionsInterface {
    // Answers for the link itself when false; true, the default, answers for what the link points to.
    readonly followSymbolicLinks?: boolean;
}

export interface FileCopyOptionsInterface {
    // Fails AlreadyExists when something is already at the target, rather than replacing it.
    readonly onlyIfMissing?: boolean;
}

export interface FileStatusInterface {
    readonly type: FileKindType;
    readonly sizeInBytes: number;
    readonly modifiedAtInMilliseconds: number;
    // The mode's permission bits, mode & 0o7777.
    readonly permissions: number;
}

export interface FileInterface {
    // The file's text, read as UTF-8.
    readonly readText: (path: string) => FileSystemResultType<{ readonly text: string }>;
    // The file's bytes, as Node's Buffer typed as the Uint8Array it is, with no copy.
    readonly readBytes: (path: string) => FileSystemResultType<{ readonly bytes: Uint8Array }>;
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
    readonly status: (path: string, options?: FileStatusOptionsInterface) => FileSystemResultType<FileStatusInterface>;
    // The path with every symbolic link followed and every . and .. resolved.
    readonly realPath: (path: string) => FileSystemResultType<{ readonly realPath: string }>;
    // Removes a file or a symbolic link. Nothing there succeeds with removed false, since nothing at the path is what
    // the caller wanted; a directory fails IsDirectory.
    readonly remove: (path: string) => FileSystemResultType<{ readonly removed: boolean }>;
    // Renames from to to, replacing a file at to.
    readonly move: (from: string, to: string) => FileSystemResultType;
    readonly copy: (from: string, to: string, options?: FileCopyOptionsInterface) => FileSystemResultType;
    readonly setPermissions: (path: string, permissions: number) => FileSystemResultType;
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
    catch {
        return false;
    }
}

/*
 * Writes content beside path under a name only this writer holds, the process's id and a random UUID, then renames it
 * over path, or for onlyIfMissing links it there, which fails `EEXIST` when something is already at path. A name shared
 * between writers would let one rename the other's half-written file into place. The writing file is removed when
 * anything fails.
 */
function writeAtomically(path: string, content: string | Uint8Array, options: FileWriteOptionsInterface): void {
    const writingPath = `${path}.${String(process.pid)}.${crypto.randomUUID()}.writing`;
    try {
        NodeFileSystem.writeFileSync(writingPath, content, {
            flag: 'wx',
            ...(options.permissions === undefined ? {} : { mode: options.permissions }),
        });
        if(options.onlyIfMissing === true) {
            NodeFileSystem.linkSync(writingPath, path);
            NodeFileSystem.rmSync(writingPath, { force: true });
        }
        else {
            NodeFileSystem.renameSync(writingPath, path);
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
            return fileSystemFailure(error, 'Read', path);
        }
    },
    readBytes: function(path: string): FileSystemResultType<{ readonly bytes: Uint8Array }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.readBytes', 'Read', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            return { outcome: 'Success', bytes: NodeFileSystem.readFileSync(path) };
        }
        catch(error) {
            return fileSystemFailure(error, 'Read', path);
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
            else {
                NodeFileSystem.writeFileSync(path, content, {
                    ...(options?.onlyIfMissing === true ? { flag: 'wx' } : {}),
                    ...(options?.permissions === undefined ? {} : { mode: options.permissions }),
                });
            }
            return { outcome: 'Success' };
        }
        catch(error) {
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
                modifiedAtInMilliseconds: status.mtimeMs,
                permissions: status.mode & 0o7777,
            };
        }
        catch(error) {
            return fileSystemFailure(error, 'ReadStatus', path);
        }
    },
    realPath: function(path: string): FileSystemResultType<{ readonly realPath: string }> {
        const refusal = fileSystemPolicyRefusal('Read', 'File.realPath', 'Resolve', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            return { outcome: 'Success', realPath: NodeFileSystem.realpathSync(path) };
        }
        catch(error) {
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
            return fileSystemFailure(error, 'SetPermissions', path);
        }
    },
};
