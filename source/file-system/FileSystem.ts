/*
 * Which file system a piece of work is in. `File`, `Directory`, `FileStream`, `FilePipe`, `FileDescriptor` and
 * `FileWatch` are what code calls: each call asks currentFileSystem() and goes to the owner of the same name there, so
 * a test can run its work against a scoped or in-memory file system, and the web against a browser one, without one
 * call site changing. Work runs against one with runWithFileSystem, which holds it through everything the work awaits;
 * outside every run the file system is the entered environment's (see environment/Environment.ts), FileSystemNativeAdapter in
 * Node's. A page's has none until it asks the browser for one and runs its work under it (FileSystemWebBrowserAdapter.ts).
 *
 * The implementations: FileSystemNativeAdapter (FileSystemNativeAdapter.ts), the machine's disk through node:fs; fileSystemMemoryAdapter
 * (FileSystemMemoryAdapter.ts), files and directories held in memory; fileSystemScopedAdapter (FileSystemScopedAdapter.ts), another file
 * system held to the directories a policy allows, the test's seal; fileSystemWebBrowserAdapter
 * (FileSystemWebBrowserAdapter.ts), a web browser's own, the site's private storage or a folder the person picks.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import type { DirectoryInterface } from '@nexus/source/file-system/Directory';
import type { FileInterface } from '@nexus/source/file-system/File';
import type { FileDescriptorInterface } from '@nexus/source/file-system/FileDescriptor';
import type { FilePipeInterface } from '@nexus/source/file-system/FilePipe';
import type { FileStreamInterface } from '@nexus/source/file-system/FileStream';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import type { FileWatchInterface } from '@nexus/source/file-system/FileWatch';

// Directory's members that only climb from a directory asking File.exists, which Directory makes the same way over any
// file system, so no file system answers them itself.
export type DirectoryClimbNameType =
    'findNearestAncestor' | 'findNearestAncestorFile' | 'findNearestAncestorFileOfAny' | 'findPreferredAncestor';

// What a file system answers for directories: Directory's operations but its climbs.
export interface FileSystemDirectoryInterface extends Omit<DirectoryInterface, DirectoryClimbNameType> {
    /*
     * Where createTemporary makes a directory for prefix: a bare name, as 'backup-', under this file system's temporary
     * directory, and a prefix with a separator as it is. The seal judges a temporary directory by the place this names.
     */
    readonly placeTemporaryPrefix: (prefix: string) => FileSystemResultType<{ readonly prefix: string }>;
}

// What a file system answers for streams: FileStream's operations but readLines and openReadableStream, which
// FileStream makes of readInPieces and openReaderAsynchronously over any file system.
export type FileSystemStreamInterface = Omit<FileStreamInterface, 'openReadableStream' | 'readLines'>;

/*
 * A file system, as its owners: each member answers the operations of the capability of the same name. One that has no
 * named pipes, descriptors or watches, as the memory file system, still has those owners, and each of their operations
 * answers a failure naming the operation it doesn't support.
 */
export interface FileSystemAdapterInterface {
    readonly file: FileInterface;
    readonly directory: FileSystemDirectoryInterface;
    readonly stream: FileSystemStreamInterface;
    readonly pipe: FilePipeInterface;
    readonly descriptor: FileDescriptorInterface;
    readonly watch: FileWatchInterface;
}

const fileSystems = defineCapability<FileSystemAdapterInterface>('FileSystem', function(environment) {
    return environment.fileSystem;
});

// The file system this work was handed, the innermost when runs are nested, or the entered environment's outside every
// run.
export function currentFileSystem(): FileSystemAdapterInterface {
    return fileSystems.currentAdapter();
}

// Runs work, and everything it awaits or schedules, against fileSystem, answering what work answers.
export function runWithFileSystem<Result>(fileSystem: FileSystemAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ fileSystem }, work);
}
