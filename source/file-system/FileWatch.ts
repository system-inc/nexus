/*
 * Watch changes to a file or directory until the caller stops the watcher or the operating system ends it. FileWatch is
 * what code calls: each watch goes to the file system this work is in (see FileSystem.ts).
 */

// Dependencies - Nexus
import { currentFileSystem } from '@nexus/source/file-system/FileSystem';
import type { FileSystemFailureInterface, FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';

export interface FileWatchOptionsInterface {
    /*
     * Hears every directory below a watched directory too, naming a change by its path below the watched one, as
     * 'a/b.ts'. Node watches this way through the system's own on macOS and Windows, and on Linux since Node 20 by
     * watching each directory below; on any other system the watch throws, Node's refusal of a feature it lacks.
     */
    readonly recursive?: boolean;
    /*
     * Keeps the process running while the watch goes on when true, the default; false lets the process end with the
     * watch still on, as a service that watches beside its real work wants.
     */
    readonly persistent?: boolean;
}

/*
 * What a change at a watched path was, as the system tells it: Renamed when a name came or went, as a file created,
 * removed or renamed, which for a watched file means its name no longer names what was watched; Changed when the
 * content or the status of what is there changed. macOS folds a rename made close behind a write into one event, which
 * Node says as Changed, under the new name when the system gives it, so a caller that must not miss a rename also asks
 * whether the name it watched still names the file.
 */
export type FileWatchChangeType = 'Changed' | 'Renamed';

// What a watch tells its caller.
export interface FileWatchHandlersInterface {
    /*
     * Told each change at the path. For a directory, name is the entry inside it that changed, or with recursive its
     * path below the directory, when the system says which; for a file it is the file's own name, or undefined. change
     * says what kind of change it was.
     */
    readonly changed: (name: string | undefined, change: FileWatchChangeType) => void;
    /*
     * Told once when the watch ends by itself, as when what it watched is removed or renamed on a system that ends the
     * watch for it. The watch is stopped by then. Absent, the end is let go quietly.
     */
    readonly ended?: (failure: FileSystemFailureInterface) => void;
}

// A watch in progress, stopped by its caller when it no longer needs to hear.
export interface FileWatcherInterface {
    readonly stop: () => void;
}

export interface FileWatchInterface {
    /*
     * Watches a file or a directory for changes, telling handlers each one until the watcher is stopped. Fails NotFound
     * when nothing is at the path to watch.
     */
    readonly watch: (
        path: string,
        handlers: FileWatchHandlersInterface,
        options?: FileWatchOptionsInterface,
    ) => FileSystemResultType<{ readonly watcher: FileWatcherInterface }>;
}

export const FileWatch: FileWatchInterface = {
    watch: function(path, handlers, options) {
        return currentFileSystem().watch.watch(path, handlers, options);
    },
};
