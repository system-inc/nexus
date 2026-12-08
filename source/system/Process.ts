// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { OutcomeFailureError } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import { Path } from '@nexus/source/file-system/Path';
import { StandardOutput } from '@nexus/source/system/standard-streams/StandardOutput';

// Whether stdout and stderr write to the same file or pipe, by the device and inode their descriptors open.
function standardStreamsShareDestination(): boolean {
    const output = FileDescriptor.status(1);
    const error = FileDescriptor.status(2);
    for(const status of [output, error]) {
        // A closed descriptor can't be read, so the two can't be shown to share a place, and the mirror stays.
        if(status.outcome === 'Failure' && status.code === 'EBADF') {
            return false;
        }
        if(status.outcome === 'Failure') {
            throw new OutcomeFailureError(status);
        }
    }
    return (
        output.outcome === 'Success' &&
        error.outcome === 'Success' &&
        output.identity.device === error.identity.device &&
        output.identity.inode === error.identity.inode
    );
}

/**
 * Prints the message to stderr in full, then exits with status 1. Never call this for a recoverable
 * condition; it does not return.
 *
 * stderr alone is not enough. People pipe constantly (`| tail`, `| head`, `| grep`), a pipe carries
 * only stdout, and a hard failure then presents as clean green silence, the most reassuring answer a
 * tool can give to a broken command. That cost a real reporter ten minutes hunting the source for a
 * bug in their own arguments. So when stdout is not a terminal, mirror a one-line summary there too.
 * Where stderr already reaches the same place, a terminal or one file or pipe both streams are joined
 * to (`2>&1`, an agent's shell), the mirror would print the line twice, so it is left out.
 */
export function exitProcessWithError(message: string): never {
    console.error(message);
    if(!StandardOutput.isTerminal() && !standardStreamsShareDestination()) {
        console.log(message.split('\n')[0]);
    }
    process.exit(1);
}

/**
 * Whether the module at `moduleUrl` (its `import.meta.url`) is the program this process was started to
 * run, rather than a module something else imported. A script runs its work only behind this check, so
 * importing it, to test it or to read what it declares, never posts, writes or reads a secret.
 *
 * `import.meta.main` would say this, but under tsx it is undefined both as the entry and as an import,
 * so the check compares real paths instead: the script node was given and the module's own file, each
 * resolved through symbolic links, so a relative path, another working directory or a linked checkout
 * still match. When either path can't be resolved the module can't be shown to be the entry, and the
 * answer is false, the side that runs nothing.
 */
export function isProcessEntryPoint(moduleUrl: string): boolean {
    const entryPath = process.argv[1];
    if(entryPath === undefined) {
        return false;
    }
    const entryFile = File.realPath(entryPath);
    const moduleFile = File.realPath(Path.fromFileUrl(moduleUrl));
    return (
        entryFile.outcome === 'Success' &&
        moduleFile.outcome === 'Success' &&
        entryFile.realPath === moduleFile.realPath
    );
}

/**
 * Whether a process with this id is running on this machine, asked by sending it signal 0, which delivers nothing and
 * only checks that the process is there to receive one.
 *
 * Only a positive whole number names one process. Zero names this process's group and a negative number a group or
 * every process this user owns, so asking about them would answer for many processes at once; they answer false here
 * without asking, as does any number that isn't a process id. A process that exists but belongs to someone else answers
 * `EPERM`, and it is running, so it answers true. Only `ESRCH`, no such process, answers false; anything else the
 * system says is thrown on, since this question has no other answer.
 */
export function isProcessRunning(processId: number): boolean {
    if(!Number.isSafeInteger(processId) || processId < 1) {
        return false;
    }
    try {
        // Signal 0 checks for the process and sends nothing.
        process.kill(processId, 0);
        return true;
    }
    catch(error) {
        if(isErrorNumberException(error) && error.code === 'EPERM') {
            return true;
        }
        if(isErrorNumberException(error) && error.code === 'ESRCH') {
            return false;
        }
        throw error;
    }
}
