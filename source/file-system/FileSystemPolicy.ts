/*
 * The test's seal on the file system, as a policy: the directories a running case may read and write, and whether a
 * path outside them is reported or refused. A policy seals work by scoping the file system the work is in (see
 * FileSystemScopedAdapter.ts), held through everything the work awaits, so concurrent cases each see their own.
 *
 * With no policy, as in production and in scripts, nothing is checked. Under one, real paths are compared against the
 * roots. In report mode a path outside them goes ahead and the case is told "would refuse: read outside the project:
 * ~/.gitconfig (File.readText, modules/x/Y.ts:12)"; in refusal mode the call answers a Refused failure without touching
 * the disk, and the case is told as well, so code that handles the failure still fails the case.
 */

// Dependencies - Nexus
import { currentFileSystem, runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import { fileSystemScopedAdapter, unscopedFileSystem } from '@nexus/source/file-system/FileSystemScopedAdapter';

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

/*
 * Runs work, and everything it awaits, under policy alone: the file system it is in, with any seal already on it taken
 * off, scoped to policy. A policy inside another replaces it rather than adding to it, so a case that seals a piece of
 * its work tighter hears only that piece's lines.
 */
export function runWithFileSystemPolicy<Result>(policy: FileSystemPolicyInterface, work: () => Result): Result {
    return runWithFileSystem(fileSystemScopedAdapter(unscopedFileSystem(currentFileSystem()), policy), work);
}

/*
 * Runs work outside every policy, against the file system the seals wrap, as the runner itself makes a case's temporary
 * directories while the case runs: the seal's own work, which a case's policy would judge as a write outside the case.
 * Nothing a case does goes through here.
 */
export function runOutsideFileSystemPolicy<Result>(work: () => Result): Result {
    return runWithFileSystem(unscopedFileSystem(currentFileSystem()), work);
}
