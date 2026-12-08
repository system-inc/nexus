/*
 * What only directories do, through the house's file system: `Directory`, to list, create, copy and remove with contents,
 * and make a temporary one, each call answering a result in Adamic's host shape (see FileSystemResult.ts) rather than
 * throwing, and passing the test's seal first (see FileSystemPolicy.ts). A question about any path, a directory's
 * included, is File's. Both synchronous and asynchronous operations use the same policy and failure values.
 *
 * It also climbs: findNearestAncestor and the members beside it walk up from a directory to the nearest one that answers the
 * caller's question, a project's root, its package.json, its tsconfig.json, so no caller writes the climb by hand.
 */

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type { FileKindType } from '@nexus/source/file-system/File';
import { File } from '@nexus/source/file-system/File';
import { fileSystemPolicyRefusal } from '@nexus/source/file-system/FileSystemPolicy';
import type { FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailure, fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';
import { Machine } from '@nexus/source/system/Machine';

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

// The kind of what a directory entry is.
function kindOfEntry(entry: NodeFileSystem.Dirent): FileKindType {
    if(entry.isFile()) {
        return 'File';
    }
    if(entry.isDirectory()) {
        return 'Directory';
    }
    if(entry.isSymbolicLink()) {
        return 'SymbolicLink';
    }
    if(entry.isFIFO()) {
        return 'NamedPipe';
    }
    if(entry.isSocket()) {
        return 'Socket';
    }
    if(entry.isCharacterDevice()) {
        return 'CharacterDevice';
    }
    return entry.isBlockDevice() ? 'BlockDevice' : 'Other';
}

// Every entry below root, named relative to it, walking into no directory whose name skipped holds.
function listSkipping(root: string, skipped: ReadonlySet<string>): DirectoryEntryInterface[] {
    const entries: DirectoryEntryInterface[] = [];
    const walk = function(relative: string): void {
        for(const entry of NodeFileSystem.readdirSync(Path.join(root || '.', relative), { withFileTypes: true })) {
            if(entry.isDirectory() && skipped.has(entry.name)) {
                continue;
            }
            const name = relative === '' ? entry.name : Path.join(relative, entry.name);
            entries.push({ name, type: kindOfEntry(entry) });
            if(entry.isDirectory()) {
                walk(name);
            }
        }
    };
    walk('');
    return entries;
}

// Orders entries by name in code unit order, the same on every machine and in every locale.
function byName(first: DirectoryEntryInterface, second: DirectoryEntryInterface): number {
    if(first.name === second.name) {
        return 0;
    }
    return first.name < second.name ? -1 : 1;
}

// Whether the system says something other than a directory, or a link to one, is at the path.
function isOtherThanDirectoryThere(path: string): boolean {
    try {
        return NodeFileSystem.statSync(path, { throwIfNoEntry: false })?.isDirectory() === false;
    }
    catch(error) {
        // A path the system can't look at, as one through a file or a loop of links, says nothing is there.
        if(isErrorNumberException(error) && typeof error.code === 'string') {
            return false;
        }
        throw error;
    }
}

// Where the path itself must be a directory, `ENOTDIR` says it isn't one, and a recursive mkdir meets `EEXIST` only where
// a file stands in a directory's place.
const directoryCodeMeanings = { ENOTDIR: 'NotDirectory', EEXIST: 'NotDirectory' } as const;

/*
 * Where Directory.createTemporary makes its directory: a bare name under the system's temporary directory, so no caller
 * joins the two by hand, and any other prefix as it is. A temporary directory the machine can't find fails in the
 * machine's own words, as a failure to create there.
 */
function placedPrefix(prefix: string): FileSystemResultType<{ readonly prefix: string }> {
    if(prefix !== '' && Path.name(prefix) !== prefix) {
        return { outcome: 'Success', prefix };
    }
    const temporary = Machine.temporaryDirectory();
    if(temporary.outcome === 'Success') {
        return { outcome: 'Success', prefix: Path.join(temporary.path, prefix) };
    }
    return fileSystemFailureOf({
        failure: temporary.failure === 'Missing' || temporary.failure === 'Refused' ? temporary.failure : 'Other',
        code: temporary.code,
        operation: 'CreateTemporary',
        path: prefix,
        words: temporary.message,
    });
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
    createTemporaryAsynchronously: async function(prefix) {
        const placed = placedPrefix(prefix);
        if(placed.outcome === 'Failure') return placed;
        const refusal = fileSystemPolicyRefusal(
            'Write',
            'Directory.createTemporaryAsynchronously',
            'CreateTemporary',
            placed.prefix,
        );
        if(refusal !== undefined) return refusal;
        try {
            return { outcome: 'Success', path: await NodeFileSystem.promises.mkdtemp(placed.prefix) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'CreateTemporary', placed.prefix);
        }
    },
    removeAsynchronously: async function(path, options) {
        const refusal = fileSystemPolicyRefusal('Write', 'Directory.removeAsynchronously', 'Remove', path);
        if(refusal !== undefined) return refusal;
        try {
            if(options?.onlyIfEmpty) await NodeFileSystem.promises.rmdir(path);
            else {
                const status = await NodeFileSystem.promises.lstat(path);
                if(!status.isDirectory())
                    return fileSystemFailureOf({ failure: 'NotDirectory', code: 'ENOTDIR', operation: 'Remove', path });
                await NodeFileSystem.promises.rm(path, { recursive: true });
            }
            return { outcome: 'Success', removed: true };
        }
        catch(error) {
            rethrowIfBug(error);
            if(isErrorNumberException(error) && error.code === 'ENOENT') return { outcome: 'Success', removed: false };
            return fileSystemFailure(error, 'Remove', path, { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        }
    },
    listAsynchronously: async function(path) {
        const refusal = fileSystemPolicyRefusal('Read', 'Directory.listAsynchronously', 'List', path);
        if(refusal !== undefined) return refusal;
        try {
            const children = await NodeFileSystem.promises.readdir(path, { withFileTypes: true });
            return {
                outcome: 'Success',
                entries: children.map((entry) => ({ name: entry.name, type: kindOfEntry(entry) })).sort(byName),
            };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'List', path, { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        }
    },
    createAsynchronously: async function(path, options) {
        const refusal = fileSystemPolicyRefusal('Write', 'Directory.createAsynchronously', 'Create', path);
        if(refusal !== undefined) return refusal;
        try {
            const firstCreated = await NodeFileSystem.promises.mkdir(path, {
                recursive: true,
                mode: options?.permissions,
            });
            return {
                outcome: 'Success',
                created: firstCreated !== undefined,
                ...(firstCreated === undefined ? {} : { firstCreated }),
            };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Create', path, { codeMeanings: directoryCodeMeanings });
        }
    },
    list: function(
        path: string,
        options?: DirectoryListOptionsInterface,
    ): FileSystemResultType<{ readonly entries: readonly DirectoryEntryInterface[] }> {
        const refusal = fileSystemPolicyRefusal('Read', 'Directory.list', 'List', path);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            const recursive = options?.recursive === true;
            if(recursive && options?.skipDirectoriesNamed !== undefined) {
                return {
                    outcome: 'Success',
                    entries: listSkipping(path, new Set(options.skipDirectoriesNamed)).sort(byName),
                };
            }
            const root = recursive && path !== '' ? Path.absolute(path, process.cwd()) : path;
            const entries = NodeFileSystem.readdirSync(path, { withFileTypes: true, recursive }).map(
                function(entry): DirectoryEntryInterface {
                    return {
                        name: recursive
                            ? Path.relative(Path.absolute(Path.join(entry.parentPath, entry.name), process.cwd()), root)
                            : entry.name,
                        type: kindOfEntry(entry),
                    };
                },
            );
            return { outcome: 'Success', entries: entries.sort(byName) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'List', path, { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        }
    },
    create: function(
        path: string,
        options?: DirectoryCreateOptionsInterface,
    ): FileSystemResultType<{ readonly created: boolean }> {
        const refusal = fileSystemPolicyRefusal('Write', 'Directory.create', 'Create', path);
        if(refusal !== undefined) {
            return refusal;
        }
        if(options?.onlyIfMissing !== true && options?.createParents !== false) {
            try {
                // A recursive mkdir answers the first directory it created, or undefined when every one was there.
                const created = NodeFileSystem.mkdirSync(path, { recursive: true, mode: options?.permissions });
                return { outcome: 'Success', created: created !== undefined };
            }
            catch(error) {
                rethrowIfBug(error);
                return fileSystemFailure(error, 'Create', path, { codeMeanings: directoryCodeMeanings });
            }
        }
        try {
            if(options?.createParents !== false)
                NodeFileSystem.mkdirSync(Path.directory(path || '.'), { recursive: true, mode: options?.permissions });
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Create', path, { codeMeanings: directoryCodeMeanings });
        }
        try {
            NodeFileSystem.mkdirSync(path, { mode: options?.permissions });
            return { outcome: 'Success', created: true };
        }
        catch(error) {
            rethrowIfBug(error);
            // `EEXIST` is the answer a lock's caller wants when a directory is there, and a mistake when a file is.
            const existing = isErrorNumberException(error) && error.code === 'EEXIST' ? File.status(path) : undefined;
            if(options?.onlyIfMissing !== true && existing?.outcome === 'Success' && existing.type === 'Directory')
                return { outcome: 'Success', created: false };
            const fileThere = existing?.outcome === 'Success' && existing.type !== 'Directory';
            return fileSystemFailure(
                error,
                'Create',
                path,
                fileThere ? { codeMeanings: { EEXIST: 'NotDirectory' } } : {},
            );
        }
    },
    copy: function(from: string, to: string): FileSystemResultType {
        const refusal =
            fileSystemPolicyRefusal('Read', 'Directory.copy', 'Copy', from) ??
            fileSystemPolicyRefusal('Write', 'Directory.copy', 'Copy', to);
        if(refusal !== undefined) {
            return refusal;
        }
        if(isOtherThanDirectoryThere(from)) {
            return fileSystemFailureOf({
                failure: 'NotDirectory',
                code: 'ENOTDIR',
                operation: 'Copy',
                path: from,
                target: to,
            });
        }
        try {
            NodeFileSystem.cpSync(from, to, { recursive: true });
            return { outcome: 'Success' };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Copy', from, { target: to });
        }
    },
    remove: function(
        path: string,
        options?: DirectoryRemoveOptionsInterface,
    ): FileSystemResultType<{ readonly removed: boolean }> {
        const refusal = fileSystemPolicyRefusal('Write', 'Directory.remove', 'Remove', path);
        if(refusal !== undefined) {
            return refusal;
        }
        let status: NodeFileSystem.Stats | undefined;
        try {
            status = NodeFileSystem.lstatSync(path, { throwIfNoEntry: false });
        }
        catch(error) {
            rethrowIfBug(error);
            // A path through something that isn't a directory has nothing at it.
            if(isErrorNumberException(error) && error.code === 'ENOTDIR') {
                return { outcome: 'Success', removed: false };
            }
            return fileSystemFailure(error, 'Remove', path);
        }
        if(status === undefined) {
            return { outcome: 'Success', removed: false };
        }
        if(!status.isDirectory()) {
            // `ENOTDIR` is what rmdir answers for the same path; the module asks first, so a file is never removed here.
            return fileSystemFailureOf({ failure: 'NotDirectory', code: 'ENOTDIR', operation: 'Remove', path });
        }
        try {
            if(options?.onlyIfEmpty === true) {
                NodeFileSystem.rmdirSync(path);
            }
            else {
                NodeFileSystem.rmSync(path, { recursive: true });
            }
            return { outcome: 'Success', removed: true };
        }
        catch(error) {
            rethrowIfBug(error);
            // Removed by someone else between the look and the remove, the goal holds.
            if(isErrorNumberException(error) && error.code === 'ENOENT') {
                return { outcome: 'Success', removed: false };
            }
            return fileSystemFailure(error, 'Remove', path, { codeMeanings: { ENOTDIR: 'NotDirectory' } });
        }
    },
    createTemporary: function(prefix: string): FileSystemResultType<{ readonly path: string }> {
        const placed = placedPrefix(prefix);
        if(placed.outcome === 'Failure') {
            return placed;
        }
        const refusal = fileSystemPolicyRefusal('Write', 'Directory.createTemporary', 'CreateTemporary', placed.prefix);
        if(refusal !== undefined) {
            return refusal;
        }
        try {
            return { outcome: 'Success', path: NodeFileSystem.mkdtempSync(placed.prefix) };
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'CreateTemporary', placed.prefix);
        }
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
