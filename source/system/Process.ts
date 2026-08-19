/**
 * Prints the message to stderr in full, then exits with status 1. Never call this for a recoverable
 * condition; it does not return.
 *
 * stderr alone is not enough. People pipe constantly (`| tail`, `| head`, `| grep`), a pipe carries
 * only stdout, and a hard failure then presents as clean green silence, the most reassuring answer a
 * tool can give to a broken command. That cost a real reporter ten minutes hunting the source for a
 * bug in their own arguments. So when stdout is not a terminal, mirror a one-line summary there too;
 * on a terminal, stderr already reaches the operator and mirroring would double-print.
 */
export function exitProcessWithError(message: string): never {
    console.error(message);
    // `isTTY` is undefined (not false) on a pipe, hence the truthiness check.
    if(!process.stdout.isTTY) {
        console.log(message.split('\n')[0]);
    }
    process.exit(1);
}
