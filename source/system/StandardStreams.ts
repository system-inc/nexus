/*
 * Making stdout and stderr blocking, so `process.exit` never cuts off what was written before it.
 *
 * On POSIX, Node writes to a pipe or socket asynchronously: a write queues in memory and drains
 * as the reader takes it. `process.exit` does not wait for that queue, so a command that prints and
 * then exits loses whatever the reader had not taken yet. Measured on Node 24.14.1 on macOS: 1 MiB
 * written and then `process.exit(0)`, piped into a reader that paused 5 ms per chunk, delivered
 * 65,536 bytes. A TTY or a file is already written synchronously on POSIX, so only pipes and
 * sockets need this.
 *
 * Blocking the two streams at process start makes every write finish before the next line runs.
 * Then every `process.exit(n)` is correct as written: nothing is queued when it runs, and since it
 * stays synchronous, no code after it runs either. The alternatives fail one or the other. Waiting
 * for the queue to drain before exiting delivers the bytes, but the wait is asynchronous, so the
 * caller keeps running until it ends; a marker written after such a call appears. Setting
 * `process.exitCode` and returning has the same hazard and also hangs on any open handle.
 *
 * A blocking write stalls the event loop while the reader is slow. That is right for a command
 * line process and wrong for a long-running service writing heavily to a pipe, so this belongs at
 * the entry of a command line process, not in a daemon.
 *
 * The blocking switch is Node's internal `setBlocking` on the stream's handle, the same one Node
 * applies to TTYs and files. If a Node version ever drops it, this says so once, loudly, rather
 * than leaving exits to truncate silently.
 */

// The handle kinds Node writes asynchronously on POSIX: a pipe, and a TCP socket.
const asynchronousHandleKinds = new Set(['Pipe', 'TCP']);

let missingBlockingApiReported = false;

// Makes each of `streams` blocking when it is a pipe or socket, and leaves TTYs and files alone.
export function blockStandardStreams(streams: readonly NodeJS.WriteStream[] = [process.stdout, process.stderr]): void {
    for(const stream of streams) {
        // A TTY or a file stream has no handle of these kinds, and is already synchronous on POSIX.
        const handle: unknown = Reflect.get(stream, '_handle');
        if(typeof handle !== 'object' || handle === null) continue;
        if(!asynchronousHandleKinds.has(handle.constructor.name)) continue;

        const setBlocking: unknown = Reflect.get(handle, 'setBlocking');
        if(typeof setBlocking !== 'function') {
            if(!missingBlockingApiReported) {
                missingBlockingApiReported = true;
                process.emitWarning(
                    `This Node (${process.version}) has no setBlocking on a ${handle.constructor.name} handle, so ` +
                        'stdout and stderr stay asynchronous and process.exit can cut off output that is still queued.',
                    { code: 'NEXUS_STANDARD_STREAMS_NOT_BLOCKING' },
                );
            }
            continue;
        }
        Reflect.apply(setBlocking, handle, [true]);
    }
}
