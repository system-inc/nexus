/*
 * Create named pipes and open their read and write ends without blocking the process. FilePipe is what code calls: each
 * call goes to the file system this work is in (see FileSystem.ts).
 */

// Dependencies - Nexus
import { currentFileSystem } from '@nexus/source/file-system/FileSystem';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';

export interface FileNamedPipeCreateOptionsInterface {
    // The pipe's mode, exactly as given, since the system's mkfifo sets it past the process's umask.
    readonly permissions?: number;
}

export interface FilePipeWriteOptionsInterface {
    /*
     * Opens even when nothing reads the pipe yet, by holding a read end of its own, so what is written waits in the pipe
     * for a reader to come, and a reader never sees the pipe end while this writer holds it.
     */
    readonly evenWithoutReader?: boolean;
}

// A named pipe open for writing, closed by its owner.
export interface FilePipeWriterInterface {
    /*
     * Puts content in the pipe without waiting, text as UTF-8 and bytes as they are, and answers how many bytes went in:
     * fewer than the content's when the pipe had room for only part. A pipe with no room fails Other with `EAGAIN`.
     * Writing after close is the caller's defect, so it throws.
     */
    readonly write: (content: string | Uint8Array) => FileSystemResultType<{ readonly writtenBytes: number }>;
    // Closes this end. A close the system refuses is let go, since the process's exit takes the descriptor back anyway.
    readonly close: () => void;
}

// A named pipe open for reading, closed by its owner.
export interface FilePipeReaderInterface {
    /*
     * What has reached the pipe since the last read, without waiting: no bytes when nothing has. Reading after close is
     * the caller's defect, so it throws.
     */
    readonly read: () => FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>;
    // Closes this end. A close the system refuses is let go, since the process's exit takes the descriptor back anyway.
    readonly close: () => void;
}

export interface FilePipeInterface {
    /*
     * Creates a named pipe at the path, through the system's mkfifo, since Node makes none. Fails AlreadyExists when
     * something is already there, and NotFound when the directory above isn't.
     */
    readonly create: (path: string, options?: FileNamedPipeCreateOptionsInterface) => FileSystemResultType;
    /*
     * Opens the named pipe at the path for writing without waiting. Fails NoReader when nothing holds it open to read,
     * unless evenWithoutReader; NotFound when nothing is there; NotNamedPipe when something else is.
     */
    readonly openForWriting: (
        path: string,
        options?: FilePipeWriteOptionsInterface,
    ) => FileSystemResultType<{ readonly pipe: FilePipeWriterInterface }>;
    // Opens the named pipe at the path for reading without waiting, whether or not anything writes to it.
    readonly openForReading: (path: string) => FileSystemResultType<{ readonly pipe: FilePipeReaderInterface }>;
}

export const FilePipe: FilePipeInterface = {
    create: function(path, options) {
        return currentFileSystem().pipe.create(path, options);
    },
    openForWriting: function(path, options) {
        return currentFileSystem().pipe.openForWriting(path, options);
    },
    openForReading: function(path) {
        return currentFileSystem().pipe.openForReading(path);
    },
};
