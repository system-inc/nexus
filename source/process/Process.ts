// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';

export interface RunCommandOptionsInterface {
    cwd?: string;
    // Return the non-zero status instead of exiting on it. The default is to exit, because a build
    // step that failed should stop the run rather than let the next step act on rubble.
    continueOnFailure?: boolean;
    [key: string]: unknown;
}

/**
 * Runs a command with the caller's stdio, so its output goes straight to the operator's terminal
 * rather than being captured. Returns the exit status, and exits the process on a non-zero status
 * unless `continueOnFailure` is set.
 *
 * The twin of runCommandAndCaptureOutput. Neither is the default: inherited output is for a command
 * the user should watch, captured output is for a command whose result you need to read, and the
 * names are long so that choosing is deliberate rather than accidental.
 *
 * Arguments are passed literally, never through a shell.
 */
export function runCommandWithInheritedOutput(
    command: string,
    commandArguments: string[] = [],
    options: RunCommandOptionsInterface = {},
): number {
    const result = NodeChildProcess.spawnSync(command, commandArguments, {
        stdio: 'inherit',
        ...options,
    });
    // A spawn that never started (the program is missing) has an error and no status. Report it
    // and stop, because every caller of an inherited-output run is doing a step in a sequence.
    if(result.error) {
        exitProcessWithError(`Failed to run ${command}: ${result.error.message}`);
    }
    if(!options.continueOnFailure && result.status !== 0) {
        process.exit(result.status ?? 1);
    }
    return result.status ?? 0;
}

/**
 * Runs a command and returns its trimmed stdout. The twin of runCommandWithInheritedOutput, for
 * when you need the result rather than the operator does.
 *
 * Returns whatever was printed even when the command failed, so a caller that must distinguish
 * "it broke" from "it had nothing to say" should check the status itself rather than reading an
 * empty string as an answer. Arguments are passed literally, never through a shell.
 */
export function runCommandAndCaptureOutput(
    command: string,
    commandArguments: string[] = [],
    options: object = {},
): string {
    const result = NodeChildProcess.spawnSync(command, commandArguments, {
        encoding: 'utf8',
        ...options,
    });
    return (result.stdout ?? '').trim();
}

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
