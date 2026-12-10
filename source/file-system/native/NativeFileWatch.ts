// FileWatch's watches on the machine's own disk, through node:fs's watch, until stopped or ended by the system.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { fileSystemFailure, type FileSystemResultType } from '@nexus/source/file-system/FileSystemResult';
import type {
    FileWatcherInterface,
    FileWatchHandlersInterface,
    FileWatchInterface,
    FileWatchOptionsInterface,
} from '@nexus/source/file-system/FileWatch';
import { eventFailure } from '@nexus/source/file-system/native/NativeFileHandleOperations';

export const NativeFileWatch: FileWatchInterface = {
    watch: function(
        path: string,
        handlers: FileWatchHandlersInterface,
        options?: FileWatchOptionsInterface,
    ): FileSystemResultType<{ readonly watcher: FileWatcherInterface }> {
        let watching: NodeFileSystem.FSWatcher;
        try {
            watching = NodeFileSystem.watch(
                path,
                { recursive: options?.recursive === true, persistent: options?.persistent !== false },
                function(eventType, name) {
                    handlers.changed(name ?? undefined, eventType === 'rename' ? 'Renamed' : 'Changed');
                },
            );
        }
        catch(error) {
            rethrowIfBug(error);
            return fileSystemFailure(error, 'Watch', path);
        }
        let stopped = false;
        const stop = function(): void {
            if(!stopped) {
                stopped = true;
                watching.close();
            }
        };
        // A watch's error comes as an event, which with no listener would end this process.
        watching.on('error', function(error) {
            stop();
            handlers.ended?.(eventFailure(error, 'Watch', path));
        });
        return { outcome: 'Success', watcher: { stop } };
    },
};
