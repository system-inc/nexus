/*
 * A file of the memory file system (see FileSystemMemoryAdapter.ts): its content and status, shared by every name a hard
 * link gives it. Its times are read from the clock in effect (see Clock.ts).
 */

// Dependencies - Nexus
import { Clock } from '@nexus/source/time/Clock';

export class FileSystemMemoryFile {
    readonly type = 'File';
    readonly inode: bigint;
    bytes: Uint8Array<ArrayBuffer>;
    permissions: number;
    accessedAtInMilliseconds: number;
    modifiedAtInMilliseconds: number;
    // How many directory entries name the file.
    linkCount = 1;

    constructor(inode: bigint, bytes: Uint8Array<ArrayBuffer>, permissions: number) {
        const now = Clock.nowInMilliseconds();
        this.inode = inode;
        this.bytes = bytes;
        this.permissions = permissions;
        this.accessedAtInMilliseconds = now;
        this.modifiedAtInMilliseconds = now;
    }

    // Marks the file changed now.
    touch(): void {
        this.modifiedAtInMilliseconds = Clock.nowInMilliseconds();
    }
}
