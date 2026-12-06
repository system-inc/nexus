// Dependencies - Node
import * as NodeFileSystem from 'node:fs';

// Whether stdout and stderr write to the same file or pipe, by the device and inode their descriptors open.
function standardStreamsShareDestination(): boolean {
    try {
        const output = NodeFileSystem.fstatSync(1);
        const error = NodeFileSystem.fstatSync(2);
        return output.dev === error.dev && output.ino === error.ino;
    }
    catch {
        // A closed descriptor can't be read, so the two can't be shown to share a place, and the mirror stays.
        return false;
    }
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
    // `isTTY` is undefined (not false) on a pipe, hence the truthiness check.
    if(!process.stdout.isTTY && !standardStreamsShareDestination()) {
        console.log(message.split('\n')[0]);
    }
    process.exit(1);
}
