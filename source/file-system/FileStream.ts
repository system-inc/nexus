// File readers, writers and appenders that hold the opened file until close, and reads that deliver one piece at a time.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { Utf8StreamDecoder } from '@nexus/source/encoding/Utf8StreamDecoder';
import { BugError, rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type {
    FileByteRangeInterface,
    FileOpenOptionsInterface,
    IdentifiedFileStatusInterface,
} from '@nexus/source/file-system/File';
import {
    bytesOf,
    closeQuietly,
    DefaultPieceSizeInBytes,
    descriptorStatus,
    eventFailure,
    identifiedStatusOf,
    kindAt,
    openFlags,
    readRangeFromDescriptor,
    refuseBadRange,
} from '@nexus/source/file-system/FileHandleOperations';
import { fileSystemPolicyRefusal } from '@nexus/source/file-system/FileSystemPolicy';
import {
    fileSystemFailure,
    type FileSystemFailureInterface,
    fileSystemFailureOf,
    type FileSystemResultType,
} from '@nexus/source/file-system/FileSystemResult';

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

// Convert the requested protections into flags for the initial open.
function readerFlags(options?: FileReaderOpenOptionsInterface): number {
    return (
        NodeFileSystem.constants.O_RDONLY |
        (options?.followSymbolicLinks === false ? NodeFileSystem.constants.O_NOFOLLOW : 0) |
        (options?.withoutBlocking === true ? NodeFileSystem.constants.O_NONBLOCK : 0)
    );
}

// Closes a file a read in pieces opened, letting go of a close the system refuses, since what was read is read.
async function closeHandleQuietly(handle: NodeFileSystem.promises.FileHandle): Promise<void> {
    try {
        await handle.close();
    }
    catch(error) {
        if(isErrorNumberException(error) && typeof error.code === 'string') {
            return;
        }
        throw error;
    }
}

export const FileStream: FileStreamInterface = {
    openWriter: function(
        path: string,
        options?: FileOpenOptionsInterface,
    ): FileSystemResultType<{ readonly writer: FileWriterInterface }> {
        const operation = options?.append === true ? 'Append' : 'Write';
        const refusal = fileSystemPolicyRefusal('Write', 'FileStream.openWriter', operation, path);
        if(refusal !== undefined) {
            return refusal;
        }
        let descriptor: number;
        try {
            descriptor = NodeFileSystem.openSync(path, openFlags(options), options?.permissions);
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, operation, path);
        }
        // The stream owns the descriptor from here, and closes it when it ends or fails.
        const stream = NodeFileSystem.createWriteStream(path, { fd: descriptor });
        let failure: FileSystemFailureInterface | undefined;
        let closing = false;
        // A stream's error comes as an event, which with no listener would end this process.
        stream.on('error', function(error) {
            failure ??= eventFailure(error, operation, path);
        });
        const closed = new Promise<FileSystemResultType>(function(resolve) {
            stream.once('close', function() {
                resolve(failure ?? { outcome: 'Success' });
            });
        });
        return {
            outcome: 'Success',
            writer: {
                write: function(content: string | Uint8Array): void {
                    if(closing) {
                        throw new BugError(`FileStream.openWriter: wrote to ${path} after its writer was closed`);
                    }
                    if(failure === undefined) {
                        stream.write(content);
                    }
                },
                close: function(): Promise<FileSystemResultType> {
                    if(!closing) {
                        closing = true;
                        stream.end();
                    }
                    return closed;
                },
            },
        };
    },
    readInPieces: async function(
        path: string,
        eachPiece: (bytes: Uint8Array<ArrayBuffer>) => void | Promise<void>,
        options?: FileReadInPiecesOptionsInterface,
    ): Promise<FileSystemResultType> {
        const pieceSizeInBytes = options?.pieceSizeInBytes ?? DefaultPieceSizeInBytes;
        if(!Number.isSafeInteger(pieceSizeInBytes) || pieceSizeInBytes < 1) {
            throw new RangeError(
                `FileStream.readInPieces takes a piece size that is a whole number above zero, not ${String(pieceSizeInBytes)}`,
            );
        }
        const refusal = fileSystemPolicyRefusal('Read', 'FileStream.readInPieces', 'Read', path);
        if(refusal !== undefined) {
            return refusal;
        }
        let handle: NodeFileSystem.promises.FileHandle;
        try {
            handle = await NodeFileSystem.promises.open(path, 'r');
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Read', path);
        }
        try {
            while(true) {
                // A new array for each piece, since eachPiece may keep it, as a writer it hands it to does.
                const bytes = new Uint8Array(pieceSizeInBytes);
                let readBytes: number;
                try {
                    readBytes = (await handle.read(bytes, 0, pieceSizeInBytes, null)).bytesRead;
                }
                catch(error) {
                    rethrowIfBug(error);
                    return fileSystemFailure(error, 'Read', path);
                }
                if(readBytes === 0) {
                    return { outcome: 'Success' };
                }
                await eachPiece(readBytes === pieceSizeInBytes ? bytes : bytes.subarray(0, readBytes));
            }
        }
        finally {
            await closeHandleQuietly(handle);
        }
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
    openAppender: function(
        path: string,
        options?: FileOpenOptionsInterface,
    ): FileSystemResultType<{ readonly appender: FileAppenderInterface }> {
        const operation = options?.append === true ? 'Append' : 'Write';
        const refusal = fileSystemPolicyRefusal('Write', 'FileStream.openAppender', operation, path);
        if(refusal !== undefined) {
            return refusal;
        }
        // Never opened to append, whose writes go to the end wherever they ask to, so a cut back is written over.
        const flags =
            NodeFileSystem.constants.O_WRONLY |
            NodeFileSystem.constants.O_CREAT |
            (options?.append === true ? 0 : NodeFileSystem.constants.O_TRUNC) |
            (options?.onlyIfMissing === true ? NodeFileSystem.constants.O_EXCL : 0);
        let descriptor: number;
        let length: number;
        try {
            descriptor = NodeFileSystem.openSync(path, flags, options?.permissions);
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, operation, path);
        }
        try {
            length = NodeFileSystem.fstatSync(descriptor).size;
        }
        catch(error) {
            rethrowIfBug(error);
            closeQuietly(descriptor);
            return fileSystemFailure(error, operation, path);
        }
        let closed = false;
        const refuseClosed = function(call: string): void {
            if(closed) {
                throw new BugError(`FileStream.openAppender: ${call} ${path} after its appender was closed`);
            }
        };
        return {
            outcome: 'Success',
            appender: {
                append: function(content: string | Uint8Array): FileSystemResultType {
                    refuseClosed('appended to');
                    const bytes = bytesOf(content);
                    let written = 0;
                    try {
                        while(written < bytes.length) {
                            const count = NodeFileSystem.writeSync(
                                descriptor,
                                bytes,
                                written,
                                bytes.length - written,
                                length + written,
                            );
                            if(count === 0) {
                                length += written;
                                return fileSystemFailureOf({
                                    failure: 'Other',
                                    code: undefined,
                                    operation: 'Append',
                                    path,
                                    words: `the file took none of the remaining ${bytes.length - written} bytes`,
                                });
                            }
                            written += count;
                        }
                        length += written;
                        return { outcome: 'Success' };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        length += written;
                        return fileSystemFailure(error, 'Append', path);
                    }
                },
                cutBackTo: function(lengthInBytes: number): FileSystemResultType {
                    refuseClosed('cut back');
                    if(!Number.isSafeInteger(lengthInBytes) || lengthInBytes < 0 || lengthInBytes > length) {
                        throw new RangeError(
                            `FileStream.openAppender cuts ${path} back to a whole number from 0 to ${String(length)}, not ${String(lengthInBytes)}`,
                        );
                    }
                    try {
                        NodeFileSystem.ftruncateSync(descriptor, lengthInBytes);
                        length = lengthInBytes;
                        return { outcome: 'Success' };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'Write', path);
                    }
                },
                lengthInBytes: function(): number {
                    return length;
                },
                close: function(): FileSystemResultType {
                    if(closed) {
                        return { outcome: 'Success' };
                    }
                    closed = true;
                    try {
                        NodeFileSystem.closeSync(descriptor);
                        return { outcome: 'Success' };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, operation, path);
                    }
                },
            },
        };
    },
    openWriterAsynchronously: async function(path, options) {
        const operation = options?.append ? 'Append' : 'Write';
        const refusal = fileSystemPolicyRefusal('Write', 'FileStream.openWriterAsynchronously', operation, path);
        if(refusal !== undefined) return refusal;
        let handle: NodeFileSystem.promises.FileHandle;
        try {
            handle = await NodeFileSystem.promises.open(path, openFlags(options), options?.permissions);
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, operation, path);
        }
        let closing: Promise<FileSystemResultType> | undefined;
        function requireOpen(): void {
            if(closing !== undefined)
                throw new BugError(`FileStream.openWriterAsynchronously: used after closing ${path}`);
        }
        async function close(): Promise<FileSystemResultType> {
            try {
                await handle.close();
                return { outcome: 'Success' };
            }
            catch(error) {
                rethrowIfBug(error);
                return fileSystemFailure(error, operation, path);
            }
        }
        return {
            outcome: 'Success',
            writer: {
                write: async function(bytes) {
                    requireOpen();
                    try {
                        const { bytesWritten } = await handle.write(bytes);
                        return { outcome: 'Success', bytesWritten };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, operation, path);
                    }
                },
                sizeInBytes: async function() {
                    requireOpen();
                    try {
                        return { outcome: 'Success', sizeInBytes: (await handle.stat()).size };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'ReadStatus', path);
                    }
                },
                flushToDisk: async function() {
                    requireOpen();
                    try {
                        await handle.sync();
                        return { outcome: 'Success' };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'Flush', path);
                    }
                },
                close: function() {
                    closing ??= close();
                    return closing;
                },
            },
        };
    },
    openReaderAsynchronously: async function(path, options) {
        const refusal = fileSystemPolicyRefusal('Read', 'FileStream.openReaderAsynchronously', 'Read', path);
        if(refusal !== undefined) return refusal;
        let handle: NodeFileSystem.promises.FileHandle;
        try {
            handle = await NodeFileSystem.promises.open(path, readerFlags(options));
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(
                error,
                'Read',
                path,
                options?.followSymbolicLinks === false
                    ? { codeMeanings: { ELOOP: 'IsSymbolicLink', EMLINK: 'IsSymbolicLink' } }
                    : {},
            );
        }
        let closing: Promise<FileSystemResultType> | undefined;
        function requireOpen(): void {
            if(closing !== undefined)
                throw new BugError(`FileStream.openReaderAsynchronously: read after closing ${path}`);
        }
        async function close(): Promise<FileSystemResultType> {
            try {
                await handle.close();
                return { outcome: 'Success' };
            }
            catch(error) {
                rethrowIfBug(error);
                return fileSystemFailure(error, 'Read', path);
            }
        }
        return {
            outcome: 'Success',
            reader: {
                status: async function() {
                    requireOpen();
                    try {
                        return identifiedStatusOf(await handle.stat({ bigint: true }));
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'ReadStatus', path);
                    }
                },
                readText: async function() {
                    requireOpen();
                    try {
                        return { outcome: 'Success', text: await handle.readFile('utf8') };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'Read', path);
                    }
                },
                readInto: async function(bytes, fromByte) {
                    requireOpen();
                    refuseBadRange('FileStream.openReaderAsynchronously', { fromByte, length: bytes.length });
                    let filled = 0;
                    try {
                        while(filled < bytes.length) {
                            // Each short read decides the next position and remaining length.
                            const read = await handle.read(bytes, filled, bytes.length - filled, fromByte + filled);
                            if(read.bytesRead === 0) break;
                            filled += read.bytesRead;
                        }
                        return { outcome: 'Success', bytesRead: filled };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'Read', path);
                    }
                },
                close: function() {
                    closing ??= close();
                    return closing;
                },
            },
        };
    },
    openReader: function(
        path: string,
        options?: FileReaderOpenOptionsInterface,
    ): FileSystemResultType<{ readonly reader: FileReaderInterface }> {
        const refusal = fileSystemPolicyRefusal('Read', 'FileStream.openReader', 'Read', path);
        if(refusal !== undefined) {
            return refusal;
        }
        const followsSymbolicLinks = options?.followSymbolicLinks !== false;
        const flags = readerFlags(options);
        let descriptor: number;
        try {
            descriptor = NodeFileSystem.openSync(path, flags);
        }
        catch(error) {
            rethrowIfBug(error);
            /*
             * `O_NOFOLLOW` meeting a link answers `ELOOP` on macOS and Linux and `EMLINK` on FreeBSD, codes a loop of
             * links above the path answers too, so what is at the path decides the kind.
             */
            if(
                !followsSymbolicLinks &&
                isErrorNumberException(error) &&
                (error.code === 'ELOOP' || error.code === 'EMLINK') &&
                kindAt(path) === 'SymbolicLink'
            ) {
                return fileSystemFailure(error, 'Read', path, { codeMeanings: { [error.code]: 'IsSymbolicLink' } });
            }
            return fileSystemFailure(error, 'Read', path);
        }
        let closed = false;
        const refuseClosed = function(call: string): void {
            if(closed) {
                throw new BugError(`FileStream.openReader: ${call} ${path} after its reader was closed`);
            }
        };
        return {
            outcome: 'Success',
            reader: {
                readRange: function(
                    range: FileByteRangeInterface,
                ): FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }> {
                    refuseBadRange('FileStream.openReader', range);
                    refuseClosed('read');
                    try {
                        return { outcome: 'Success', bytes: readRangeFromDescriptor(descriptor, range) };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'Read', path);
                    }
                },
                sizeInBytes: function(): FileSystemResultType<{ readonly sizeInBytes: number }> {
                    refuseClosed('asked the size of');
                    try {
                        return { outcome: 'Success', sizeInBytes: NodeFileSystem.fstatSync(descriptor).size };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'ReadStatus', path);
                    }
                },
                status: function(): FileSystemResultType<IdentifiedFileStatusInterface> {
                    refuseClosed('asked the status of');
                    try {
                        return descriptorStatus(descriptor);
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'ReadStatus', path);
                    }
                },
                close: function(): void {
                    if(!closed) {
                        closed = true;
                        closeQuietly(descriptor);
                    }
                },
            },
        };
    },
};
