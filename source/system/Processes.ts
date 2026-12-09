/*
 * The processes running on this machine, as `ps` lists them: Processes. Callers read ps's columns by hand about six
 * times over, each with its own pattern, and twice handled by hand that `ps -p` exits 1 for a process that has ended.
 * Here ps is asked once, in one shape, on macOS and Linux alike, and each line is read into a process with its fields
 * named, or the listing is answered Unreadable rather than a line being skipped.
 *
 * It also answers which processes hold a listening TCP port or a Unix socket's path, as `lsof` lists them, ad hoc
 * wrappers of which each read lsof's columns their own way. What a process holds names a long-lived server in a way a
 * reused pid can't fake: a pid read from a file or a listing may name another process by the time it is read, and the
 * holder of a port is the server on it at the moment lsof looked.
 *
 * Nothing here signals anything. A process found here was not started by its finder, so it is no child to stop: the
 * house's rule is that only a process its own spawn started is signalled, through that spawn's handle, and a caller
 * that stops a server it found by what it holds says why in its own words.
 *
 * The process table is a capability. `Processes` is a door: each call asks currentProcesses(), the table
 * runWithProcesses handed the work, or the entered environment's (see environment/Environment.ts), SystemProcesses in
 * Node's, the machine's own as ps and lsof list it through the Program in effect, outside every run, so a test can run
 * its work against a process table of its own making.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { File } from '@nexus/source/file-system/File';
import { Program } from '@nexus/source/system/Program';

// One process, as ps lists it.
export interface RunningProcessInterface {
    readonly processIdentifier: number;
    // The process that started it, or 1 once that process has ended and the system took it over.
    readonly parentProcessIdentifier: number;
    readonly processGroupIdentifier: number;
    // The memory it holds in physical pages, as ps counts it in KiB.
    readonly residentMemoryInBytes: number;
    // How long it has run, to the second.
    readonly elapsedInSeconds: number;
    // Its command line, the program and its arguments joined by spaces as ps shows them; empty for a process that has
    // ended and not yet been waited for.
    readonly command: string;
}

/*
 * Why the processes couldn't be listed, as a closed set:
 * - ListingFailed: ps or lsof itself failed: not found, or it exited with a code it never exits with for a listing.
 * - Unreadable: ps or lsof wrote a line that isn't the shape asked for.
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

export interface ProcessesInterface {
    // Every process on the machine, as ps lists them for this user, which on macOS and Linux is all of them.
    readonly list: () => ProcessesListResultType;
    /*
     * The process with this id, or undefined when none is running. A number that isn't a positive whole number names no
     * one process, so it is the caller's defect and throws a RangeError.
     */
    readonly find: (processIdentifier: number) => ProcessesFindResultType;
    /*
     * The processes listening on this TCP port, on any address, as lsof sees them: every process for root, and this
     * user's own otherwise. Empty when nothing listens. A number that isn't a port, a whole number from 1 to 65535, is
     * the caller's defect and throws a RangeError.
     *
     * @example
     * const listening = Processes.listeningOnTcpPort(11434);
     */
    readonly listeningOnTcpPort: (port: number) => ProcessesListResultType;
    /*
     * The processes holding the Unix socket bound at this path, the server listening on it and any it handed it to. The
     * system names a socket by the path it was bound at, so a path that is a link is matched by what it points to as
     * well. Empty when nothing holds it.
     *
     * @example
     * const holding = Processes.holdingUnixSocket('/Users/me/.app/server.sock');
     */
    readonly holdingUnixSocket: (path: string) => ProcessesListResultType;
}

// The process ids an lsof listing names, or why it couldn't be read.
export type OpenFileHoldersResultType =
    { readonly outcome: 'Success'; readonly processIdentifiers: readonly number[] } | ProcessesFailureInterface;

/*
 * The columns asked of ps, each named and with an empty header so no header line is written, the command last since
 * it alone holds spaces. `etime` rather than `lstart`, whose date is written in the machine's own words and zone.
 */
const listingColumns = 'pid=,ppid=,pgid=,rss=,etime=,command=';

// Five numbers or times and then the command, which may be empty.
const listingLinePattern = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+)(?:\s(.*))?$/u;

// ps's elapsed time: `[[days-]hours:]minutes:seconds`.
const elapsedPattern = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/u;

// The seconds an elapsed time names, or undefined for text that isn't one.
function elapsedSeconds(text: string): number | undefined {
    const match = elapsedPattern.exec(text);
    if(match === null) {
        return undefined;
    }
    const [, days = '0', hours = '0', minutes = '0', seconds = '0'] = match;
    return ((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60 + Number(seconds);
}

// The failure for a line of a listing that isn't the shape asked for, naming the program that wrote it.
function unreadable(line: string, program: 'ps' | 'lsof' = 'ps'): ProcessesFailureInterface {
    return {
        outcome: 'Failure',
        failure: 'Unreadable',
        message: `cannot list the processes: ${program} wrote '${line}'`,
    };
}

/**
 * The processes a listing of `ps -o pid=,ppid=,pgid=,rss=,etime=,command=` names, one a line, or Unreadable for the
 * first line that isn't that shape.
 *
 * @example
 * const listed = processesFromListing(listing.standardOutput);
 */
export function processesFromListing(listing: string): ProcessesListResultType {
    const processes: RunningProcessInterface[] = [];
    for(const line of listing.split('\n')) {
        if(line.trim().length === 0) {
            continue;
        }
        const match = listingLinePattern.exec(line);
        if(match === null) {
            return unreadable(line);
        }
        const [
            ,
            processIdentifier,
            parentProcessIdentifier,
            processGroupIdentifier,
            residentKibibytes,
            elapsedText,
            command,
        ] = match;
        const elapsedInSeconds = elapsedText === undefined ? undefined : elapsedSeconds(elapsedText);
        if(elapsedInSeconds === undefined) {
            return unreadable(line);
        }
        processes.push({
            processIdentifier: Number(processIdentifier),
            parentProcessIdentifier: Number(parentProcessIdentifier),
            processGroupIdentifier: Number(processGroupIdentifier),
            residentMemoryInBytes: Number(residentKibibytes) * 1024,
            elapsedInSeconds,
            command: command?.trimEnd() ?? '',
        });
    }
    return { outcome: 'Success', processes };
}

// Asks ps for the columns, of every process or of one, and reads what it wrote.
function listProcesses(selection: readonly string[]): ProcessesListResultType {
    const listing = Program.run('ps', [...selection, '-ww', '-o', listingColumns], {
        // ps writes its numbers and messages in the machine's language unless told otherwise.
        environmentChanges: { LC_ALL: 'C' },
        // One line a process, so no bound is needed beyond the machine's own.
        maximumOutputBytes: Number.POSITIVE_INFINITY,
        // ps exits 1 when a process asked for by id isn't running, and writes nothing then.
        acceptedExitCodes: selection.includes('-p') ? [0, 1] : [0],
    });
    if(listing.outcome === 'Failure') {
        return {
            outcome: 'Failure',
            failure: 'ListingFailed',
            message: `cannot list the processes: ${listing.message}`,
        };
    }
    return processesFromListing(listing.standardOutput);
}

// A process's line in lsof's field output: `p` and its id.
const processFieldPattern = /^p(\d+)$/u;

/**
 * The processes an `lsof -F pn` listing names as holding a file whose name holds accepts, each once and in the order
 * listed, or Unreadable for the first line that isn't one of lsof's fields. lsof writes a field a line, its kind the
 * first character: `p` and an id opens a process, and the fields after it, up to the next `p`, are that process's
 * files, each named by its `n`. A kind other than those two, as the `f` lsof always adds, is let go.
 *
 * @example
 * const holders = processIdentifiersHoldingFiles(listing.standardOutput, (name) => name === socketPath);
 */
export function processIdentifiersHoldingFiles(
    fields: string,
    holds: (name: string) => boolean,
): OpenFileHoldersResultType {
    const processIdentifiers: number[] = [];
    let current: number | undefined;
    for(const line of fields.split('\n')) {
        if(line.length === 0) {
            continue;
        }
        if(line.startsWith('p')) {
            const match = processFieldPattern.exec(line);
            if(match === null) {
                return unreadable(line, 'lsof');
            }
            current = Number(match[1]);
            continue;
        }
        // Every field names a kind by a letter, and a file belongs to the process opened before it.
        if(!/^[A-Za-z]/u.test(line) || current === undefined) {
            return unreadable(line, 'lsof');
        }
        if(line.startsWith('n') && holds(line.slice(1)) && !processIdentifiers.includes(current)) {
            processIdentifiers.push(current);
        }
    }
    return { outcome: 'Success', processIdentifiers };
}

/**
 * Whether lsof's name for a Unix socket is the socket bound at path. macOS names it by the path alone; Linux adds the
 * socket's kind and state after a space, as `/run/app.sock type=STREAM (LISTEN)`.
 *
 * @example
 * namesUnixSocket('/run/app.sock type=STREAM', '/run/app.sock'); // true
 */
export function namesUnixSocket(name: string, path: string): boolean {
    return name === path || name.startsWith(`${path} `);
}

// The processes, as ps lists them, with these ids. One that ended since it was named is left out, as it holds nothing.
function processesWithIdentifiers(processIdentifiers: readonly number[]): ProcessesListResultType {
    if(processIdentifiers.length === 0) {
        return { outcome: 'Success', processes: [] };
    }
    return listProcesses(['-p', processIdentifiers.join(',')]);
}

// Asks lsof for the files its selection names, by process and name, and answers the processes holding one holds accepts.
function openFileHolders(selection: readonly string[], holds: (name: string) => boolean): ProcessesListResultType {
    // -n and -P keep addresses and ports as numbers, so no name is looked up; -w leaves out warnings about filesystems
    // it can't read, which say nothing about the files asked for.
    const listing = Program.run('lsof', ['-n', '-P', '-w', ...selection, '-F', 'pn'], {
        environmentChanges: { LC_ALL: 'C' },
        // One line a field, so no bound is needed beyond the machine's own.
        maximumOutputBytes: Number.POSITIVE_INFINITY,
        // lsof exits 1 when nothing matches its selection, and writes nothing then.
        acceptedExitCodes: [0, 1],
    });
    if(listing.outcome === 'Failure') {
        return {
            outcome: 'Failure',
            failure: 'ListingFailed',
            message: `cannot list the processes: ${listing.message}`,
        };
    }
    const held = processIdentifiersHoldingFiles(listing.standardOutput, holds);
    if(held.outcome === 'Failure') {
        return held;
    }
    return processesWithIdentifiers(held.processIdentifiers);
}

// The machine's own process table, as ps and lsof list it: the one every door asks outside every run of
// runWithProcesses.
export const SystemProcesses: ProcessesInterface = {
    list: function(): ProcessesListResultType {
        return listProcesses(['-A']);
    },
    find: function(processIdentifier: number): ProcessesFindResultType {
        if(!Number.isSafeInteger(processIdentifier) || processIdentifier < 1) {
            throw new RangeError(
                `a process id is a positive whole number, so ${String(processIdentifier)} names no one process`,
            );
        }
        const listed = listProcesses(['-p', String(processIdentifier)]);
        if(listed.outcome === 'Failure') {
            return listed;
        }
        return {
            outcome: 'Success',
            process: listed.processes.find(function(entry) {
                return entry.processIdentifier === processIdentifier;
            }),
        };
    },
    listeningOnTcpPort: function(port: number): ProcessesListResultType {
        if(!Number.isSafeInteger(port) || port < 1 || port > 65535) {
            throw new RangeError(`a TCP port is a whole number from 1 to 65535, so ${String(port)} names none`);
        }
        // The selection is every listening socket on the port, so each file lsof names is one.
        return openFileHolders([`-iTCP:${port}`, '-sTCP:LISTEN'], function() {
            return true;
        });
    },
    holdingUnixSocket: function(path: string): ProcessesListResultType {
        // A path that resolves nowhere is matched as given: a server can hold a socket whose file was removed.
        const resolved = File.realPath(path);
        const paths = resolved.outcome === 'Success' ? [path, resolved.realPath] : [path];
        return openFileHolders(['-U'], function(name) {
            return paths.some(function(candidate) {
                return namesUnixSocket(name, candidate);
            });
        });
    },
};

const processTables = defineCapability<ProcessesInterface>(
    'Processes',
    function(environment) {
        return environment.processes;
    },
    // The native default stays until every entry enters an environment (#4pqzaac).
    function() {
        return SystemProcesses;
    },
);

// The process table this work was handed, the innermost when runs are nested, or the entered environment's outside
// every run.
export function currentProcesses(): ProcessesInterface {
    return processTables.current();
}

// Runs work, and everything it awaits or schedules, against processes, answering what work answers.
export function runWithProcesses<Result>(processes: ProcessesInterface, work: () => Result): Result {
    return runWithEnvironment({ processes }, work);
}

// The door: each call goes to the process table in effect.
export const Processes: ProcessesInterface = {
    list: function() {
        return currentProcesses().list();
    },
    find: function(processIdentifier) {
        return currentProcesses().find(processIdentifier);
    },
    listeningOnTcpPort: function(port) {
        return currentProcesses().listeningOnTcpPort(port);
    },
    holdingUnixSocket: function(path) {
        return currentProcesses().holdingUnixSocket(path);
    },
};
