// The seal on a test file: what the process held when the file began, and what the file left behind when it ended. A
// file leaks when it ends holding a timer, socket, child or other handle it didn't begin with, with an environment
// variable changed and not put back, with a name added to the global object and not removed, or with a file added or
// removed beside it, where only its temporary directories may be written.

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// What the process held when the file began.
export interface TestSealSnapshotInterface {
    // How many of each kind of handle were open, by the name Node gives the kind.
    readonly resources: ReadonlyMap<string, number>;
    readonly environment: ReadonlyMap<string, string | undefined>;
    // The names on the global object.
    readonly globalNames: ReadonlySet<string>;
    // The directory the test file sits in, watched for files added or removed, or undefined when the process wasn't
    // started on a file.
    readonly watchedDirectory: string | undefined;
    // Every path under the watched directory, relative to it.
    readonly files: ReadonlySet<string>;
}

// How long a handle is given to close before it counts as leaked, polled in short waits: a socket or server closed in
// the file's last moments drops its handle a turn or two after the close is asked for, and a file read in flight, such
// as one for a failed test's source map, finishes on the thread pool, which a loaded machine can hold for seconds. It
// only costs time when a handle is still open, since the poll ends the moment none is.
const settlingMilliseconds = 3000;
const settlingPollMilliseconds = 5;

function resourceCounts(): Map<string, number> {
    const counts = new Map<string, number>();
    for(const resource of process.getActiveResourcesInfo()) {
        counts.set(resource, (counts.get(resource) ?? 0) + 1);
    }
    return counts;
}

function environmentEntries(): Map<string, string | undefined> {
    return new Map(Object.entries(process.env));
}

/*
 * The names on the global object, the ones a file can register by: `globalThis.name = ...` or a `var` at a script's
 * top. Its symbol keys are left out, since those are libraries' own caches rather than anything a test wrote, as
 * undici puts its dispatcher there on the first fetch.
 */
function globalNames(): Set<string> {
    return new Set(Object.getOwnPropertyNames(globalThis));
}

// Every path under directory, relative to it with forward slashes, walking into no node_modules and no .git.
function pathsUnder(directory: string): Set<string> {
    const paths = new Set<string>();
    const walk = function(relative: string): void {
        const entries = NodeFileSystem.readdirSync(NodePath.join(directory, relative), { withFileTypes: true });
        for(const entry of entries) {
            if(entry.name === 'node_modules' || entry.name === '.git') {
                continue;
            }
            const path = relative === '' ? entry.name : `${relative}/${entry.name}`;
            paths.add(path);
            if(entry.isDirectory()) {
                walk(path);
            }
        }
    };
    walk('');
    return paths;
}

// The directory a test file sits in, or undefined when the path names no file.
function testFileDirectory(testFile: string | undefined): string | undefined {
    if(testFile === undefined || !NodeFileSystem.existsSync(testFile) || !NodeFileSystem.statSync(testFile).isFile()) {
        return undefined;
    }
    return NodePath.dirname(testFile);
}

// What the process holds now, with the directory of testFile watched for files added or removed.
export function takeTestSealSnapshot(testFile: string | undefined): TestSealSnapshotInterface {
    const watchedDirectory = testFileDirectory(testFile);
    return {
        resources: resourceCounts(),
        environment: environmentEntries(),
        globalNames: globalNames(),
        watchedDirectory,
        files: watchedDirectory === undefined ? new Set() : pathsUnder(watchedDirectory),
    };
}

// The handles open now beyond those the snapshot held, each said as its count and kind.
function resourceLeaks(snapshot: TestSealSnapshotInterface): string[] {
    const leaks: string[] = [];
    for(const [resource, count] of resourceCounts()) {
        const extra = count - (snapshot.resources.get(resource) ?? 0);
        if(extra > 0) {
            leaks.push(`left ${String(extra)} ${resource} open`);
        }
    }
    return leaks;
}

function wait(milliseconds: number): Promise<void> {
    return new Promise(function(resolve) {
        setTimeout(resolve, milliseconds);
    });
}

// Everything the file left behind, in words, and an empty list for a file that left nothing. Handles get a moment to
// close first. A variable may end as the snapshot held it or, when given, as acceptedEnvironment held it: a file that
// set one as it loaded may leave it so, or put it back as it began. A path in acceptedPaths, absolute, may be written:
// a golden file an update run wrote, and the folder holding it.
export async function testSealLeaks(
    snapshot: TestSealSnapshotInterface,
    acceptedEnvironment?: ReadonlyMap<string, string | undefined>,
    acceptedPaths?: ReadonlySet<string>,
): Promise<string[]> {
    let resources = resourceLeaks(snapshot);
    for(let waited = 0; waited < settlingMilliseconds && resources.length > 0; waited += settlingPollMilliseconds) {
        await wait(settlingPollMilliseconds);
        resources = resourceLeaks(snapshot);
    }
    const leaks = [...resources];
    const environment = environmentEntries();
    const names = new Set([...environment.keys(), ...snapshot.environment.keys()]);
    for(const name of names) {
        const now = environment.get(name);
        const began = snapshot.environment.get(name);
        if(now === began || (acceptedEnvironment !== undefined && now === acceptedEnvironment.get(name))) {
            continue;
        }
        if(began === undefined) {
            leaks.push(`set the environment variable ${name} and didn't remove it`);
        }
        else if(now === undefined) {
            leaks.push(`removed the environment variable ${name} and didn't put it back`);
        }
        else {
            leaks.push(`changed the environment variable ${name} and didn't put it back`);
        }
    }
    for(const name of globalNames()) {
        if(!snapshot.globalNames.has(name)) {
            leaks.push(`added ${name} to the global object and didn't remove it`);
        }
    }
    if(snapshot.watchedDirectory !== undefined) {
        const files = pathsUnder(snapshot.watchedDirectory);
        for(const path of files) {
            // Compared by real path, since the stack and the command line can name one folder by two paths, as
            // macOS's /var and /private/var.
            if(
                !snapshot.files.has(path) &&
                acceptedPaths?.has(NodeFileSystem.realpathSync(NodePath.join(snapshot.watchedDirectory, path))) !== true
            ) {
                leaks.push(`wrote ${path} beside itself, outside its temporary directories`);
            }
        }
        for(const path of snapshot.files) {
            if(!files.has(path)) {
                leaks.push(`removed ${path} from beside itself`);
            }
        }
    }
    return leaks;
}
