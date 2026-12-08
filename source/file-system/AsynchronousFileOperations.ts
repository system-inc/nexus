/*
 * File's asynchronous path operations. They use the same policy and failure values as the synchronous calls,
 * while the filesystem work runs off the caller's event loop.
 */

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type { FileInterface } from '@nexus/source/file-system/File';
import { fileSystemPolicyRefusal } from '@nexus/source/file-system/FileSystemPolicy';
import { fileSystemFailure, fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';

export const AsynchronousFileOperations: Pick<
    FileInterface,
    | 'copyAsynchronously'
    | 'readTextAsynchronously'
    | 'readBytesAsynchronously'
    | 'moveAsynchronously'
    | 'createHardLinkAsynchronously'
    | 'removeAsynchronously'
    | 'flushToDiskAsynchronously'
    | 'setPermissionsAsynchronously'
    | 'volumeSpaceAsynchronously'
> = {
    copyAsynchronously: async function(from, to, options) {
        const refusal =
            fileSystemPolicyRefusal('Read', 'File.copyAsynchronously', 'Copy', from) ??
            fileSystemPolicyRefusal('Write', 'File.copyAsynchronously', 'Copy', to);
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
    setPermissionsAsynchronously: async function(path, permissions) {
        const refusal = fileSystemPolicyRefusal('Write', 'File.setPermissionsAsynchronously', 'SetPermissions', path);
        if(refusal !== undefined) return refusal;
        try {
            await NodeFileSystem.promises.chmod(path, permissions);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'SetPermissions', path);
        }
    },
    volumeSpaceAsynchronously: async function(path) {
        const refusal = fileSystemPolicyRefusal('Read', 'File.volumeSpaceAsynchronously', 'ReadFreeSpace', path);
        if(refusal !== undefined) return refusal;
        try {
            const status = await NodeFileSystem.promises.statfs(path);
            return {
                outcome: 'Success',
                blocks: status.blocks,
                freeBlocks: status.bfree,
                availableBlocks: status.bavail,
                blockSize: status.bsize,
            };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'ReadFreeSpace', path);
        }
    },
    readTextAsynchronously: async function(path) {
        const refusal = fileSystemPolicyRefusal('Read', 'File.readTextAsynchronously', 'Read', path);
        if(refusal !== undefined) return refusal;
        try {
            return { outcome: 'Success', text: await NodeFileSystem.promises.readFile(path, 'utf8') };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', path);
        }
    },
    readBytesAsynchronously: async function(path) {
        const refusal = fileSystemPolicyRefusal('Read', 'File.readBytesAsynchronously', 'Read', path);
        if(refusal !== undefined) return refusal;
        try {
            return { outcome: 'Success', bytes: await NodeFileSystem.promises.readFile(path) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', path);
        }
    },
    moveAsynchronously: async function(from, to) {
        const refusal =
            fileSystemPolicyRefusal('Write', 'File.moveAsynchronously', 'Move', from) ??
            fileSystemPolicyRefusal('Write', 'File.moveAsynchronously', 'Move', to);
        if(refusal !== undefined) return refusal;
        try {
            await NodeFileSystem.promises.rename(from, to);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Move', from, { target: to });
        }
    },
    createHardLinkAsynchronously: async function(existing, path) {
        const refusal =
            fileSystemPolicyRefusal('Write', 'File.createHardLinkAsynchronously', 'Link', existing) ??
            fileSystemPolicyRefusal('Write', 'File.createHardLinkAsynchronously', 'Link', path);
        if(refusal !== undefined) return refusal;
        try {
            await NodeFileSystem.promises.link(existing, path);
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Link', path, { target: existing });
        }
    },
    removeAsynchronously: async function(path) {
        const refusal = fileSystemPolicyRefusal('Write', 'File.removeAsynchronously', 'Remove', path);
        if(refusal !== undefined) return refusal;
        try {
            await NodeFileSystem.promises.unlink(path);
            return { outcome: 'Success', removed: true };
        }
        catch(error) {
            rethrowIfBug(error);
            if(isErrorNumberException(error) && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
                return { outcome: 'Success', removed: false };
            }
            if(isErrorNumberException(error) && (error.code === 'EISDIR' || error.code === 'EPERM')) {
                const status = await NodeFileSystem.promises.lstat(path, { bigint: true }).catch(() => undefined);
                if(status?.isDirectory())
                    return fileSystemFailureOf({ failure: 'IsDirectory', code: error.code, operation: 'Remove', path });
            }
            return fileSystemFailure(error, 'Remove', path);
        }
    },
    flushToDiskAsynchronously: async function(path) {
        const refusal = fileSystemPolicyRefusal('Write', 'File.flushToDiskAsynchronously', 'Flush', path);
        if(refusal !== undefined) return refusal;
        try {
            const handle = await NodeFileSystem.promises.open(path, 'r');
            try {
                await handle.sync();
            }
            finally {
                await handle.close();
            }
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Flush', path);
        }
    },
};
