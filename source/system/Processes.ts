/*
 * The processes running on this machine: Processes. Callers read ps's columns by hand about six times over, each with
 * its own pattern, and twice handled by hand that `ps -p` exits 1 for a process that has ended. Here the listing is
 * asked once, in one shape, and each process comes with its fields named, or the listing is answered Unreadable rather
 * than a process being skipped.
 *
 * It also answers which processes hold a listening TCP port or a Unix socket's path, ad hoc wrappers of lsof having
 * each read its columns their own way. What a process holds names a long-lived server in a way a reused pid can't
 * fake: a pid read from a file or a listing may name another process by the time it is read, and the holder of a port
 * is the server on it at the moment the world looked.
 *
 * Nothing here signals anything. A process found here was not started by its finder, so it is no child to stop: the
 * house's rule is that only a process its own spawn started is signalled, through that spawn's handle, and a caller
 * that stops a server it found by what it holds says why in its own words.
 *
 * The process table is a capability. A world gives two listings, through ProcessesAdapterInterface: the processes, all
 * or by id, and the ids of the processes holding a socket, each as data, so a world without ps never imitates its
 * text. Everything else is built here once, over the adapter in effect, the same in every world: the refusals, finding
 * one process, a socket's holders listed as processes, a Unix socket's path matched by what a link points to as well,
 * and the words a failure is said in. Each call asks currentProcesses(), the table runWithProcesses handed the work, or
 * the entered environment's (see environment/Environment.ts), ProcessesNativeAdapter (processes/ProcessesNativeAdapter.ts)
 * in Node's, the machine's own as ps and lsof list it, outside every run, so a test can run its work against a process
 * table of its own making.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { File } from '@nexus/source/file-system/File';

// One process, as the world lists it.
export interface RunningProcessInterface {
    readonly processIdentifier: number;
    // The process that started it, or 1 once that process has ended and the system took it over.
    readonly parentProcessIdentifier: number;
    readonly processGroupIdentifier: number;
    // The memory it holds in physical pages.
    readonly residentMemoryInBytes: number;
    // How long it has run, to the second.
    readonly elapsedInSeconds: number;
    // Its command line, the program and its arguments joined by spaces; empty for a process that has ended and not yet
    // been waited for.
    readonly command: string;
}

/*
 * Why the processes couldn't be listed, as a closed set:
 * - ListingFailed: the world's listing itself failed, as ps or lsof not found, or exiting with a code it never exits
 *   with for a listing.
 * - Unreadable: the world's listing wasn't the shape asked for, as a line of ps's that isn't a process.
 */
export type ProcessesFailureKindType = 'ListingFailed' | 'Unreadable';

export interface ProcessesFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: ProcessesFailureKindType;
    // "cannot list the processes: ps exited with code 1: ...".
    readonly message: string;
}

export type ProcessesListResultType =
    { readonly outcome: 'Success'; readonly processes: readonly RunningProcessInterface[] } | ProcessesFailureInterface;

// The process asked for, or undefined when none by that id is running.
export type ProcessesFindResultType =
    { readonly outcome: 'Success'; readonly process: RunningProcessInterface | undefined } | ProcessesFailureInterface;

// Why a world's listing failed: the kind, and the reason in the world's own words, which Processes says after "cannot
// list the processes: ".
export interface ProcessesAdapterFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: ProcessesFailureKindType;
    // "ps exited with code 1: ...", "lsof wrote 'pabc'".
    readonly reason: string;
}

export type ProcessesAdapterListingType =
    | { readonly outcome: 'Success'; readonly processes: readonly RunningProcessInterface[] }
    | ProcessesAdapterFailureInterface;

export type ProcessesAdapterHoldersType =
    { readonly outcome: 'Success'; readonly processIdentifiers: readonly number[] } | ProcessesAdapterFailureInterface;

// A socket a world is asked the holders of: a TCP port listened on, on any address, or a Unix socket bound at any of
// these paths.
export type ProcessesSocketType =
    { readonly tcpListeningPort: number } | { readonly unixSocketPaths: readonly string[] };

/*
 * What a world gives Processes: two listings, each answered as data, or why the world couldn't list. Processes checks
 * every argument before it asks, so each primitive is handed only what names something.
 */
export interface ProcessesAdapterInterface {
    /*
     * Every process the world can list, which on macOS and Linux is all of them, with 'All', or the processes with these
     * ids, at least one, each a whole number above zero. An id no process has is left out. Processes keeps only the ids
     * it asked for, so a world may answer its whole table either way.
     */
    readonly listProcesses: (selection: readonly number[] | 'All') => ProcessesAdapterListingType;
    /*
     * The ids of the processes holding the socket, each once, in the order the world names them, and none when nothing
     * holds it: for a TCP port, the processes listening on it, every process's for root and this user's own otherwise;
     * for a Unix socket, the server listening on it and any it handed it to.
     */
    readonly socketHolders: (socket: ProcessesSocketType) => ProcessesAdapterHoldersType;
}

const processTables = defineCapability<ProcessesAdapterInterface>('Processes', function(environment) {
    return environment.processes;
});

// The process table this work was handed, the innermost when runs are nested, or the entered environment's outside
// every run.
export function currentProcesses(): ProcessesAdapterInterface {
    return processTables.currentAdapter();
}

// Runs work, and everything it awaits or schedules, against processes, answering what work answers.
export function runWithProcesses<Result>(processes: ProcessesAdapterInterface, work: () => Result): Result {
    return runWithEnvironment({ processes }, work);
}

// A world's failure in Processes' words.
function processesFailure(failed: ProcessesAdapterFailureInterface): ProcessesFailureInterface {
    return { outcome: 'Failure', failure: failed.failure, message: `cannot list the processes: ${failed.reason}` };
}

// The processes the table in effect lists for selection, only those asked for when it names ids.
function listedProcesses(selection: readonly number[] | 'All'): ProcessesListResultType {
    const listing = currentProcesses().listProcesses(selection);
    if(listing.outcome === 'Failure') {
        return processesFailure(listing);
    }
    if(selection === 'All') {
        return { outcome: 'Success', processes: listing.processes };
    }
    return {
        outcome: 'Success',
        processes: listing.processes.filter(function(entry) {
            return selection.includes(entry.processIdentifier);
        }),
    };
}

// The processes holding socket, as the table in effect lists them. One that ended since it was named is left out, as
// it holds nothing.
function processesHolding(socket: ProcessesSocketType): ProcessesListResultType {
    const holders = currentProcesses().socketHolders(socket);
    if(holders.outcome === 'Failure') {
        return processesFailure(holders);
    }
    if(holders.processIdentifiers.length === 0) {
        return { outcome: 'Success', processes: [] };
    }
    return listedProcesses(holders.processIdentifiers);
}

// Processes as callers reach it: each call built over the process table in effect.
export interface ProcessesInterface {
    // Every process on the machine, as the world lists them for this user, which on macOS and Linux is all of them.
    readonly list: () => ProcessesListResultType;
    /*
     * The process with this id, or undefined when none is running. A number that isn't a positive whole number names no
     * one process, so it is the caller's defect and throws a RangeError.
     */
    readonly find: (processIdentifier: number) => ProcessesFindResultType;
    /*
     * The processes listening on this TCP port, on any address: every process for root, and this user's own otherwise.
     * Empty when nothing listens. A number that isn't a port, a whole number from 1 to 65535, is the caller's defect
     * and throws a RangeError.
     *
     * @example
     * const listening = Processes.listeningOnTcpPort(11434);
     */
    readonly listeningOnTcpPort: (port: number) => ProcessesListResultType;
    /*
     * The processes holding the Unix socket bound at this path, the server listening on it and any it handed it to. The
     * system names a socket by the path it was bound at, so a path that is a link is matched by what it points to as
     * well, through the File in effect. Empty when nothing holds it.
     *
     * @example
     * const holding = Processes.holdingUnixSocket('/Users/me/.app/server.sock');
     */
    readonly holdingUnixSocket: (path: string) => ProcessesListResultType;
}

// Processes as callers reach it: each call built over the process table in effect.
export const Processes: ProcessesInterface = {
    list: function() {
        return listedProcesses('All');
    },
    find: function(processIdentifier) {
        if(!Number.isSafeInteger(processIdentifier) || processIdentifier < 1) {
            throw new RangeError(
                `a process id is a positive whole number, so ${String(processIdentifier)} names no one process`,
            );
        }
        const listed = listedProcesses([processIdentifier]);
        if(listed.outcome === 'Failure') {
            return listed;
        }
        return { outcome: 'Success', process: listed.processes[0] };
    },
    listeningOnTcpPort: function(port) {
        if(!Number.isSafeInteger(port) || port < 1 || port > 65535) {
            throw new RangeError(`a TCP port is a whole number from 1 to 65535, so ${String(port)} names none`);
        }
        return processesHolding({ tcpListeningPort: port });
    },
    holdingUnixSocket: function(path) {
        // A path that resolves nowhere is matched as given: a server can hold a socket whose file was removed.
        const resolved = File.realPath(path);
        return processesHolding({
            unixSocketPaths: resolved.outcome === 'Success' ? [path, resolved.realPath] : [path],
        });
    },
};
