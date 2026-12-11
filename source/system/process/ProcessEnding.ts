/*
 * How the process ends: it stops the children it started through Program that it holds, by the handles Program keeps,
 * flushes its standard output and standard error, and exits with the code given, through the process in effect
 * (Process.ts). So a test or a command that dies leaves none of its children running, and a reader piping its output
 * gets every byte it wrote. Process.end is how code reaches it; the ending here is the same in every world, and only
 * the exit itself is the adapter's.
 *
 * Program enters each child here as it starts one that ends with the process (endsWithProgram, which follows
 * holdsProcess unless given), and lets it go once it exits. A child started to outlive the process, through
 * startInBackground or with holdsProcess false alone, is never entered, so the ending never stops it. Nothing is ever
 * signalled but a child's own handle: stopping a child goes through the stop Program made for it, which sends its
 * signal only to the process that child's spawn started.
 *
 * The ending is what the bug boundary (ProcessBugBoundary.ts) and the stop signals (ProcessStopSignals.ts) call once
 * they decide the process is done; a process that returns on its own ends as Node ends it. A child that ends with the
 * process without holding it open lets it end that way while the child runs, so the held children stop such a child
 * as the process exits, synchronously, by its own stop.
 */

// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { exitProcessInEffect } from '@nexus/source/system/Process';
import { Clock } from '@nexus/source/time/Clock';

// What the ending is handed to stop one child: the stop Program made for it.
export type ProgramChildStopType = () => void;

// What ends the process with an exit code, the process in effect's exit unless a test hands its own.
export type ProcessExitType = (exitCode: number) => void;

// A stream the ending flushes: a write of nothing whose callback runs once every write before it has gone out.
export interface ProcessEndingStreamInterface {
    readonly write: (chunk: string, callback: () => void) => unknown;
    // Hears the stream's write errors, as a Node stream emits them. A stream that never fails, as a test's, has none.
    readonly on?: (event: 'error', listener: () => void) => unknown;
}

// The longest the ending waits for standard output and standard error to drain, so a reader that has stopped reading
// can't hold a dying process open forever.
const flushDeadlineInMilliseconds = 2_000;

// The running children the process holds, each by the stop Program made for it.
export interface HeldChildrenInterface {
    /*
     * Enters a child Program started, one that ends with the process, to be stopped when the process ends. One that
     * doesn't hold the process open, holdsProcess false, is also stopped as the process exits, since the process can
     * end without Process.end while it runs. Answers the release Program calls once the child exits, so a child that
     * ended is never stopped.
     */
    readonly hold: (stop: ProgramChildStopType, holdsProcess?: boolean) => () => void;
    // How many held children are running now.
    readonly count: () => number;
    // Stops every child held, each by its own stop, and answers how many it stopped.
    readonly stopAll: () => number;
    /*
     * Calls listener each time a child is entered, and answers a function that takes it back. The stop signals
     * (ProcessStopSignals.ts) listen here, so a command line answers them once it holds a child it has to stop.
     */
    readonly onHold: (listener: () => void) => () => void;
}

// The event the held children hear the process exit on, this process's own unless a test hands its own.
export interface ProcessExitEventsInterface {
    readonly once: (event: 'exit', listener: () => void) => unknown;
}

export interface HeldChildrenOptionsInterface {
    readonly exitEvents?: ProcessExitEventsInterface;
}

// A set of held children of its own: the process keeps one, ProcessHeldChildren, and a test makes another.
export function heldChildren(options: HeldChildrenOptionsInterface = {}): HeldChildrenInterface {
    const stops = new Set<ProgramChildStopType>();
    // The held children that don't hold this process open, which the process can exit with still running.
    const stopsAtExit = new Set<ProgramChildStopType>();
    const holdListeners = new Set<() => void>();
    let listeningForExit = false;
    // Listens for the exit once, as the first child that doesn't hold this process is entered.
    const listenForExit = function(): void {
        if(listeningForExit) {
            return;
        }
        listeningForExit = true;
        (options.exitEvents ?? process).once('exit', function() {
            // The process is exiting, so only synchronous work runs: each stop sends its child's signal at once.
            const stopping = [...stopsAtExit];
            stopsAtExit.clear();
            for(const stop of stopping) {
                stops.delete(stop);
                stop();
            }
        });
    };
    return {
        hold: function(stop, holdsProcess = true) {
            stops.add(stop);
            if(!holdsProcess) {
                stopsAtExit.add(stop);
                listenForExit();
            }
            for(const listener of [...holdListeners]) {
                listener();
            }
            return function() {
                stops.delete(stop);
                stopsAtExit.delete(stop);
            };
        },
        count: function() {
            return stops.size;
        },
        stopAll: function() {
            const stopping = [...stops];
            stops.clear();
            stopsAtExit.clear();
            for(const stop of stopping) {
                stop();
            }
            return stopping.length;
        },
        onHold: function(listener) {
            holdListeners.add(listener);
            return function() {
                holdListeners.delete(listener);
            };
        },
    };
}

// The children this process holds, which Program enters each one in as it starts it.
export const ProcessHeldChildren = heldChildren();

/*
 * Settles once everything written to stream before it has gone out, or once the deadline passes. A stream whose reader
 * has gone, as `| head` leaves one, fails the flush with `EPIPE`; unheard, that error is uncaught, and the process
 * ends with a crash trace in place of its own code and reason. So the flush hears it and lets it go, as the native
 * standard streams let theirs go (hearWriteErrors): what is written can no longer reach anyone, so it counts as gone.
 */
function flushed(stream: ProcessEndingStreamInterface): Promise<void> {
    return new Promise(function(resolve) {
        const deadline = Clock.schedule(resolve, flushDeadlineInMilliseconds);
        stream.on?.('error', noOperation);
        stream.write('', function() {
            deadline.cancel();
            resolve();
        });
    });
}

/*
 * The streams the ending flushes unless a test hands its own: Node's standard output and standard error. Neither the
 * StandardOutput and StandardError capabilities nor the Process adapter offers a flush, so the ending reaches these two
 * streams here, and only for the flush.
 */
function standardStreams(): readonly ProcessEndingStreamInterface[] {
    return [process.stdout, process.stderr];
}

// The children, the streams and the exit the ending uses, this process's own unless a test hands its own.
export interface ProcessEndingOptionsInterface {
    readonly children?: HeldChildrenInterface;
    readonly streams?: readonly ProcessEndingStreamInterface[];
    readonly exit?: ProcessExitType;
}

/*
 * Ends the process: stops the children it holds, flushes standard output and standard error, then exits through the
 * process in effect. Process.end calls this, and code reaches it there.
 */
export async function endProcess(exitCode: number, options: ProcessEndingOptionsInterface = {}): Promise<void> {
    (options.children ?? ProcessHeldChildren).stopAll();
    await Promise.all((options.streams ?? standardStreams()).map(flushed));
    if(options.exit !== undefined) {
        options.exit(exitCode);
        return;
    }
    exitProcessInEffect(exitCode);
}
