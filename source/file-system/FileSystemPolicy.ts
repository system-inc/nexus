/*
 * The test's seal on the file system: the policy a running case holds, the directories it may read and write, held in
 * an AsyncLocalStorage so concurrent cases each see their own, and the check every function of the module makes before
 * it touches the disk.
 *
 * With no policy, as in production and in scripts, the check is one getStore() and nothing more. Under a policy it
 * compares real paths against the roots. In report mode a path outside them goes ahead and the case is told
 * "would refuse: read outside the project: ~/.gitconfig (File.readText, modules/x/Y.ts:12)"; in refusal mode the call
 * answers a Refused failure without touching the disk, and the case is told as well, so code that handles the failure
 * still fails the case.
 *
 * It sees only calls made through this module. A direct node:fs call, a child process and a native addon read what
 * they like.
 */

// Dependencies - Node
import * as NodeFileSystem from 'node:fs';
import * as NodeOperatingSystem from 'node:os';

// Dependencies - Nexus
import { AsynchronousContext } from '@nexus/source/coordination/AsynchronousContext';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type { FileSystemFailureInterface, FileSystemOperationType } from '@nexus/source/file-system/FileSystemResult';
import { fileSystemFailureOf } from '@nexus/source/file-system/FileSystemResult';
import { Path } from '@nexus/source/file-system/Path';

// What a call does to a path: reads it or asks about it, or changes what is there.
export type FileSystemAccessType = 'Read' | 'Write';

// How the seal answers a path outside its roots: it lets the call go ahead and says so, or it refuses the call.
export type FileSystemPolicyModeType = 'Report' | 'Refuse';

export interface FileSystemPolicyInterface {
    // The case the policy seals, named in a refusal's message.
    readonly caseName: string;
    readonly mode: FileSystemPolicyModeType;
    // The directories a case may read and ask about: the project and its temporary directories. Read at every check,
    // so a directory the runner adds while the case runs, as a temporary directory it made, counts from then on.
    readonly readRoots: readonly string[];
    // The directories a case may change: its temporary directories, and golden files on an update run.
    readonly writeRoots: readonly string[];
    // Told every access the seal refuses or would refuse, as a line: the runner logs it on the case in report mode,
    // and fails the case with it in refusal mode.
    readonly record: (line: string) => void;
}

const policies = new AsynchronousContext<FileSystemPolicyInterface>();

// Runs work, and everything it awaits, under policy, as the runner runs a case's body and its hooks.
export function runWithFileSystemPolicy<Result>(policy: FileSystemPolicyInterface, work: () => Result): Result {
    return policies.run(policy, work);
}

/*
 * Runs work outside every policy, as the runner itself makes a case's temporary directories while the case runs: the
 * seal's own work, which a case's policy would judge as a write outside the case. Nothing a case does goes through here.
 */
export function runOutsideFileSystemPolicy<Result>(work: () => Result): Result {
    return policies.runOutside(work);
}

// The real path of as much of path as exists, with the rest joined on after it, so a path not yet written compares by
// the real directory it would land in. A symbolic link in the part that exists is followed, as the system would.
function realPathAsFarAsExists(path: string): string {
    try {
        return NodeFileSystem.realpathSync.native(path);
    }
    catch(error) {
        if(!isErrorNumberException(error) || typeof error.code !== 'string') {
            throw error;
        }
    }
    const parent = Path.directory(path);
    if(parent === path) {
        return Path.absolute(path, process.cwd());
    }
    return Path.join(realPathAsFarAsExists(parent), Path.name(path));
}

// Whether a real path is a root or inside one, each root compared by its own real path.
function isUnderRoots(realPath: string, roots: readonly string[]): boolean {
    return roots.some(function(root) {
        const realRoot = realPathAsFarAsExists(root);
        const prefix = realRoot.endsWith(Path.separator) ? realRoot : `${realRoot}${Path.separator}`;
        return realPath === realRoot || realPath.startsWith(prefix);
    });
}

// A path as a line says it: absolute, with the home directory written as ~, so a log names no one's home.
function displayPath(path: string): string {
    const absolute = Path.absolute(path, process.cwd());
    const home = NodeOperatingSystem.homedir();
    if(absolute === home) {
        return '~';
    }
    return absolute.startsWith(`${home}${Path.separator}`) ? `~${absolute.slice(home.length)}` : absolute;
}

/*
 * Where the call into the module came from, as a file and line relative to the working directory: the first frame of
 * the stack outside the module's own files, or 'an unknown call site' when the stack names none. A test beside the
 * module's files is a caller like any other. Taken only when a path is refused, since a stack costs more than the check.
 */
function callSiteText(): string {
    const moduleDirectory = import.meta.dirname;
    const stack = new Error().stack ?? '';
    for(const frame of stack.split('\n').slice(1)) {
        const location = /\(?((?:file:\/\/)?\/[^():]+):(\d+):\d+\)?\s*$/u.exec(frame);
        const path = location?.[1]?.replace(/^file:\/\//u, '');
        const line = location?.[2];
        if(path === undefined || line === undefined) {
            continue;
        }
        if(Path.directory(path) === moduleDirectory && !path.endsWith('.test.ts')) {
            continue;
        }
        const relative = Path.relative(path, process.cwd());
        return `${relative.startsWith('..') ? path : relative}:${line}`;
    }
    return 'an unknown call site';
}

// What a path is outside of, in the seal's words.
const outsideWords: Readonly<Record<FileSystemAccessType, string>> = {
    Read: 'outside the project',
    Write: "outside the case's temporary directories",
};

/*
 * The check every function makes first, before its system call. With no policy it answers undefined
 * at once. Under one, a Read compares the path's real path against the read roots, and a Write the real path of the
 * deepest directory of it that exists, with the rest joined on, against the write roots. A path inside answers
 * undefined. A path outside is told to the case; in report mode the call goes ahead (undefined), and in refusal mode
 * it answers the Refused failure the function returns. functionName names the function for the line, as
 * 'File.readText'; operation is what the call does, as Read, which the failure's message says as 'read'.
 */
export function fileSystemPolicyRefusal(
    access: FileSystemAccessType,
    functionName: string,
    operation: FileSystemOperationType,
    path: string,
): FileSystemFailureInterface | undefined {
    const policy = policies.get();
    if(policy === undefined) {
        return undefined;
    }
    const requestedPath = path || '.';
    const realPath =
        access === 'Read'
            ? realPathAsFarAsExists(requestedPath)
            : Path.join(realPathAsFarAsExists(Path.directory(requestedPath)), Path.name(requestedPath));
    if(isUnderRoots(realPath, access === 'Read' ? policy.readRoots : policy.writeRoots)) {
        return undefined;
    }
    const where = `${displayPath(requestedPath)} (${functionName}, ${callSiteText()})`;
    const accessWord = access === 'Read' ? 'read' : 'write';
    if(policy.mode === 'Report') {
        policy.record(`would refuse: ${accessWord} ${outsideWords[access]}: ${where}`);
        return undefined;
    }
    policy.record(`refused: ${accessWord} ${outsideWords[access]}: ${where}`);
    return fileSystemFailureOf({
        failure: 'Refused',
        code: undefined,
        operation,
        path,
        words: `${outsideWords[access]}, refused by the test's seal in '${policy.caseName}'`,
    });
}
