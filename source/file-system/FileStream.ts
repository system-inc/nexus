/*
 * File readers, writers and appenders that hold the opened file until close, and reads that deliver one piece at a time.
 * FileStream is what code calls: each open goes to the file system this work is in (see FileSystem.ts), and what it
 * opened answers from there until it is closed.
 */

// Dependencies - Nexus
import { Utf8StreamDecoder } from '@nexus/source/encoding/Utf8StreamDecoder';
import { bestEffort, OutcomeFailureError } from '@nexus/source/errors/Outcome';
import type {
    FileByteRangeInterface,
    FileOpenOptionsInterface,
    IdentifiedFileStatusInterface,
} from '@nexus/source/file-system/File';
import { currentFileSystem } from '@nexus/source/file-system/FileSystem';
import { fileSystemFailureOfCode, type FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { DefaultPieceSizeInBytes } from '@nexus/source/file-system/PortableFileOperations';

// A file open for writing in pieces, closed by the caller that opened it.
export interface FileWriterInterface {
    /*
     * Adds content after what came before it: text as UTF-8, bytes as they are. The write reaches the disk while the
     * process goes on, and a failure is kept for close to answer, so after one the rest is let go. Writing to a closed
     * writer is the caller's defect, so it throws.
     */
    readonly write: (content: string | Uint8Array) => void;
    /*
     * Ends the writer once what was written has reached the file, and answers the first failure a write met, or
     * Success. Called again, it answers the same.
     */
    readonly close: () => Promise<FileSystemResultType>;
}

// A file open for adding to its end in order, which can cut what it holds back to an earlier length; closed by its owner.
export interface FileAppenderInterface {
    /*
     * Adds content at the end, text as UTF-8 and bytes as they are, before it answers. A failure leaves the length at what
     * did reach the file.
     */
    readonly append: (content: string | Uint8Array) => FileSystemResultType;
    /*
     * Cuts the file back to lengthInBytes, and the next append goes on from there. A length that isn't a whole number
     * between zero and the length now is the caller's defect, so it throws a RangeError.
     */
    readonly cutBackTo: (lengthInBytes: number) => FileSystemResultType;
    // How long the file is, as this appender has added to it and cut it.
    readonly lengthInBytes: () => number;
    // Closes the file; called again, it answers Success. Appending or cutting after is the caller's defect, so it throws.
    readonly close: () => FileSystemResultType;
}

// A file open for reading at chosen places, through one descriptor, closed by its owner.
export interface FileReaderInterface {
    /*
     * The bytes of one range, as File.readByteRange reads them: fewer than length when the file ends first, none from at
     * or past its end. A range that isn't whole numbers no less than zero, or a read after close, is the caller's
     * defect, so it throws.
     */
    readonly readRange: (
        range: FileByteRangeInterface,
    ) => FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }>;
    // How long the file is now. Asking after close is the caller's defect, so it throws.
    readonly sizeInBytes: () => FileSystemResultType<{ readonly sizeInBytes: number }>;
    /*
     * The status of what this reader holds open, as FileDescriptor.status answers it, so what was opened is judged
     * rather than whatever the path names since. Asking after close is the caller's defect, so it throws.
     */
    readonly status: () => FileSystemResultType<IdentifiedFileStatusInterface>;
    // Closes the file. A close the system refuses is let go, since nothing was written.
    readonly close: () => void;
}

export interface FileReadInPiecesOptionsInterface {
    // The most bytes one piece holds, a whole number above zero: 64 KiB unless given.
    readonly pieceSizeInBytes?: number;
}

// How FileStream.openReader opens a file.
export interface FileReaderOpenOptionsInterface {
    /*
     * Fails IsSymbolicLink when false and a link is at the path, opened with `O_NOFOLLOW`, so a link put there after the
     * path was looked at is refused rather than read through. A link in a directory above the path is still followed.
     * True, the default, opens what a link points to.
     */
    readonly followSymbolicLinks?: boolean;
    /*
     * Opens with `O_NONBLOCK`, so a named pipe nothing writes to answers at once rather than holding the process until
     * something does. A regular file reads as it would without it.
     */
    readonly withoutBlocking?: boolean;
}

// A writer owned by its opener. Each write reports the bytes the system took, including a short write.
export interface AsynchronousFileWriterInterface {
    readonly write: (bytes: Uint8Array) => Promise<FileSystemResultType<{ readonly bytesWritten: number }>>;
    readonly sizeInBytes: () => Promise<FileSystemResultType<{ readonly sizeInBytes: number }>>;
    readonly flushToDisk: () => Promise<FileSystemResultType>;
    readonly close: () => Promise<FileSystemResultType>;
}

// An asynchronous reader holds one descriptor from open through close. Reads are positional.
export interface AsynchronousFileReaderInterface {
    readonly readText: () => Promise<FileSystemResultType<{ readonly text: string }>>;
    readonly status: () => Promise<FileSystemResultType<IdentifiedFileStatusInterface>>;
    readonly readInto: (
        bytes: Uint8Array,
        fromByte: number,
    ) => Promise<FileSystemResultType<{ readonly bytesRead: number }>>;
    readonly close: () => Promise<FileSystemResultType>;
}

export interface FileStreamInterface {
    /*
     * Opens the file for writing in pieces, emptying it first unless append. The open answers at once, so a missing
     * directory or a refused permission is a failure here rather than later; what the writer meets after is answered by
     * its close.
     */
    readonly openWriterAsynchronously: (
        path: string,
        options?: FileOpenOptionsInterface,
    ) => Promise<FileSystemResultType<{ readonly writer: AsynchronousFileWriterInterface }>>;
    readonly openWriter: (
        path: string,
        options?: FileOpenOptionsInterface,
    ) => FileSystemResultType<{ readonly writer: FileWriterInterface }>;
    /*
     * Reads the file a piece at a time, in order, handing each to eachPiece, so a file of any size never sits in memory
     * whole. A piece eachPiece answers with a promise is waited on before the next is read, so a slow consumer slows the
     * read rather than letting pieces pile up. Answers Success once the last piece is handed over, or the failure that
     * stopped the read; what eachPiece throws goes on up, as its own.
     */
    readonly readInPieces: (
        path: string,
        eachPiece: (bytes: Uint8Array<ArrayBuffer>) => void | Promise<void>,
        options?: FileReadInPiecesOptionsInterface,
    ) => Promise<FileSystemResultType>;
    /*
     * Reads the file as UTF-8 a line at a time, in order, handing each to eachLine without its line feed, or the carriage
     * return before one, and the text after the last line feed as a last line when there is any. Answers as readInPieces
     * does.
     */
    readonly readLines: (
        path: string,
        eachLine: (line: string) => void,
        options?: FileReadInPiecesOptionsInterface,
    ) => Promise<FileSystemResultType>;
    /*
     * Opens the file as a web stream of its bytes, which a fetch takes as a body: Success with the stream, or the failure
     * to open it, IsDirectory among them, as File's reads answer. The stream reads one piece each time its reader asks,
     * none ahead, and closes the file at its end, at a cancel, and at a failed read, which errors the stream with an
     * OutcomeFailureError carrying the failure. A stream never read to its end holds the file open until it is
     * cancelled. A piece size that isn't a whole number above zero is the caller's defect, so it throws a RangeError.
     */
    readonly openReadableStream: (
        path: string,
        options?: FileReadInPiecesOptionsInterface,
    ) => Promise<FileSystemResultType<{ readonly stream: ReadableStream<Uint8Array<ArrayBuffer>> }>>;
    // Opens the file to add to its end in order and cut back, emptying it first unless append.
    readonly openAppender: (
        path: string,
        options?: FileOpenOptionsInterface,
    ) => FileSystemResultType<{ readonly appender: FileAppenderInterface }>;
    /*
     * Opens the file to read ranges of it through one descriptor, as a pack read at many places needs, and to ask the
     * status of what it opened.
     */
    readonly openReaderAsynchronously: (
        path: string,
        options?: FileReaderOpenOptionsInterface,
    ) => Promise<FileSystemResultType<{ readonly reader: AsynchronousFileReaderInterface }>>;
    readonly openReader: (
        path: string,
        options?: FileReaderOpenOptionsInterface,
    ) => FileSystemResultType<{ readonly reader: FileReaderInterface }>;
}

export const FileStream: FileStreamInterface = {
    openWriter: function(path, options) {
        return currentFileSystem().stream.openWriter(path, options);
    },
    readInPieces: function(path, eachPiece, options) {
        return currentFileSystem().stream.readInPieces(path, eachPiece, options);
    },
    readLines: async function(
        path: string,
        eachLine: (line: string) => void,
        options?: FileReadInPiecesOptionsInterface,
    ): Promise<FileSystemResultType> {
        // The decoder holds a character split between two pieces until the rest of it arrives.
        const decoder = new Utf8StreamDecoder();
        let partial = '';
        const handLines = function(text: string): void {
            const lines = (partial + text).split('\n');
            partial = lines.pop() ?? '';
            for(const line of lines) {
                eachLine(line.endsWith('\r') ? line.slice(0, -1) : line);
            }
        };
        const read = await FileStream.readInPieces(
            path,
            function(bytes) {
                handLines(decoder.decode(bytes));
            },
            options,
        );
        if(read.outcome === 'Failure') {
            return read;
        }
        handLines(decoder.finish());
        if(partial !== '') {
            eachLine(partial.endsWith('\r') ? partial.slice(0, -1) : partial);
        }
        return { outcome: 'Success' };
    },
    openReadableStream: async function(
        path: string,
        options?: FileReadInPiecesOptionsInterface,
    ): Promise<FileSystemResultType<{ readonly stream: ReadableStream<Uint8Array<ArrayBuffer>> }>> {
        const pieceSizeInBytes = options?.pieceSizeInBytes ?? DefaultPieceSizeInBytes;
        if(!Number.isSafeInteger(pieceSizeInBytes) || pieceSizeInBytes < 1) {
            throw new RangeError(
                `FileStream.openReadableStream takes a piece size that is a whole number above zero, not ${String(pieceSizeInBytes)}`,
            );
        }
        // Each file system's reader holds the file open, so the stream reads through whatever that one reads through.
        const opened = await FileStream.openReaderAsynchronously(path);
        if(opened.outcome === 'Failure') {
            return opened;
        }
        // A close the system refuses is let go, as a reader's close is, since nothing was written.
        let closing: Promise<void> | undefined;
        const closeReader = function(): Promise<void> {
            closing ??= opened.reader.close().then(function(closed) {
                bestEffort(closed, 'the file was only read, so a refused close loses nothing');
            });
            return closing;
        };
        // A directory opens for reading on most systems and fails only at its first read, so it is refused here instead.
        const status = await opened.reader.status();
        if(status.outcome === 'Failure' || status.type === 'Directory') {
            await closeReader();
            return status.outcome === 'Failure' ? status : fileSystemFailureOfCode('EISDIR', 'Read', path);
        }
        let position = 0;
        const stream = new ReadableStream<Uint8Array<ArrayBuffer>>(
            {
                /*
                 * Each way the stream ends closes the file first, so a reader that hears the end, or the failure,
                 * knows the file is closed.
                 */
                pull: async function(controller) {
                    // A new array for each piece, since the reader may keep it, as a body being sent does.
                    const bytes = new Uint8Array(pieceSizeInBytes);
                    let read: FileSystemResultType<{ readonly bytesRead: number }> | undefined;
                    /*
                     * What the reader throws goes on up from pull, which errors the stream with it, so whoever reads
                     * the stream hears it. The file is closed on the way.
                     */
                    try {
                        read = await opened.reader.readInto(bytes, position);
                    }
                    finally {
                        if(read === undefined) {
                            await closeReader();
                        }
                    }
                    if(read.outcome === 'Failure') {
                        await closeReader();
                        controller.error(new OutcomeFailureError(read));
                        return;
                    }
                    if(read.bytesRead === 0) {
                        await closeReader();
                        controller.close();
                        return;
                    }
                    position += read.bytesRead;
                    controller.enqueue(read.bytesRead === pieceSizeInBytes ? bytes : bytes.subarray(0, read.bytesRead));
                },
                cancel: function() {
                    return closeReader();
                },
            },
            // Nothing is read before a reader asks, so a piece is the most the stream holds.
            { highWaterMark: 0 },
        );
        return { outcome: 'Success', stream };
    },
    openAppender: function(path, options) {
        return currentFileSystem().stream.openAppender(path, options);
    },
    openWriterAsynchronously: function(path, options) {
        return currentFileSystem().stream.openWriterAsynchronously(path, options);
    },
    openReaderAsynchronously: function(path, options) {
        return currentFileSystem().stream.openReaderAsynchronously(path, options);
    },
    openReader: function(path, options) {
        return currentFileSystem().stream.openReader(path, options);
    },
};
