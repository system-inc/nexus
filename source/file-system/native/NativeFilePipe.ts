// FilePipe's named pipes on the machine's own disk: created through the system's mkfifo, and opened without blocking.

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import { BugError, rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type {
    FileNamedPipeCreateOptionsInterface,
    FilePipeInterface,
    FilePipeReaderInterface,
    FilePipeWriteOptionsInterface,
    FilePipeWriterInterface,
} from '@nexus/source/file-system/FilePipe';
import {
    fileSystemFailure,
    fileSystemFailureOf,
    type FileSystemOperationType,
    type FileSystemResultType,
} from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import { bytesOf, DefaultPieceSizeInBytes } from '@nexus/source/file-system/PortableFileOperations';
import { closeQuietly } from '@nexus/source/file-system/native/NativeFileHandleOperations';

/*
 * Opens a named pipe without waiting, with the access flags given, and answers its descriptor, or the failure: NotFound
 * when nothing is at the path, NoReader for a write end nothing reads, NotNamedPipe when something else is there.
 */
function openNamedPipe(
    path: string,
    accessFlags: number,
    operation: FileSystemOperationType,
): FileSystemResultType<{ readonly descriptor: number }> {
    let descriptor: number;
    try {
        descriptor = NodeFileSystem.openSync(path, accessFlags | NodeFileSystem.constants.O_NONBLOCK);
    }
    catch(error) {
        rethrowIfBug(error);
        // A write end opened without waiting answers `ENXIO` while nothing holds the pipe open to read.
        return fileSystemFailure(error, operation, path, { codeMeanings: { ENXIO: 'NoReader' } });
    }
    try {
        // What was opened is asked, not the path, so a pipe swapped for a file between the two is still caught.
        if(NodeFileSystem.fstatSync(descriptor).isFIFO()) {
            return { outcome: 'Success', descriptor };
        }
    }
    catch(error) {
        rethrowIfBug(error);
        closeQuietly(descriptor);
        return fileSystemFailure(error, operation, path);
    }
    closeQuietly(descriptor);
    return fileSystemFailureOf({ failure: 'NotNamedPipe', code: undefined, operation, path });
}

// Throws for a call on a named pipe's end after its close, the caller's defect.
function refuseClosedPipe(closed: boolean, call: string, path: string): void {
    if(closed) {
        throw new BugError(`${call}: used the pipe at ${path} after it was closed`);
    }
}

export const NativeFilePipe: FilePipeInterface = {
    create: function(path: string, options?: FileNamedPipeCreateOptionsInterface): FileSystemResultType {
        // What is at the path, and above it, is asked first, so mkfifo's refusals read as a file system's would.
        try {
            if(NodeFileSystem.lstatSync(path, { throwIfNoEntry: false }) !== undefined) {
                return fileSystemFailureOf({ failure: 'AlreadyExists', code: 'EEXIST', operation: 'Create', path });
            }
            if(!NodeFileSystem.statSync(Path.directory(path || '.')).isDirectory()) {
                return fileSystemFailureOf({ failure: 'NotDirectory', code: 'ENOTDIR', operation: 'Create', path });
            }
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Create', path);
        }
        const made = NodeChildProcess.spawnSync(
            'mkfifo',
            [...(options?.permissions === undefined ? [] : ['-m', options.permissions.toString(8)]), '--', path],
            { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] },
        );
        if(made.error !== undefined) {
            rethrowIfBug(made.error);
            return fileSystemFailureOf({
                failure: 'Other',
                code: undefined,
                operation: 'Create',
                path,
                words: `failed, since mkfifo could not run (${made.error.message})`,
            });
        }
        if(made.status !== 0) {
            return fileSystemFailureOf({
                failure: 'Other',
                code: undefined,
                operation: 'Create',
                path,
                words: `failed (mkfifo: ${made.stderr.trim()})`,
            });
        }
        return { outcome: 'Success' };
    },
    openForWriting: function(
        path: string,
        options?: FilePipeWriteOptionsInterface,
    ): FileSystemResultType<{ readonly pipe: FilePipeWriterInterface }> {
        const opened = openNamedPipe(
            path,
            options?.evenWithoutReader === true ? NodeFileSystem.constants.O_RDWR : NodeFileSystem.constants.O_WRONLY,
            'Write',
        );
        if(opened.outcome === 'Failure') {
            return opened;
        }
        let closed = false;
        return {
            outcome: 'Success',
            pipe: {
                write: function(content: string | Uint8Array): FileSystemResultType<{ readonly writtenBytes: number }> {
                    refuseClosedPipe(closed, 'FilePipe.openForWriting', path);
                    try {
                        return {
                            outcome: 'Success',
                            writtenBytes: NodeFileSystem.writeSync(opened.descriptor, bytesOf(content)),
                        };
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        return fileSystemFailure(error, 'Write', path);
                    }
                },
                close: function(): void {
                    if(!closed) {
                        closed = true;
                        closeQuietly(opened.descriptor);
                    }
                },
            },
        };
    },
    openForReading: function(path: string): FileSystemResultType<{ readonly pipe: FilePipeReaderInterface }> {
        const opened = openNamedPipe(path, NodeFileSystem.constants.O_RDONLY, 'Read');
        if(opened.outcome === 'Failure') {
            return opened;
        }
        let closed = false;
        return {
            outcome: 'Success',
            pipe: {
                read: function(): FileSystemResultType<{ readonly bytes: Uint8Array<ArrayBuffer> }> {
                    refuseClosedPipe(closed, 'FilePipe.openForReading', path);
                    const pieces: Uint8Array<ArrayBuffer>[] = [];
                    try {
                        while(true) {
                            const piece = new Uint8Array(DefaultPieceSizeInBytes);
                            // Zero bytes is no writer holding the pipe, and nothing left in it.
                            const readBytes = NodeFileSystem.readSync(opened.descriptor, piece);
                            if(readBytes === 0) {
                                break;
                            }
                            pieces.push(piece.subarray(0, readBytes));
                        }
                    }
                    catch(error) {
                        rethrowIfBug(error);
                        // A pipe a writer holds with nothing in it answers `EAGAIN` rather than waiting.
                        if(!(isErrorNumberException(error) && error.code === 'EAGAIN')) {
                            return fileSystemFailure(error, 'Read', path);
                        }
                    }
                    return { outcome: 'Success', bytes: concatenateBytes(pieces) };
                },
                close: function(): void {
                    if(!closed) {
                        closed = true;
                        closeQuietly(opened.descriptor);
                    }
                },
            },
        };
    },
};
