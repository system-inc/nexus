// Hash a file using a reader supplied by its owner.

// Dependencies - Nexus
import { startHash } from '@nexus/source/encoding/hashing/Hash';
import { checkHashTextOptions, type HashOptionsInterface } from '@nexus/source/encoding/hashing/HashOptions';
import { FileStream, type FileStreamInterface } from '@nexus/source/file-system/FileStream';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';

export interface FileHashInterface {
    // Reads one piece at a time. A failed read returns its filesystem failure, even after earlier pieces were read.
    readonly hash: (
        path: string,
        options?: HashOptionsInterface,
    ) => Promise<FileSystemResultType<{ readonly hash: string }>>;
}

export function fileHashOver(reader: Pick<FileStreamInterface, 'readInPieces'>): FileHashInterface {
    return {
        hash: async function(path, options) {
            checkHashTextOptions('FileHash.hash', options?.algorithm ?? 'Sha256', options);
            const state = startHash(options);
            const read = await reader.readInPieces(path, function(bytes) {
                state.add(bytes);
            });
            if(read.outcome === 'Failure') return read;
            return { outcome: 'Success', hash: state.finish(options) };
        },
    };
}

export const FileHash: FileHashInterface = fileHashOver(FileStream);
