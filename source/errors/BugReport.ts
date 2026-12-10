/*
 * Reporting a bug from a catch that has no caller to throw to. Bug.ts tells a bug from a failure and reaches nothing,
 * so every pure module can import it; writing the bug down reaches the log, so it lives here, and only a catch that
 * reports loads the log.
 */

// Dependencies - Nexus
import { recordIfBug } from '@nexus/source/errors/Bug';
import { Log } from '@nexus/source/log/Log';

// Where reportIfBug writes a bug: the log in effect at its error level, which a server's log and a browser's console
// both read.
function writeBugToLog(text: string): void {
    Log.error(text);
}

/**
 * The first call in a catch that must take everything and has no caller to throw to: a timer or interval callback in a
 * server every member runs on, one subscriber of many on a shared emit, or a loader that keeps one broken domain from
 * taking the rest down. There a rethrown bug would end the server or silence the rest, so a bug is written instead,
 * loudly, naming where and with its stack, and answers true for the catch to go on without reporting it again. Any
 * other value answers false, for the catch to report as the failure it is. Everywhere a caller can take it, a catch
 * opens with rethrowIfBug instead. It is recordIfBug whose record writes the bug.
 *
 * `write` is where the bug goes, the log's error level unless the caller hands its own.
 *
 * @example
 * catch(error) {
 *     if(reportIfBug(error, 'the claim sweep')) return;
 *     Log.error(`the claim sweep failed: ${errorMessage(error)}`);
 * }
 */
export function reportIfBug(error: unknown, where: string, write: (text: string) => void = writeBugToLog): boolean {
    return recordIfBug(error, function(bug) {
        // A bug's stack says where the code went wrong, which its message alone doesn't; an error with none gives its
        // name and message, as its stack's first line would.
        write(`bug in ${where}: ${bug.stack ?? `${bug.name}: ${bug.message}`}`);
    });
}
