/*
 * What only directories do, through the house's file system: `Directory`, to list, create, copy and remove with contents,
 * and make a temporary one, each call answering a result in Adamic's host shape (see FileSystemResult.ts) rather than
 * throwing. Directory is a door: each call goes to the file system this work is in (see FileSystem.ts), which a test's
 * seal holds to its roots. A question about any path, a directory's included, is File's. Both synchronous and
 * asynchronous operations answer the same failure values.
 *
 * It also climbs: findNearestAncestor and the members beside it walk up from a directory to the nearest one that answers the
 * caller's question, a project's root, its package.json, its tsconfig.json, so no caller writes the climb by hand. A
 * climb asks File.exists, so it climbs whichever file system the work is in.
 */

// Dependencies - Nexus
import type { FileKindType } from '@nexus/source/file-system/File';
import { File } from '@nexus/source/file-system/File';
import { currentFileSystem } from '@nexus/source/file-system/FileSystem';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';

export interface DirectoryListOptionsInterface {
    // Lists every entry below the directory, each named relative to it, as 'a/b.ts'.
    readonly recursive?: boolean;
    /*
     * With recursive, leaves out every directory of these names and everything in it, without reading inside, as a walk
     * that must not descend into node_modules needs.
     */
    readonly skipDirectoriesNamed?: readonly string[];
}

export interface DirectoryCreateOptionsInterface {
    // Fails Missing if a parent is absent when false. True by default.
    readonly createParents?: boolean;
    // The mode of each directory the call creates, masked by the process's umask, as the system does.
    readonly permissions?: number;
    // Fails AlreadyExists when the directory is already there, as a lock directory needs: the caller that creates it
    // holds the lock.
    readonly onlyIfMissing?: boolean;
}

export interface DirectoryRemoveOptionsInterface {
    // Fails NotEmpty when the directory holds entries, rather than removing them, as releasing a lock directory needs.
    readonly onlyIfEmpty?: boolean;
}

export interface DirectoryEntryInterface {
    // Relative to the listed directory: a bare name, or 'a/b.ts' when recursive.
    readonly name: string;
    readonly type: FileKindType;
}

/*
 * What Directory.findPreferredAncestor's select says of one directory: Accept ends the walk there, Remember keeps
 * climbing with it held as the answer should nothing be accepted, and Skip passes it by.
 */
export type DirectoryAncestorSelectionType = 'Accept' | 'Remember' | 'Skip';

export interface DirectoryInterface {
    // The immediate children in name order, without blocking the caller's event loop.
    readonly listAsynchronously: (
        path: string,
    ) => Promise<FileSystemResultType<{ readonly entries: readonly DirectoryEntryInterface[] }>>;
    // Create the directory, with missing parents, in the same way as a recursive Directory.create.
    readonly createAsynchronously: (
        path: string,
        options?: { readonly permissions?: number },
    ) => Promise<FileSystemResultType<{ readonly created: boolean; readonly firstCreated?: string }>>;

    // The directory's entries, sorted by name, so what a caller makes of them doesn't depend on the disk's order.
    readonly list: (
        path: string,
        options?: DirectoryListOptionsInterface,
    ) => FileSystemResultType<{ readonly entries: readonly DirectoryEntryInterface[] }>;
    // Creates the directory and every missing one above it. A directory already there succeeds with created false,
    // unless onlyIfMissing.
    readonly create: (
        path: string,
        options?: DirectoryCreateOptionsInterface,
    ) => FileSystemResultType<{ readonly created: boolean }>;
    /*
     * Copies the directory and everything in it to to, which is created when missing; a file already at a copied file's
     * place is replaced, and anything else already in to stays.
     */
    readonly copy: (from: string, to: string) => FileSystemResultType;
    // Removes the directory and everything in it. Nothing there succeeds with removed false, since nothing at the path
    // is what the caller wanted; something that isn't a directory fails NotDirectory.
    readonly remove: (
        path: string,
        options?: DirectoryRemoveOptionsInterface,
    ) => FileSystemResultType<{ readonly removed: boolean }>;
    /*
     * Creates a new, empty directory whose path is prefix followed by six random characters, and answers its path. A
     * bare prefix, a name with no separator in it as 'backup-', is made under the system's temporary directory, by its
     * real path (see Machine.temporaryDirectory); a prefix with a separator, as '/work/runs/backup-', is made where it
     * says.
     */
    readonly createTemporaryAsynchronously: (
        prefix: string,
    ) => Promise<FileSystemResultType<{ readonly path: string }>>;
    readonly removeAsynchronously: (
        path: string,
        options?: DirectoryRemoveOptionsInterface,
    ) => Promise<FileSystemResultType<{ readonly removed: boolean }>>;
    readonly createTemporary: (prefix: string) => FileSystemResultType<{ readonly path: string }>;
    /*
     * The nearest of start and the directories above it for which holds answers true, asked nearest first, or undefined
     * when the walk reaches the file system's root with none. A relative start is made absolute against the working
     * directory. What each level is asked is the caller's; the climb is here, with the part a hand-written loop gets
     * wrong: the root's parent is the root, so a loop that never compares a directory with its parent never ends.
     */
    readonly findNearestAncestor: (start: string, holds: (directory: string) => boolean) => string | undefined;
    // The path of the file named name in the nearest of start and the directories above it that holds one, as
    // '/work/project/package.json', or undefined when none does.
    readonly findNearestAncestorFile: (start: string, name: string) => string | undefined;
    /*
     * The path of the first of names found in the nearest of start and the directories above it that holds any of
     * them. A nearer directory wins over an earlier name, and within one directory the list's order is its precedence.
     */
    readonly findNearestAncestorFileOfAny: (start: string, names: readonly string[]) => string | undefined;
    /*
     * The first of start and the directories above it that select accepts, or, when none is, the nearest it
     * remembered, or undefined when it remembered none: a search with a preference, as a workspace's root is the first
     * package.json declaring a base block, while one without is still better than none.
     */
    readonly findPreferredAncestor: (
        start: string,
        select: (directory: string) => DirectoryAncestorSelectionType,
    ) => string | undefined;
}

// Orders entries by name in code unit order, the same on every machine and in every locale, as every file system lists.
export function byEntryName(first: DirectoryEntryInterface, second: DirectoryEntryInterface): number {
    if(first.name === second.name) {
        return 0;
    }
    return first.name < second.name ? -1 : 1;
}

/*
 * Asks select of start and each directory above it, nearest first, and answers the first it accepts, or the nearest it
 * remembered when it accepts none. The one climb every ancestor search here makes.
 */
function preferredAncestor(
    start: string,
    select: (directory: string) => DirectoryAncestorSelectionType,
): string | undefined {
    let directory = Path.absolute(start, process.cwd());
    let remembered: string | undefined;
    while(true) {
        const selection = select(directory);
        if(selection === 'Accept') {
            return directory;
        }
        if(selection === 'Remember') {
            remembered ??= directory;
        }
        const parent = Path.directory(directory);
        // At the file system's root, the parent is the root itself, so the climb stops there.
        if(parent === directory) {
            return remembered;
        }
        directory = parent;
    }
}

// The nearest of start and the directories above it for which holds answers true.
function nearestAncestor(start: string, holds: (directory: string) => boolean): string | undefined {
    return preferredAncestor(start, function(directory) {
        return holds(directory) ? 'Accept' : 'Skip';
    });
}

// The first of names in directory, in the list's order, as a path, or undefined when none is there.
function firstFileIn(directory: string, names: readonly string[]): string | undefined {
    for(const name of names) {
        const path = Path.join(directory, name);
        if(File.exists(path)) {
            return path;
        }
    }
    return undefined;
}

export const Directory: DirectoryInterface = {
    createTemporaryAsynchronously: function(prefix) {
        return currentFileSystem().directory.createTemporaryAsynchronously(prefix);
    },
    removeAsynchronously: function(path, options) {
        return currentFileSystem().directory.removeAsynchronously(path, options);
    },
    listAsynchronously: function(path) {
        return currentFileSystem().directory.listAsynchronously(path);
    },
    createAsynchronously: function(path, options) {
        return currentFileSystem().directory.createAsynchronously(path, options);
    },
    list: function(path, options) {
        return currentFileSystem().directory.list(path, options);
    },
    create: function(path, options) {
        return currentFileSystem().directory.create(path, options);
    },
    copy: function(from, to) {
        return currentFileSystem().directory.copy(from, to);
    },
    remove: function(path, options) {
        return currentFileSystem().directory.remove(path, options);
    },
    createTemporary: function(prefix) {
        return currentFileSystem().directory.createTemporary(prefix);
    },
    findNearestAncestor: function(start: string, holds: (directory: string) => boolean): string | undefined {
        return nearestAncestor(start, holds);
    },
    findNearestAncestorFile: function(start: string, name: string): string | undefined {
        const directory = nearestAncestor(start, function(candidate) {
            return File.exists(Path.join(candidate, name));
        });
        return directory === undefined ? undefined : Path.join(directory, name);
    },
    findNearestAncestorFileOfAny: function(start: string, names: readonly string[]): string | undefined {
        const directory = nearestAncestor(start, function(candidate) {
            return firstFileIn(candidate, names) !== undefined;
        });
        return directory === undefined ? undefined : firstFileIn(directory, names);
    },
    findPreferredAncestor: function(
        start: string,
        select: (directory: string) => DirectoryAncestorSelectionType,
    ): string | undefined {
        return preferredAncestor(start, select);
    },
};
