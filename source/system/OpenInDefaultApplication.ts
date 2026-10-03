/*
 * Opening a file or URL in the application the system assigns to it, without waiting.
 *
 * The child is detached and unreferenced, so this process can exit while the application stays
 * open. That same detachment is what made the inline form dangerous: a spawned child with no
 * `'error'` listener raises an unhandled `'error'` event when `open` cannot start, and that kills
 * the calling process, after the work it was showing off had already succeeded. Opening is a
 * courtesy at the end of the work, so a failure here warns and never throws.
 *
 * `open` is the macOS command. Elsewhere the spawn fails, and the listener turns that into the warning.
 */

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';

// Opens `target` in its default application and returns at once; a failure to start warns.
export function openInDefaultApplication(target: string): void {
    const openProcess = NodeChildProcess.spawn('open', [target], { detached: true, stdio: 'ignore' });
    openProcess.on('error', function(error) {
        console.warn(`Could not open ${target}: ${error.message}`);
    });
    openProcess.unref();
}
