/*
 * What every file system shares, the machine's own and the memory one alike: the bytes content is written as, the
 * check a byte range must pass, the size a read in pieces takes, and the order a listing answers in. It imports nothing
 * from Node, so the memory file system that uses it loads wherever the code runs, a browser included.
 */

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import type { DirectoryEntryInterface } from '@nexus/source/file-system/Directory';
import type { FileByteRangeInterface } from '@nexus/source/file-system/File';

// The bytes content is written as: text as UTF-8, bytes as they are.
export function bytesOf(content: string | Uint8Array): Uint8Array {
    return typeof content === 'string' ? utf8ToBytes(content) : content;
}

// The most bytes a piece of a read in pieces holds when the caller names no size, as Node's own read stream reads.
export const DefaultPieceSizeInBytes = 64 * 1024;

// Throws for a range that isn't whole numbers no less than zero, the caller's defect, naming the call that was given it.
export function refuseBadRange(call: string, range: FileByteRangeInterface): void {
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

// Orders entries by name in code unit order, the same on every machine and in every locale, as every file system lists.
export function byEntryName(first: DirectoryEntryInterface, second: DirectoryEntryInterface): number {
    if(first.name === second.name) {
        return 0;
    }
    return first.name < second.name ? -1 : 1;
}
