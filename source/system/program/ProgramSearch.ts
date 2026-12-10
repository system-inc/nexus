/*
 * Finding a program as a shell would, the question before running it, asked of the file system in effect (File.ts)
 * from the working directory of the process in effect (Process.ts), so it needs nothing of a world's own.
 */

// Dependencies - Nexus
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { Process } from '@nexus/source/system/Process';

// Whether a file this user may run is at path, a link followed to what it points to.
function isRunnable(path: string): boolean {
    if(!File.isExecutable(path)) {
        return false;
    }
    const status = File.status(path);
    return status.outcome === 'Success' && status.type === 'File';
}

/*
 * The program name finds: name itself when it holds a separator, or the first runnable file by that name in a
 * directory of path, each relative directory read from the working directory. Undefined when nothing runnable is found.
 */
export function findOnPath(name: string, path: string | undefined): string | undefined {
    if(name.includes(Path.separator)) {
        return isRunnable(name) ? name : undefined;
    }
    // A search path's entries are separated by ':' on macOS and Linux and ';' on Windows.
    for(const directory of (path ?? '').split(Path.listSeparator)) {
        // An empty entry is the working directory to a shell, and no place a program is looked for.
        if(directory === '') {
            continue;
        }
        const candidate = Path.join(Path.absolute(directory, Process.workingDirectory()), name);
        if(isRunnable(candidate)) {
            return candidate;
        }
    }
    return undefined;
}
