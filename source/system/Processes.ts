/*
 * The processes running on this machine, as `ps` lists them: Processes. Callers read ps's columns by hand about six
 * times over, each with its own pattern, and twice handled by hand that `ps -p` exits 1 for a process that has ended.
 * Here ps is asked once, in one shape, on macOS and Linux alike, and each line is read into a process with its fields
 * named, or the listing is answered Unreadable rather than a line being skipped.
 *
 * Nothing here signals anything. A process found here was not started by its finder, so it is no child to stop: the
 * house's rule is that only a process its own spawn started is signalled, through that spawn's handle.
 */

// Dependencies - Nexus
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
 * - ListingFailed: ps itself failed: not found, or it exited with a code other than zero.
 * - Unreadable: ps wrote a line that isn't the shape asked for.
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
}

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

// The failure for a line of the listing that isn't the shape asked for.
function unreadable(line: string): ProcessesFailureInterface {
    return {
        outcome: 'Failure',
        failure: 'Unreadable',
        message: `cannot list the processes: ps wrote '${line}'`,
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
            elapsed,
            command,
        ] = match;
        const elapsedInSeconds = elapsed === undefined ? undefined : elapsedSeconds(elapsed);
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

export const Processes: ProcessesInterface = {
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
};
