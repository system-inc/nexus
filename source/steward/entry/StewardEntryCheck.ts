/*
 * Holds a repository's own `./steward` to the entry the contract names (contract/Commands.md, The entry): it is there
 * and executable at the root, it runs, it hands every argument through as given, it hands the exit code and both
 * streams through unchanged, and it writes nothing in the tree. Each claim is proven by running the real entry from the
 * root as a runner does, `./steward <command> ...`, spawned directly with no shell between, its `TMPDIR` a scratch
 * directory this makes outside the tree and removes, and each run held to a bound.
 *
 * A repository's test calls checkStewardEntry with its root and asserts the answer is empty:
 * `Assert.equal(await checkStewardEntry(root), [])`. Problems are answered rather than thrown, so a failing assertion
 * shows each one, and a test can say which check found a fault without matching an error's text.
 */

// Dependencies - Nexus
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { readLog } from '@nexus/source/steward/report/StewardReportReader';
import { processEnvironmentVariables } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import type { ProgramChildExitInterface } from '@nexus/source/system/ProgramTypes';
import { currentClock } from '@nexus/source/time/Clock';

// Which of the entry's promises a problem says it broke.
export type StewardEntryCheckType =
    'Present' | 'Executable' | 'Help' | 'UnknownCommand' | 'Explain' | 'Arguments' | 'Tree';

export interface StewardEntryProblemInterface {
    readonly check: StewardEntryCheckType;
    // What was found, in words, naming the run and what it did.
    readonly message: string;
}

export interface StewardEntryCheckOptionsInterface {
    // The longest one run of the entry may take, building included, before it is stopped. Absent is two minutes.
    readonly runBoundMilliseconds?: number;
    // Where the check makes its scratch, which each run's `TMPDIR` names; it must lie outside the tree. Absent is the
    // system's temporary directory.
    readonly temporaryDirectory?: string;
    /*
     * Paths relative to the root, with forward slashes, whose whole subtree the tree's snapshot passes over, as a
     * repository may pass `node_modules` when its tree holds one too large to walk twice. Absent passes over only
     * `.git`, which is passed over at every depth whatever is given, since it is git's and not the tree's.
     */
    readonly skipPaths?: readonly string[];
}

// The word no steward holds, so the entry must hand back the steward's refusal of it.
const unknownWord = 'steward-entry-check-unknown';

// A flag no steward takes, holding spaces and both quotes, so an entry that splits or requotes its arguments hands the
// steward something else, and the steward's refusal names that instead. It holds no `=`, since a steward names only
// the part of a flag before its value.
const quotedFlag = `--steward-entry-check "double" 'single' spaced`;

const defaultRunBoundMilliseconds = 120_000;

// How long to wait for output a program the entry started holds open after the entry itself has exited.
const heldOutputBoundMilliseconds = 2_000;

// How many changed paths a Tree problem names before it counts the rest.
const namedPathsBound = 20;

// How much of what a run printed a problem quotes.
const quotedTextBound = 300;

// How one run of the entry ended: with an exit and what it printed, or not at all, saying why.
type EntryRunType =
    | {
          readonly outcome: 'Ended';
          readonly exit: ProgramChildExitInterface;
          readonly standardOutput: Uint8Array;
          readonly standardError: string;
      }
    | { readonly outcome: 'NotEnded'; readonly saying: string };

// What the snapshot holds for one path: its kind, size and modification time, or why it couldn't be read.
type TreeSnapshotType = ReadonlyMap<string, string>;

// The entry's command line as a person would type it, each argument that needs it quoted as JSON quotes it.
function commandLine(entryArguments: readonly string[]): string {
    return ['./steward', ...entryArguments]
        .map(function(argument) {
            return /^[A-Za-z0-9._/:=-]+$/u.test(argument) ? argument : encodeJson(argument);
        })
        .join(' ');
}

// The start of what a run printed, quoted, so a problem shows what came back without holding all of it.
function quoted(text: string): string {
    if(text.length === 0) {
        return 'nothing';
    }
    return encodeJson(text.length > quotedTextBound ? `${text.slice(0, quotedTextBound)}...` : text);
}

// How a run exited, in words.
function exitSaid(exit: ProgramChildExitInterface): string {
    return exit.exitCode === null ? `was ended by ${String(exit.signal)}` : `exited ${String(exit.exitCode)}`;
}

// This process's variables with every STEWARD_ one left out, so a check run inside a steward's own run judges the
// entry as a person asking by hand, and `TMPDIR` naming the check's scratch.
function entryEnvironment(scratch: string): Record<string, string> {
    const environment: Record<string, string> = {};
    for(const [variable, value] of Object.entries(processEnvironmentVariables())) {
        if(value !== undefined && !variable.startsWith('STEWARD_')) {
            environment[variable] = value;
        }
    }
    environment.TMPDIR = scratch;
    return environment;
}

// Runs `./steward` with the arguments from the root, its input empty, and stops it by the pid its own spawn returned
// once the bound passes, with `SIGKILL`, so an entry that ignores a gentler signal still ends within the bound.
async function runEntry(
    root: string,
    scratch: string,
    entryArguments: readonly string[],
    runBoundMilliseconds: number,
): Promise<EntryRunType> {
    const stop = new AbortController();
    let boundPassed = false;
    const timer = currentClock().schedule(function() {
        boundPassed = true;
        stop.abort();
    }, runBoundMilliseconds);
    try {
        const end = await Program.runForBytesAsynchronously('./steward', entryArguments, {
            environment: entryEnvironment(scratch),
            directory: root,
            input: { bytes: new Uint8Array(0) },
            maximumOutputBytes: Infinity,
            stop: stop.signal,
            stopping: { signal: 'SIGKILL' },
            outputCloseTimeoutInMilliseconds: heldOutputBoundMilliseconds,
        });
        if(end.outcome === 'Failure' && end.processIdentifier === undefined) {
            return { outcome: 'NotEnded', saying: `${commandLine(entryArguments)} couldn't start: ${end.message}` };
        }
        if(boundPassed) {
            return {
                outcome: 'NotEnded',
                saying: `${commandLine(entryArguments)} didn't end within ${String(runBoundMilliseconds / 1000)} seconds, and was stopped`,
            };
        }
        return {
            outcome: 'Ended',
            exit: { exitCode: end.exitCode ?? null, signal: end.outcome === 'Failure' ? (end.signal ?? null) : null },
            standardOutput: end.standardOutput,
            standardError: end.standardError,
        };
    }
    catch(error) {
        rethrowIfBug(error);
        return {
            outcome: 'NotEnded',
            saying: `${commandLine(entryArguments)} couldn't start: ${error instanceof Error ? error.message : String(error)}`,
        };
    }
    finally {
        timer.cancel();
    }
}

// Every path under root, the root itself as `.`, so a file made and removed again still shows in its directory's time.
// `.git` is passed over at every depth, and each path skipped with all below it. Links are not followed, so a link is
// judged as itself.
function snapshotTree(root: string, skipPaths: readonly string[]): TreeSnapshotType {
    const skipped = new Set(skipPaths);
    const snapshot = new Map<string, string>();
    const waiting = ['.'];
    for(let relative = waiting.pop(); relative !== undefined; relative = waiting.pop()) {
        const path = relative === '.' ? root : Path.join(root, ...relative.split('/'));
        const status = File.status(path, { followSymbolicLinks: false });
        if(status.outcome === 'Failure') {
            snapshot.set(relative, `unreadable ${status.failure}`);
            continue;
        }
        if(status.type !== 'Directory') {
            snapshot.set(
                relative,
                `${status.type} of ${String(status.sizeInBytes)} bytes modified at ${String(status.modifiedAtInMilliseconds)}`,
            );
            continue;
        }
        const listed = Directory.list(path);
        if(listed.outcome === 'Failure') {
            snapshot.set(relative, `unlistable ${listed.failure}`);
            continue;
        }
        snapshot.set(relative, `Directory modified at ${String(status.modifiedAtInMilliseconds)}`);
        for(const entry of listed.entries) {
            const entryRelative = relative === '.' ? entry.name : `${relative}/${entry.name}`;
            if(entry.name !== '.git' && !skipped.has(entryRelative)) {
                waiting.push(entryRelative);
            }
        }
    }
    return snapshot;
}

// The paths added, removed or changed between two snapshots, each in words, in path order.
function treeChanges(before: TreeSnapshotType, after: TreeSnapshotType): string[] {
    const paths = [...new Set([...before.keys(), ...after.keys()])].sort();
    const changes: string[] = [];
    for(const path of paths) {
        const was = before.get(path);
        const is = after.get(path);
        if(was === undefined) {
            changes.push(`added ${path}`);
        }
        else if(is === undefined) {
            changes.push(`removed ${path}`);
        }
        else if(was !== is) {
            changes.push(`changed ${path}`);
        }
    }
    return changes;
}

// `./steward --help` exits 0 and says something on standard output.
function checkHelp(run: EntryRunType): StewardEntryProblemInterface[] {
    const line = commandLine(['--help']);
    if(run.outcome === 'NotEnded') {
        return [{ check: 'Help', message: run.saying }];
    }
    const problems: StewardEntryProblemInterface[] = [];
    if(run.exit.exitCode !== 0) {
        problems.push({
            check: 'Help',
            message: `${line} ${exitSaid(run.exit)}, where help exits 0; standard error said ${quoted(run.standardError)}`,
        });
    }
    if(run.standardOutput.length === 0) {
        problems.push({ check: 'Help', message: `${line} printed nothing on standard output` });
    }
    return problems;
}

// A command the steward doesn't hold is refused with 2, not collapsed to another failing exit, and standard error
// names it.
function checkUnknownCommand(run: EntryRunType): StewardEntryProblemInterface[] {
    const line = commandLine([unknownWord, '--report', 'Log']);
    if(run.outcome === 'NotEnded') {
        return [{ check: 'UnknownCommand', message: run.saying }];
    }
    const problems: StewardEntryProblemInterface[] = [];
    if(run.exit.exitCode !== 2) {
        problems.push({
            check: 'UnknownCommand',
            message: `${line} ${exitSaid(run.exit)}, where the steward refuses an unknown command with 2`,
        });
    }
    if(!run.standardError.includes(unknownWord)) {
        problems.push({
            check: 'UnknownCommand',
            message: `${line} didn't name ${unknownWord} on standard error, which said ${quoted(run.standardError)}`,
        });
    }
    return problems;
}

// `./steward explain --report Log` exits 0, and its standard output holds a framed report that reads as Passed.
function checkExplain(run: EntryRunType): StewardEntryProblemInterface[] {
    const line = commandLine(['explain', '--report', 'Log']);
    if(run.outcome === 'NotEnded') {
        return [{ check: 'Explain', message: run.saying }];
    }
    const problems: StewardEntryProblemInterface[] = [];
    if(run.exit.exitCode !== 0) {
        problems.push({
            check: 'Explain',
            message: `${line} ${exitSaid(run.exit)}, where explain exits 0; standard error said ${quoted(run.standardError)}`,
        });
    }
    const read = readLog(run.standardOutput, run.exit.exitCode === null ? {} : { exit: run.exit.exitCode });
    if(read.answer === 'Refused') {
        problems.push({
            check: 'Explain',
            message: `${line} printed no report that reads on standard output: ${read.refusal.message}`,
        });
    }
    else if(read.outcome !== 'Passed') {
        problems.push({
            check: 'Explain',
            message: `${line} printed a report that reads as ${read.outcome}, not Passed`,
        });
    }
    return problems;
}

// A flag holding spaces and quotes reaches the steward whole: it is refused with 2, and standard error names all of
// it, as given or quoted as JSON quotes it.
function checkArguments(run: EntryRunType): StewardEntryProblemInterface[] {
    const line = commandLine(['explain', '--report', 'Log', quotedFlag]);
    if(run.outcome === 'NotEnded') {
        return [{ check: 'Arguments', message: run.saying }];
    }
    const problems: StewardEntryProblemInterface[] = [];
    if(run.exit.exitCode !== 2) {
        problems.push({
            check: 'Arguments',
            message: `${line} ${exitSaid(run.exit)}, where the steward refuses a flag it doesn't take with 2`,
        });
    }
    if(!run.standardError.includes(quotedFlag) && !run.standardError.includes(encodeJson(quotedFlag))) {
        problems.push({
            check: 'Arguments',
            message: `${line} didn't name the flag whole on standard error, so the entry changed it on the way; standard error said ${quoted(run.standardError)}`,
        });
    }
    return problems;
}

// Checks the entry at root, answering every problem found, none when it holds. Runs never overlap, and the tree is
// compared before the first and after the last.
export async function checkStewardEntry(
    root: string,
    options: StewardEntryCheckOptionsInterface = {},
): Promise<readonly StewardEntryProblemInterface[]> {
    const entry = Path.join(root, 'steward');
    const status = File.status(entry);
    if(status.outcome === 'Failure') {
        return [{ check: 'Present', message: `there is no steward at the root to run: ${status.message}` }];
    }
    if(status.type !== 'File') {
        return [{ check: 'Present', message: `the steward at the root is a ${status.type}, where a file runs` }];
    }
    if((status.permissions & 0o111) === 0) {
        return [
            {
                check: 'Executable',
                message: `the steward at the root isn't executable (its mode is ${status.permissions.toString(8)}), so ./steward can't run`,
            },
        ];
    }

    // A bare prefix places the scratch under the system's temporary directory, by its real path.
    const created = Directory.createTemporary(
        options.temporaryDirectory === undefined
            ? 'steward-entry-check-'
            : Path.join(options.temporaryDirectory, 'steward-entry-check-'),
    );
    if(created.outcome === 'Failure') {
        throw new Error(`the check couldn't make its scratch: ${created.message}`);
    }
    try {
        const runBoundMilliseconds = options.runBoundMilliseconds ?? defaultRunBoundMilliseconds;
        const skipPaths = options.skipPaths ?? [];
        // A root that is a link is snapshotted as the directory it points to, since the snapshot judges a link as
        // itself and would see nothing written inside it. One that can't be resolved is snapshotted as given.
        const resolved = File.realPath(root);
        const treeRoot = resolved.outcome === 'Success' ? resolved.realPath : root;
        const before = snapshotTree(treeRoot, skipPaths);
        const run = function(entryArguments: readonly string[]): Promise<EntryRunType> {
            return runEntry(root, created.path, entryArguments, runBoundMilliseconds);
        };
        const problems = [
            ...checkHelp(await run(['--help'])),
            ...checkUnknownCommand(await run([unknownWord, '--report', 'Log'])),
            ...checkExplain(await run(['explain', '--report', 'Log'])),
            ...checkArguments(await run(['explain', '--report', 'Log', quotedFlag])),
        ];
        const changes = treeChanges(before, snapshotTree(treeRoot, skipPaths));
        if(changes.length > 0) {
            const named = changes.slice(0, namedPathsBound).join(', ');
            const more =
                changes.length > namedPathsBound ? `, and ${String(changes.length - namedPathsBound)} more` : '';
            problems.push({ check: 'Tree', message: `the runs changed the tree: ${named}${more}` });
        }
        return problems;
    }
    finally {
        const removed = Directory.remove(created.path);
        if(removed.outcome === 'Failure') {
            // The scratch sits under the temporary directory, which the system clears, and the check's report is
            // about the entry, so a scratch left behind is no problem of the entry's to report.
        }
    }
}
