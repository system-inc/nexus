/*
 * How a program ends: it stops the children it started through Program that it holds, by the handles Program keeps,
 * flushes its standard output and standard error, and exits with the code given. So a test or a command that dies
 * leaves none of its children running, and a reader piping its output gets every byte it wrote.
 *
 * Program enters each child here as it starts one that ends with the program (endsWithProgram, which follows
 * holdsProcess unless given), and lets it go once it exits. A child started to outlive this program, through
 * startInBackground or with holdsProcess false alone, is never entered, so the ending never stops it. Nothing is ever
 * signalled but a child's own handle: stopping a child goes through the stop Program made for it, which sends its
 * signal only to the process that child's spawn started.
 *
 * The ending is what the bug boundary (ProgramBugBoundary.ts) and the stop signals (ProgramStopSignals.ts) call once
 * they decide the program is done; a program that returns on its own ends as Node ends it. A child that ends with the
 * program without holding this process open lets it end that way while the child runs, so the held children stop
 * such a child as the process exits, synchronously, by its own stop.
 */

// Dependencies - Nexus
import { currentClock } from '@nexus/source/time/Clock';

// What the ending is handed to stop one child: the stop Program made for it.
export type ProgramChildStopType = () => void;

// What ends this process with an exit code, Node's process.exit unless a test hands its own.
export type ProgramExitType = (exitCode: number) => void;

// A stream the ending flushes: a write of nothing whose callback runs once every write before it has gone out.
export interface ProgramEndingStreamInterface {
    readonly write: (chunk: string, callback: () => void) => unknown;
}

// The longest the ending waits for standard output and standard error to drain, so a reader that has stopped reading
// can't hold a dying program open forever.
const flushDeadlineInMilliseconds = 2_000;

// The running children a program holds, each by the stop Program made for it.
export interface HeldChildrenInterface {
    /*
     * Enters a child Program started, one that ends with the program, to be stopped when the program ends. One that
     * doesn't hold this process open, holdsProcess false, is also stopped as the process exits, since the process can
     * end without endProgram while it runs. Answers the release Program calls once the child exits, so a child that
     * ended is never stopped.
     */
    readonly hold: (stop: ProgramChildStopType, holdsProcess?: boolean) => () => void;
    // How many held children are running now.
    readonly count: () => number;
    // Stops every child held, each by its own stop, and answers how many it stopped.
    readonly stopAll: () => number;
    /*
     * Calls listener each time a child is entered, and answers a function that takes it back. The stop signals
     * (ProgramStopSignals.ts) listen here, so a command line answers them once it holds a child it has to stop.
     */
    readonly onHold: (listener: () => void) => () => void;
}

// The event the held children hear this process exit on, this process's own unless a test hands its own.
export interface ProgramExitEventsInterface {
    readonly once: (event: 'exit', listener: () => void) => unknown;
}

export interface HeldChildrenOptionsInterface {
    readonly exitEvents?: ProgramExitEventsInterface;
}

// A set of held children of its own: the program keeps one, ProgramHeldChildren, and a test makes another.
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

// The children this program holds, which Program enters each one in as it starts it.
export const ProgramHeldChildren = heldChildren();

// Settles once everything written to stream before it has gone out, or once the deadline passes.
function flushed(stream: ProgramEndingStreamInterface): Promise<void> {
    return new Promise(function(resolve) {
        const deadline = currentClock().schedule(resolve, flushDeadlineInMilliseconds);
        stream.write('', function() {
            deadline.cancel();
            resolve();
        });
    });
}

// The children, the streams and the exit the ending uses, this process's own unless a test hands its own.
export interface ProgramEndingOptionsInterface {
    readonly children?: HeldChildrenInterface;
    readonly streams?: readonly ProgramEndingStreamInterface[];
    readonly exit?: ProgramExitType;
}

// Ends this process: stops the children it holds, flushes standard output and standard error, then exits.
export async function endProgram(exitCode: number, options: ProgramEndingOptionsInterface = {}): Promise<void> {
    (options.children ?? ProgramHeldChildren).stopAll();
    await Promise.all((options.streams ?? [process.stdout, process.stderr]).map(flushed));
    if(options.exit !== undefined) {
        options.exit(exitCode);
        return;
    }
    process.exit(exitCode);
}
