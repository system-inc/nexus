/*
 * A directory of the memory file system (see FileSystemMemoryAdapter.ts), which owns its entries: each name placed in it
 * or taken from it goes through its methods, which mark it changed as the system marks a directory whose names change,
 * and keep a file's count of names in step. Its times are read from the clock in effect (see Clock.ts).
 */

// Dependencies - Nexus
import type { FileSystemMemoryFile } from '@nexus/source/file-system/file-system-memory-adapter/FileSystemMemoryFile';
import { Clock } from '@nexus/source/time/Clock';

export type FileSystemMemoryEntryType = FileSystemMemoryFile | FileSystemMemoryDirectory;

// Makes the entries a copy adds, each numbered in the file system it is copied into.
export interface FileSystemMemoryEntryMakerInterface {
    readonly newDirectory: (permissions: number) => FileSystemMemoryDirectory;
    readonly newFile: (bytes: Uint8Array<ArrayBuffer>, permissions: number) => FileSystemMemoryFile;
}

export class FileSystemMemoryDirectory {
    readonly type = 'Directory';
    readonly inode: bigint;
    permissions: number;
    accessedAtInMilliseconds: number;
    modifiedAtInMilliseconds: number;

    private readonly entries = new Map<string, FileSystemMemoryEntryType>();

    constructor(inode: bigint, permissions: number) {
        const now = Clock.nowInMilliseconds();
        this.inode = inode;
        this.permissions = permissions;
        this.accessedAtInMilliseconds = now;
        this.modifiedAtInMilliseconds = now;
    }

    // The directory's entries by name, in the order they were placed.
    get children(): ReadonlyMap<string, FileSystemMemoryEntryType> {
        return this.entries;
    }

    // Marks the directory changed now.
    touch(): void {
        this.modifiedAtInMilliseconds = Clock.nowInMilliseconds();
    }

    // Puts entry in the directory under name, a name nothing holds yet or one a move goes over.
    place(name: string, entry: FileSystemMemoryEntryType): void {
        this.entries.set(name, entry);
        this.touch();
    }

    // Takes the name off the directory, the entry going on elsewhere or nowhere, as a move's source and rmdir do.
    remove(name: string): void {
        this.entries.delete(name);
        this.touch();
    }

    // Takes one name off a file, as unlink does, and off the directory.
    unlink(name: string): void {
        const entry = this.entries.get(name);
        if(entry?.type === 'File') {
            entry.linkCount--;
        }
        this.remove(name);
    }

    // Puts entry under name in place of what the name held, as an atomic write's rename does.
    replace(name: string, entry: FileSystemMemoryEntryType): void {
        this.unlink(name);
        this.entries.set(name, entry);
    }

    /*
     * Copies every entry of source in, replacing a file and merging a directory, as a recursive cp does, and answers the
     * code the system gives where it stops. The directory is marked changed once its whole copy is in.
     */
    copyFrom(source: FileSystemMemoryDirectory, maker: FileSystemMemoryEntryMakerInterface): string | undefined {
        for(const [name, entry] of source.children) {
            const there = this.entries.get(name);
            if(entry.type === 'Directory') {
                if(there?.type === 'File') {
                    return 'ERR_FS_CP_DIR_TO_NON_DIR';
                }
                const into = there ?? maker.newDirectory(entry.permissions);
                this.entries.set(name, into);
                const code = into.copyFrom(entry, maker);
                if(code !== undefined) {
                    return code;
                }
            }
            else {
                if(there?.type === 'Directory') {
                    return 'ERR_FS_CP_NON_DIR_TO_DIR';
                }
                if(there !== undefined) {
                    this.unlink(name);
                }
                this.entries.set(name, maker.newFile(new Uint8Array(entry.bytes), entry.permissions));
            }
        }
        this.touch();
        return undefined;
    }
}
