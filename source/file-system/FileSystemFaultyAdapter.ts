/*
 * A file system that goes wrong on the seed's say: fileSystemFaultyAdapter(inner, faults, { rates }) wraps a memory
 * file system (FileSystemMemoryAdapter.ts) so a write fails, a write gets only part of the way, the disk fills, a flush
 * fails, and the machine crashes, each as often as its rate in rates and decided by faults (testing/SimulationFaults.ts).
 * Every failure is answered as the machine's own disk answers it, a FileSystemResultType: a failed or partial write and
 * a failed flush are DeviceFailed with `EIO`, a full disk DiskFull with `ENOSPC`.
 *
 * What a crash loses follows one model of a disk, which says what survives:
 * - A file's bytes reach the disk only when flushed: File.flushToDisk, a write with durable, or an asynchronous
 *   writer's flushToDisk. A file written since its last flush, or never flushed since it was made, is unflushed.
 * - Names reach the disk as each operation answers: a file made, moved or removed stays so after a crash. A disk that
 *   journals its names behaves close to this; one that loses a rename until its directory is flushed is harsher, and
 *   not modelled yet.
 * - At a crash, each unflushed file comes back as the seed picks: as last flushed (nothing written since reached the
 *   disk, and a file never flushed comes back empty), as written (all of it did), or torn, the first part of what was
 *   written and none of the rest. So a write in place answers success and still loses the file to a crash before its
 *   flush, while a file written and flushed under another name, then moved over the old, is the old or the new.
 * - A write with durable flushes as it ends, and the machine may crash between the write and the flush, as it may
 *   between writing a file in place and flushing it. An atomic write with durable is written whole and flushed under
 *   another name before it takes the path, so a crash leaves the old file or the new.
 *
 * A crash ends the life the adapter belongs to: every call into it after, and into a writer or reader it opened,
 * throws, since a process that crashed makes no more calls, and the work still running from before can't touch what
 * the disk recovered. restart() answers the file system as the machine finds it starting again.
 *
 * Space is counted from the moment the disk fills: until then it has room for everything; after, a write takes only
 * the space a write in place, a removal or a move over another file freed, and one that doesn't fit writes what does
 * and fails DiskFull. Only File's writes, appends, removes and moves count space and take write faults; a copy, a
 * stream's writes and a directory's removal pass through as the memory file system answers them. Its paths are the
 * memory file system's, absolute from its root.
 */

// Dependencies - Nexus
import { BugError } from '@nexus/source/errors/Bug';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import type { FileWriteOptionsInterface } from '@nexus/source/file-system/File';
import type {
    FileSystemAdapterInterface,
    FileSystemDirectoryInterface,
    FileSystemStreamInterface,
} from '@nexus/source/file-system/FileSystem';
import type { FileSystemOperationType, FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailureOfCode } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import { bytesOf } from '@nexus/source/file-system/PortableFileOperations';
import type {
    SimulationFaultNameType,
    SimulationFaultRatesType,
    SimulationFaults,
} from '@nexus/source/testing/SimulationFaults';

// A faulty file system as callers reach it, with the machine's crash and its start again.
export interface FileSystemFaultyAdapterInterface extends FileSystemAdapterInterface {
    // Whether this life of the file system has ended in a crash.
    readonly crashed: () => boolean;
    // Crashes the machine now: every unflushed file comes back as the seed picks, and every call into this life throws.
    readonly crash: () => void;
    // The file system as the machine finds it starting again after a crash, a new life over the recovered files.
    readonly restart: () => FileSystemFaultyAdapterInterface;
}

export interface FileSystemFaultyOptionsInterface {
    // How often each fault happens where it can; a fault not named never does.
    readonly rates?: SimulationFaultRatesType;
}

// The memory file system's root, which every path is taken from and a crash walks to find the unflushed files.
const faultyRoot = '/';

// What an unflushed file comes back as after a crash, as the model above says.
const crashRecoveries = ['AsFlushed', 'AsWritten', 'Torn'] as const;

// When in an operation the machine may crash: as it starts, between its write and its flush, or as it ends.
type FaultyCrashMomentType = 'Starts' | 'Flushes' | 'Ends';

// A life of the file system, which a crash ends.
interface FaultyLifeInterface {
    ended: boolean;
}

// The disk under every life of one faulty file system: its files, what goes wrong, and what a crash would lose.
class FaultyDisk {
    readonly inner: FileSystemAdapterInterface;
    readonly faults: SimulationFaults;
    private readonly rates: SimulationFaultRatesType;
    // Each unflushed file, by its identity, with the bytes its last flush left on the disk, empty for one never flushed.
    private readonly unflushed = new Map<string, Uint8Array>();
    // The bytes the disk has room for, or undefined until it fills, when it has room for everything.
    private freeBytes: number | undefined;

    constructor(inner: FileSystemAdapterInterface, faults: SimulationFaults, rates: SimulationFaultRatesType) {
        this.inner = inner;
        this.faults = faults;
        this.rates = rates;
    }

    // Whether the fault happens here, at the rate this disk was given for it, said in the trace with subject.
    happens(name: SimulationFaultNameType, subject: string): boolean {
        return this.faults.happens(name, this.rates[name] ?? 0, subject);
    }

    // The identity of the file at path, its device and inode, or undefined when no file is there.
    identityKey(path: string): string | undefined {
        const found = this.inner.file.identity(path);
        return found.outcome === 'Success'
            ? `${String(found.identity.device)}:${String(found.identity.inode)}`
            : undefined;
    }

    // The size of the file at path, or 0 when nothing is there.
    sizeOf(path: string): number {
        const status = this.inner.file.status(path);
        return status.outcome === 'Success' && status.type === 'File' ? status.sizeInBytes : 0;
    }

    // The bytes removing path frees: its size when it is the file's last name, else none, since another name holds them.
    bytesFreedByRemoving(path: string): number {
        const status = this.inner.file.status(path);
        return status.outcome === 'Success' && status.type === 'File' && status.hardLinkCount === 1
            ? status.sizeInBytes
            : 0;
    }

    // Fills the disk now, when the seed says it fills as a write to path begins and it hasn't filled already.
    mayFill(path: string): void {
        if(this.freeBytes === undefined && this.happens('FileSystemDiskFills', path)) {
            this.freeBytes = 0;
        }
    }

    // How many bytes a write has room for once it has freed freedBytes: all it asks until the disk fills.
    roomFor(wantedBytes: number, freedBytes: number): number {
        return this.freeBytes === undefined ? wantedBytes : Math.min(wantedBytes, this.freeBytes + freedBytes);
    }

    // Counts a change in what the disk holds, freedBytes given back and takenBytes used, once it has filled.
    count(freedBytes: number, takenBytes: number): void {
        if(this.freeBytes !== undefined) {
            this.freeBytes += freedBytes - takenBytes;
        }
    }

    // Marks the file at path unflushed before its bytes change, keeping what is on the disk for it: a file not already
    // unflushed holds what its last flush left there.
    beforeBytesChange(path: string): void {
        const key = this.identityKey(path);
        if(key === undefined || this.unflushed.has(key)) {
            return;
        }
        const read = this.inner.file.readBytes(path);
        if(read.outcome === 'Success') {
            this.unflushed.set(key, read.bytes);
        }
    }

    // Marks a file the change just made at path unflushed, with nothing of it on the disk yet.
    afterBytesChange(path: string): void {
        const key = this.identityKey(path);
        if(key !== undefined && !this.unflushed.has(key)) {
            this.unflushed.set(key, new Uint8Array(0));
        }
    }

    // Marks the file at path flushed: what it holds now is what the disk holds.
    madeDurable(path: string): void {
        const key = this.identityKey(path);
        if(key !== undefined) {
            this.unflushed.delete(key);
        }
    }

    // Puts back on the disk what a crash leaves of each unflushed file, as the seed picks, and forgets the rest.
    recoverFromCrash(): void {
        const listed = requireSuccessOutcome(this.inner.directory.list(faultyRoot, { recursive: true }));
        const recovered = new Set<string>();
        for(const entry of listed.entries) {
            if(entry.type !== 'File') {
                continue;
            }
            const path = Path.join(faultyRoot, entry.name);
            const key = this.identityKey(path);
            const flushed = key === undefined ? undefined : this.unflushed.get(key);
            if(key === undefined || flushed === undefined || recovered.has(key)) {
                continue;
            }
            recovered.add(key);
            const written = requireSuccessOutcome(this.inner.file.readBytes(path)).bytes;
            const recovery = this.faults.pick('FileSystemCrashRecovery', crashRecoveries, path);
            const kept =
                recovery === 'AsFlushed'
                    ? flushed
                    : recovery === 'AsWritten'
                      ? written
                      : written.slice(
                            0,
                            this.faults.integerBelow('FileSystemTornLength', Math.max(1, written.length), path),
                        );
            const permissions = requireSuccessOutcome(this.inner.file.status(path)).permissions;
            // A new file in the old one's place, so a writer or reader still holding the old one reaches nothing on disk.
            requireSuccessOutcome(
                this.inner.file.write(path, kept, { atomic: true, permissions, exactPermissions: true }),
            );
        }
        this.unflushed.clear();
    }
}

/*
 * owner, with every function it holds first asking guard, which throws once the life it belongs to has ended. The
 * proxy reaches each member as owner holds it, so a member added to an owner is guarded without a change here.
 */
function guarded<Owner extends object>(owner: Owner, guard: () => void): Owner {
    return new Proxy(owner, {
        get: function(target, key) {
            const value: unknown = Reflect.get(target, key);
            if(typeof value !== 'function') {
                return value;
            }
            return function(...values: unknown[]): unknown {
                guard();
                return Reflect.apply(value, target, values);
            };
        },
    });
}

// One life of the file system over disk, which a crash ends.
function mount(disk: FaultyDisk): FileSystemFaultyAdapterInterface {
    const life: FaultyLifeInterface = { ended: false };

    const guard = function(): void {
        if(life.ended) {
            throw new Error(
                'the simulated machine crashed, and a process that crashed makes no more calls; ' +
                    'read what survived through the file system restart() answers',
            );
        }
    };

    const crash = function(): void {
        if(life.ended) {
            return;
        }
        life.ended = true;
        disk.recoverFromCrash();
    };

    // Where the machine may crash in an operation on path, at moment; a crash ends the life, and the call throws.
    const crashPoint = function(moment: FaultyCrashMomentType, operation: FileSystemOperationType, path: string): void {
        if(disk.happens('FileSystemCrash', `${operation} ${moment} ${path}`)) {
            crash();
        }
        guard();
    };

    // Runs perform, an operation on path that changes the disk, with a crash possible as it starts and as it ends.
    const withCrashPoints = function<Result>(
        operation: FileSystemOperationType,
        path: string,
        perform: () => Result,
    ): Result {
        crashPoint('Starts', operation, path);
        const result = perform();
        crashPoint('Ends', operation, path);
        return result;
    };

    // Whether the write fails before changing anything, after the disk may have filled as it began.
    const writeFailsAtOnce = function(path: string): boolean {
        disk.mayFill(path);
        return disk.happens('FileSystemWriteFails', path);
    };

    /*
     * Writes content to path in place, emptying the file first or adding to its end, through perform, which writes the
     * bytes it is given to the inner file system. It writes as much as the disk has room for, or as far as a partial
     * write gets, and fails after writing that much. When durable, the file is flushed as the write ends.
     */
    const writeInPlace = function(
        path: string,
        content: string | Uint8Array,
        operation: 'Write' | 'Append',
        durable: boolean,
        perform: (bytes: Uint8Array) => FileSystemResultType,
    ): FileSystemResultType {
        crashPoint('Starts', operation, path);
        if(writeFailsAtOnce(path)) {
            return fileSystemFailureOfCode('EIO', operation, path);
        }
        const bytes = bytesOf(content);
        // A write in place empties the file before it writes, which frees what it held.
        const replacedBytes = operation === 'Write' ? disk.sizeOf(path) : 0;
        const partial = bytes.length > 0 && disk.happens('FileSystemWritePartial', path);
        const writtenLength = disk.roomFor(
            partial ? disk.faults.integerBelow('FileSystemPartialLength', bytes.length, path) : bytes.length,
            replacedBytes,
        );
        disk.beforeBytesChange(path);
        const performed = perform(bytes.subarray(0, writtenLength));
        if(performed.outcome === 'Failure') {
            return performed;
        }
        disk.afterBytesChange(path);
        disk.count(replacedBytes, writtenLength);
        if(writtenLength < bytes.length) {
            crashPoint('Ends', operation, path);
            return fileSystemFailureOfCode(partial ? 'EIO' : 'ENOSPC', operation, path);
        }
        if(durable) {
            crashPoint('Flushes', operation, path);
            disk.madeDurable(path);
        }
        crashPoint('Ends', operation, path);
        return performed;
    };

    // Writes content into a new file and moves it over path, as an atomic write does: whole, or not at all.
    const writeAtomically = function(
        path: string,
        content: string | Uint8Array,
        options: FileWriteOptionsInterface,
    ): FileSystemResultType {
        crashPoint('Starts', 'Write', path);
        if(writeFailsAtOnce(path)) {
            return fileSystemFailureOfCode('EIO', 'Write', path);
        }
        const bytes = bytesOf(content);
        // The new file is written whole beside the old before the old is freed, so it needs room for all of itself.
        if(disk.roomFor(bytes.length, 0) < bytes.length) {
            return fileSystemFailureOfCode('ENOSPC', 'Write', path);
        }
        // A write that fails partway removes the file it was writing, so the path is left as it was.
        if(disk.happens('FileSystemWritePartial', path)) {
            return fileSystemFailureOfCode('EIO', 'Write', path);
        }
        const replacedBytes = disk.bytesFreedByRemoving(path);
        const performed = disk.inner.file.write(path, content, options);
        if(performed.outcome === 'Failure') {
            return performed;
        }
        disk.afterBytesChange(path);
        disk.count(replacedBytes, bytes.length);
        if(options.durable === true) {
            disk.madeDurable(path);
        }
        crashPoint('Ends', 'Write', path);
        return performed;
    };

    const flushFails = function(path: string): boolean {
        return disk.happens('FileSystemFlushFails', path);
    };

    const flushToDisk = function(path: string): FileSystemResultType {
        return withCrashPoints('Flush', path, function() {
            if(flushFails(path)) {
                return fileSystemFailureOfCode('EIO', 'Flush', path);
            }
            const flushed = disk.inner.file.flushToDisk(path);
            if(flushed.outcome === 'Success') {
                disk.madeDurable(path);
            }
            return flushed;
        });
    };

    const moveEntry = function(from: string, to: string): FileSystemResultType {
        return withCrashPoints('Move', from, function() {
            const sameFile = disk.identityKey(from) === disk.identityKey(to);
            const replacedBytes = sameFile ? 0 : disk.bytesFreedByRemoving(to);
            const moved = disk.inner.file.move(from, to);
            if(moved.outcome === 'Success') {
                disk.count(replacedBytes, 0);
            }
            return moved;
        });
    };

    const removeFile = function(path: string): FileSystemResultType<{ readonly removed: boolean }> {
        return withCrashPoints('Remove', path, function() {
            const freedBytes = disk.bytesFreedByRemoving(path);
            const removed = disk.inner.file.remove(path);
            if(removed.outcome === 'Success' && removed.removed) {
                disk.count(freedBytes, 0);
            }
            return removed;
        });
    };

    const copyFile = function(from: string, to: string, onlyIfMissing: boolean): FileSystemResultType {
        return withCrashPoints('Copy', to, function() {
            disk.beforeBytesChange(to);
            const copied = disk.inner.file.copy(from, to, { onlyIfMissing });
            disk.afterBytesChange(to);
            return copied;
        });
    };

    const linkFile = function(existing: string, path: string): FileSystemResultType {
        return withCrashPoints('Link', path, function() {
            return disk.inner.file.createHardLink(existing, path);
        });
    };

    const setPermissions = function(path: string, permissions: number): FileSystemResultType {
        return withCrashPoints('SetPermissions', path, function() {
            return disk.inner.file.setPermissions(path, permissions);
        });
    };

    // Marks the file a stream opened at path written, while path still names it, as key says it was when opened.
    const writtenThrough = function(path: string, key: string | undefined): void {
        if(key !== undefined && disk.identityKey(path) === key) {
            disk.beforeBytesChange(path);
        }
    };

    // Opens path for writing through open, with a crash possible on either side, and the file marked unflushed.
    const openForWriting = function<Opened extends FileSystemResultType>(
        path: string,
        operation: 'Write' | 'Append',
        open: () => Opened,
    ): Opened {
        return withCrashPoints(operation, path, function() {
            disk.beforeBytesChange(path);
            const opened = open();
            if(opened.outcome === 'Success') {
                disk.afterBytesChange(path);
            }
            return opened;
        });
    };

    const stream: FileSystemStreamInterface = {
        ...disk.inner.stream,
        openWriter: function(path, openOptions) {
            const opened = openForWriting(path, openOptions?.append === true ? 'Append' : 'Write', function() {
                return disk.inner.stream.openWriter(path, openOptions);
            });
            if(opened.outcome === 'Failure') {
                return opened;
            }
            const key = disk.identityKey(path);
            return {
                outcome: 'Success',
                writer: guarded(
                    {
                        write: function(content: string | Uint8Array) {
                            writtenThrough(path, key);
                            opened.writer.write(content);
                        },
                        close: opened.writer.close,
                    },
                    guard,
                ),
            };
        },
        openAppender: function(path, openOptions) {
            const opened = openForWriting(path, openOptions?.append === true ? 'Append' : 'Write', function() {
                return disk.inner.stream.openAppender(path, openOptions);
            });
            if(opened.outcome === 'Failure') {
                return opened;
            }
            const key = disk.identityKey(path);
            return {
                outcome: 'Success',
                appender: guarded(
                    {
                        append: function(content: string | Uint8Array) {
                            writtenThrough(path, key);
                            return opened.appender.append(content);
                        },
                        cutBackTo: function(lengthInBytes: number) {
                            writtenThrough(path, key);
                            return opened.appender.cutBackTo(lengthInBytes);
                        },
                        lengthInBytes: opened.appender.lengthInBytes,
                        close: opened.appender.close,
                    },
                    guard,
                ),
            };
        },
        openWriterAsynchronously: async function(path, openOptions) {
            const operation = openOptions?.append === true ? 'Append' : 'Write';
            crashPoint('Starts', operation, path);
            disk.beforeBytesChange(path);
            const opened = await disk.inner.stream.openWriterAsynchronously(path, openOptions);
            if(opened.outcome === 'Success') {
                disk.afterBytesChange(path);
            }
            crashPoint('Ends', operation, path);
            if(opened.outcome === 'Failure') {
                return opened;
            }
            const key = disk.identityKey(path);
            return {
                outcome: 'Success',
                writer: guarded(
                    {
                        write: async function(bytes: Uint8Array) {
                            writtenThrough(path, key);
                            return opened.writer.write(bytes);
                        },
                        sizeInBytes: opened.writer.sizeInBytes,
                        flushToDisk: async function(): Promise<FileSystemResultType> {
                            if(flushFails(path)) {
                                return fileSystemFailureOfCode('EIO', 'Flush', path);
                            }
                            const flushed = await opened.writer.flushToDisk();
                            if(flushed.outcome === 'Success' && disk.identityKey(path) === key) {
                                disk.madeDurable(path);
                            }
                            return flushed;
                        },
                        close: opened.writer.close,
                    },
                    guard,
                ),
            };
        },
        openReader: function(path, openOptions) {
            const opened = disk.inner.stream.openReader(path, openOptions);
            return opened.outcome === 'Failure'
                ? opened
                : { outcome: 'Success', reader: guarded(opened.reader, guard) };
        },
        openReaderAsynchronously: async function(path, openOptions) {
            const opened = await disk.inner.stream.openReaderAsynchronously(path, openOptions);
            return opened.outcome === 'Failure'
                ? opened
                : { outcome: 'Success', reader: guarded(opened.reader, guard) };
        },
    };

    const directory: FileSystemDirectoryInterface = {
        ...disk.inner.directory,
        create: function(path, createOptions) {
            return withCrashPoints('Create', path, function() {
                return disk.inner.directory.create(path, createOptions);
            });
        },
        createAsynchronously: async function(path, createOptions) {
            return withCrashPoints('Create', path, function() {
                return disk.inner.directory.createAsynchronously(path, createOptions);
            });
        },
        copy: function(from, to) {
            return withCrashPoints('Copy', to, function() {
                return disk.inner.directory.copy(from, to);
            });
        },
        remove: function(path, removeOptions) {
            return withCrashPoints('Remove', path, function() {
                return disk.inner.directory.remove(path, removeOptions);
            });
        },
        removeAsynchronously: async function(path, removeOptions) {
            return withCrashPoints('Remove', path, function() {
                return disk.inner.directory.removeAsynchronously(path, removeOptions);
            });
        },
    };

    return {
        file: guarded(
            {
                ...disk.inner.file,
                write: function(path, content, writeOptions = {}) {
                    if(writeOptions.atomic === true) {
                        return writeAtomically(path, content, writeOptions);
                    }
                    return writeInPlace(path, content, 'Write', writeOptions.durable === true, function(bytes) {
                        return disk.inner.file.write(path, bytes, writeOptions);
                    });
                },
                append: function(path, content) {
                    return writeInPlace(path, content, 'Append', false, function(bytes) {
                        return disk.inner.file.append(path, bytes);
                    });
                },
                writeAsynchronously: async function(path, content, writeOptions = {}) {
                    if(writeOptions.exactPermissions === true && writeOptions.permissions === undefined) {
                        throw new BugError('File.writeAsynchronously: exact permissions need a mode');
                    }
                    const operation = writeOptions.append === true ? 'Append' : 'Write';
                    return writeInPlace(path, content, operation, writeOptions.durable === true, function(bytes) {
                        return operation === 'Append'
                            ? disk.inner.file.append(path, bytes)
                            : disk.inner.file.write(path, bytes, writeOptions);
                    });
                },
                flushToDisk,
                flushToDiskAsynchronously: async function(path) {
                    return flushToDisk(path);
                },
                move: moveEntry,
                moveAsynchronously: async function(from, to) {
                    return moveEntry(from, to);
                },
                remove: removeFile,
                removeAsynchronously: async function(path) {
                    return removeFile(path);
                },
                copy: function(from, to, copyOptions) {
                    return copyFile(from, to, copyOptions?.onlyIfMissing === true);
                },
                copyAsynchronously: async function(from, to, copyOptions) {
                    return copyFile(from, to, copyOptions?.onlyIfMissing === true);
                },
                createHardLink: linkFile,
                createHardLinkAsynchronously: async function(existing, path) {
                    return linkFile(existing, path);
                },
                setPermissions,
                setPermissionsAsynchronously: async function(path, permissions) {
                    return setPermissions(path, permissions);
                },
                setTimes: function(path, times) {
                    return withCrashPoints('SetTimes', path, function() {
                        return disk.inner.file.setTimes(path, times);
                    });
                },
                setSize: function(path, lengthInBytes) {
                    return withCrashPoints('Write', path, function() {
                        disk.beforeBytesChange(path);
                        return disk.inner.file.setSize(path, lengthInBytes);
                    });
                },
            },
            guard,
        ),
        directory: guarded(directory, guard),
        stream: guarded(stream, guard),
        pipe: guarded(disk.inner.pipe, guard),
        descriptor: guarded(disk.inner.descriptor, guard),
        watch: guarded(disk.inner.watch, guard),
        crashed: function() {
            return life.ended;
        },
        crash,
        restart: function() {
            if(!life.ended) {
                throw new BugError('a faulty file system starts again only after it crashed; this one is running');
            }
            return mount(disk);
        },
    };
}

/**
 * A file system over inner, a memory one, that goes wrong as faults decides at the rates given. What inner holds as it
 * is wrapped counts as flushed, the disk the machine started with.
 *
 * @example
 * const fileSystem = fileSystemFaultyAdapter(fileSystemMemoryAdapter(), faults, { rates: { FileSystemCrash: 0.05 } });
 */
export function fileSystemFaultyAdapter(
    inner: FileSystemAdapterInterface,
    faults: SimulationFaults,
    options: FileSystemFaultyOptionsInterface = {},
): FileSystemFaultyAdapterInterface {
    return mount(new FaultyDisk(inner, faults, options.rates ?? {}));
}
