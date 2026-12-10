// FileStream's readers, writers and appenders on the machine's own disk, each holding a descriptor until it is closed.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { BugError, rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type {
    FileByteRangeInterface,
    FileOpenOptionsInterface,
    IdentifiedFileStatusInterface,
} from '@nexus/source/file-system/File';
import type {
    FileAppenderInterface,
    FileReaderInterface,
    FileReaderOpenOptionsInterface,
    FileReadInPiecesOptionsInterface,
    FileWriterInterface,
} from '@nexus/source/file-system/FileStream';
import type { FileSystemStreamInterface } from '@nexus/source/file-system/FileSystem';
import {
    fileSystemFailure,
    type FileSystemFailureInterface,
    fileSystemFailureOf,
    type FileSystemResultType,
} from '@nexus/source/file-system/FileSystemResult';
import { bytesOf, DefaultPieceSizeInBytes, refuseBadRange } from '@nexus/source/file-system/PortableFileOperations';
import {
    closeQuietly,
    descriptorStatus,
    eventFailure,
    identifiedStatusOf,
    kindAt,
    openFlags,
    readRangeFromDescriptor,
} from '@nexus/source/file-system/native/NativeFileHandleOperations';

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

export const NativeFileStream: FileSystemStreamInterface = {
    openWriter: function(
        path: string,
        options?: FileOpenOptionsInterface,
    ): FileSystemResultType<{ readonly writer: FileWriterInterface }> {
        const operation = options?.append === true ? 'Append' : 'Write';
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
    openAppender: function(
        path: string,
        options?: FileOpenOptionsInterface,
    ): FileSystemResultType<{ readonly appender: FileAppenderInterface }> {
        const operation = options?.append === true ? 'Append' : 'Write';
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
