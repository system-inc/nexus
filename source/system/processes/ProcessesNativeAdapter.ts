/*
 * The machine's own process table, as `ps` and `lsof` list it on macOS and Linux, asked through the Program in effect
 * and read here into data: the Processes every Processes call asks in Node's environment. The tools' columns, flags,
 * exit codes and the way each writes a socket's name are theirs, not every world's, so they are read here and nowhere
 * else, and the Processes object (Processes.ts) builds the rest over the two listings.
 */

// Dependencies - Nexus
import type {
    ProcessesAdapterFailureInterface,
    ProcessesAdapterHoldersType,
    ProcessesAdapterInterface,
    ProcessesAdapterListingType,
    RunningProcessInterface,
} from '@nexus/source/system/Processes';
import { Program } from '@nexus/source/system/Program';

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
function unreadable(line: string, program: 'ps' | 'lsof' = 'ps'): ProcessesAdapterFailureInterface {
    return { outcome: 'Failure', failure: 'Unreadable', reason: `${program} wrote '${line}'` };
}

/**
 * The processes a listing of `ps -o pid=,ppid=,pgid=,rss=,etime=,command=` names, one a line, or Unreadable for the
 * first line that isn't that shape.
 *
 * @example
 * const listed = processesFromListing(listing.standardOutput);
 */
export function processesFromListing(listing: string): ProcessesAdapterListingType {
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
            // ps counts the resident memory in KiB.
            residentMemoryInBytes: Number(residentKibibytes) * 1024,
            elapsedInSeconds,
            command: command?.trimEnd() ?? '',
        });
    }
    return { outcome: 'Success', processes };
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
): ProcessesAdapterHoldersType {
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

/*
 * The columns asked of ps, each named and with an empty header so no header line is written, the command last since
 * it alone holds spaces. `etime` rather than `lstart`, whose date is written in the machine's own words and zone.
 */
const listingColumns = 'pid=,ppid=,pgid=,rss=,etime=,command=';

// Asks ps for the columns, of every process or of some, and reads what it wrote.
function psListing(selection: readonly string[]): ProcessesAdapterListingType {
    const listing = Program.run('ps', [...selection, '-ww', '-o', listingColumns], {
        // ps writes its numbers and messages in the machine's language unless told otherwise.
        environmentChanges: { LC_ALL: 'C' },
        // One line a process, so no bound is needed beyond the machine's own.
        maximumOutputBytes: Number.POSITIVE_INFINITY,
        // ps exits 1 when no process asked for by id is running, and writes nothing then.
        acceptedExitCodes: selection.includes('-p') ? [0, 1] : [0],
    });
    if(listing.outcome === 'Failure') {
        return { outcome: 'Failure', failure: 'ListingFailed', reason: listing.message };
    }
    return processesFromListing(listing.standardOutput);
}

// Asks lsof for the files its selection names, by process and name, and answers the processes holding one holds accepts.
function lsofHolders(selection: readonly string[], holds: (name: string) => boolean): ProcessesAdapterHoldersType {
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
        return { outcome: 'Failure', failure: 'ListingFailed', reason: listing.message };
    }
    return processIdentifiersHoldingFiles(listing.standardOutput, holds);
}

// The machine's own process table, as ps and lsof list it: the one every Processes call asks outside every run of
// runWithProcesses.
export const ProcessesNativeAdapter: ProcessesAdapterInterface = {
    listProcesses: function(selection) {
        return psListing(selection === 'All' ? ['-A'] : ['-p', selection.join(',')]);
    },
    socketHolders: function(socket) {
        if('tcpListeningPort' in socket) {
            // The selection is every listening socket on the port, so each file lsof names is one.
            return lsofHolders([`-iTCP:${socket.tcpListeningPort}`, '-sTCP:LISTEN'], function() {
                return true;
            });
        }
        return lsofHolders(['-U'], function(name) {
            return socket.unixSocketPaths.some(function(path) {
                return namesUnixSocket(name, path);
            });
        });
    },
};
