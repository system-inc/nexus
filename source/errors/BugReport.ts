/*
 * Reporting a bug from a catch that has no caller to throw to. Bug.ts tells a bug from a failure and reaches nothing,
 * so every pure module can import it; writing the bug down reaches the log, so it lives here, and only a catch that
 * reports loads the log.
 */

// Dependencies - Nexus
import { recordIfBug } from '@nexus/source/errors/Bug';
import { Log } from '@nexus/source/log/Log';

/**
 * The first call in a catch that must take everything and has no caller to throw to: a timer or interval callback in a
 * server every member runs on, one subscriber of many on a shared emit, or a loader that keeps one broken domain from
 * taking the rest down. There a rethrown bug would end the server or silence the rest, so a bug is written instead,
 * loudly, naming where and with its stack, and answers true for the catch to go on without reporting it again. Any
 * other value answers false, for the catch to report as the failure it is. Everywhere a caller can take it, a catch
 * opens with rethrowIfBug instead. It is recordIfBug whose record writes the bug.
 *
 * `write` is where the bug goes as one line of text, when the caller hands its own. Without one, the bug goes to the
 * log in effect at its error level as values, not text: the event Bug, where it was in data, and the error itself.
 * A log that keeps fields, as a Cloudflare Worker's does for Base's System Log, then names the event Bug and keeps
 * the error's message and stack apart, so one bug's occurrences group as one issue however where was spelled (it
 * can carry a port or a path); a log that prints, as Node's and a browser's do, prints all three on one line.
 *
 * @example
 * catch(error) {
 *     if(reportIfBug(error, 'the claim sweep')) return;
 *     Log.error(`the claim sweep failed: ${errorMessage(error)}`);
 * }
 */
export function reportIfBug(error: unknown, where: string, write?: (text: string) => void): boolean {
    return recordIfBug(error, function(bug) {
        if(write === undefined) {
            Log.error('Bug', { where }, bug);
            return;
        }
        // A bug's stack says where the code went wrong, which its message alone doesn't; an error with none gives its
        // name and message, as its stack's first line would.
        write(`bug in ${where}: ${bug.stack ?? `${bug.name}: ${bug.message}`}`);
    });
}
