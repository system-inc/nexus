/*
 * The machine's own process table, as `ps` and `lsof` list it, asked through the Program in effect and read by
 * Processes.ts's parsers: the Processes every Processes call asks in Node's environment.
 */

// Dependencies - Nexus
import { File } from '@nexus/source/file-system/File';
import type {
    ProcessesAdapterInterface,
    ProcessesFindResultType,
    ProcessesListResultType,
} from '@nexus/source/system/Processes';
import { namesUnixSocket, processesFromListing, processIdentifiersHoldingFiles } from '@nexus/source/system/Processes';
import { Program } from '@nexus/source/system/Program';

/*
 * The columns asked of ps, each named and with an empty header so no header line is written, the command last since
 * it alone holds spaces. `etime` rather than `lstart`, whose date is written in the machine's own words and zone.
 */
const listingColumns = 'pid=,ppid=,pgid=,rss=,etime=,command=';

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

// The machine's own process table, as ps and lsof list it: the one every Processes call asks outside every run of
// runWithProcesses.
export const ProcessesNativeAdapter: ProcessesAdapterInterface = {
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
