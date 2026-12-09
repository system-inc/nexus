/*
 * What every call to nexus's file system module answers: a result in Adamic's host shape, `{ outcome: 'Success', ... }`
 * or `{ outcome: 'Failure', failure, message, path, code }`, so Assert.succeeded and Check.succeeded read it with no
 * adapter. The failure's own kind is a closed set, mapped from the system's error code, never from its message, so it
 * reads the same on every platform; the message uses Adamic's words, `cannot read <path>: no such file`, so nexus and
 * Adamic can be held to the same text.
 */

// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';
import * as NodeUtil from 'node:util';

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';

/*
 * Why a file system call failed, as a closed set:
 * - Missing: nothing is at the path (`ENOENT`), or the path runs through something that isn't a directory (`ENOTDIR`)
 *   where the path is read or asked about, as Adamic says "no such file" for both.
 * - NotPermitted: the operating system refused the call (`EACCES`, `EPERM`).
 * - IsDirectory: a file's operation met a directory (`EISDIR`, `ERR_FS_EISDIR`, and File.remove given a directory).
 * - IsSymbolicLink: a call told to follow no link met one at the path (`ELOOP`, or `EMLINK` on FreeBSD, from
 *   FileStream.openReader with followSymbolicLinks false).
 * - NotDirectory: a directory's operation met something else where the path itself must be a directory (`ENOTDIR` from
 *   Directory.list, Directory.create and Directory.remove; `EEXIST` from Directory.create when a file sits there).
 * - AlreadyExists: something is already at the path an onlyIfMissing call would create (`EEXIST`).
 * - NotEmpty: the directory holds entries (`ENOTEMPTY`, from onlyIfEmpty).
 * - NoReader: nothing holds the named pipe open to read what a write would put in it (`ENXIO`, from
 *   FilePipe.openForWriting).
 * - NotNamedPipe: a named pipe's operation met something else at the path (FilePipe.openForWriting and
 *   FilePipe.openForReading).
 * - Refused: the test's seal refused a path outside the project and the case's temporary directories, without
 *   touching the disk. The operating system never answers this; its own refusal is NotPermitted.
 * - Other: every other code (`ELOOP`, `ENAMETOOLONG`, `ENOSPC`, `EROFS`, `EXDEV`, ...), named in the
 *   message and in code.
 */
export type FileSystemFailureKindType =
    | 'Missing'
    | 'NotPermitted'
    | 'IsDirectory'
    | 'IsSymbolicLink'
    | 'NotDirectory'
    | 'AlreadyExists'
    | 'NotEmpty'
    | 'NoReader'
    | 'NotNamedPipe'
    | 'Refused'
    | 'Other';

export interface FileSystemFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: FileSystemFailureKindType;
    // Names the path: "cannot read /a/b.json: no such file".
    readonly message: string;
    // The path as the caller gave it; for move and copy, the source, unless the seal refused the target.
    readonly path: string;
    // The system's name for the error, byte for byte as Node gave it (`ENOENT`, `EPERM`, `ERR_FS_EISDIR`); undefined for
    // Refused, which the system never saw.
    readonly code: string | undefined;
}

// A call's answer: a success carrying the call's own fields, or a failure saying why.
export type FileSystemResultType<Fields extends object = object> =
    ({ readonly outcome: 'Success' } & Fields) | FileSystemFailureInterface;

// What a failure's message says after its path, for each kind but Refused, whose words the seal gives.
function failureWords(failure: FileSystemFailureKindType, code: string | undefined): string {
    switch(failure) {
        case 'Missing':
            return 'no such file';
        case 'NotPermitted':
            return 'permission denied';
        case 'IsDirectory':
            return 'is a directory';
        case 'IsSymbolicLink':
            return 'is a symbolic link';
        case 'NotDirectory':
            return 'not a directory';
        case 'AlreadyExists':
            return 'already exists';
        case 'NotEmpty':
            return 'not empty';
        case 'NoReader':
            return 'no reader';
        case 'NotNamedPipe':
            return 'not a named pipe';
        case 'Refused':
            return "refused by the test's seal";
        case 'Other':
            return code === undefined ? 'failed' : `failed (${code})`;
        default: {
            // Every kind has its words, so a kind added without them doesn't compile here.
            const unknownFailure: never = failure;
            return `failed (${String(unknownFailure)})`;
        }
    }
}

/*
 * What a call does to a path, as a closed set, each said in a failure's message after "cannot" in the words
 * operationWords gives it: Read is 'read', Append is 'append to', ReadStatus is 'read the status of'.
 */
export type FileSystemOperationType =
    | 'Read'
    | 'Write'
    | 'Append'
    | 'LookFor'
    | 'ReadStatus'
    | 'Resolve'
    | 'Remove'
    | 'Move'
    | 'Copy'
    | 'SetOwnership'
    | 'SetPermissions'
    | 'List'
    | 'Create'
    | 'CreateTemporary'
    | 'Watch'
    | 'Link'
    | 'ReadLink'
    | 'Close'
    | 'Flush'
    | 'SetTimes'
    | 'ReadFreeSpace';

// The words a failure's message says each operation in, after "cannot".
const operationWords: Readonly<Record<FileSystemOperationType, string>> = {
    Read: 'read',
    Write: 'write',
    Append: 'append to',
    LookFor: 'look for',
    ReadStatus: 'read the status of',
    Resolve: 'resolve',
    Remove: 'remove',
    Move: 'move',
    Copy: 'copy',
    SetOwnership: 'set the ownership of',
    SetPermissions: 'set the permissions of',
    List: 'list',
    Create: 'create',
    CreateTemporary: 'create a temporary directory at',
    Watch: 'watch',
    Link: 'link',
    ReadLink: 'read the link',
    Close: 'close',
    Flush: 'flush',
    SetTimes: 'set the times of',
    ReadFreeSpace: 'read the free space of the volume holding',
};

// A failure as the module states it: its kind, the code that showed it, and the call, as `cannot <operation> <path>`.
export interface FileSystemFailureDescriptionInterface {
    readonly failure: FileSystemFailureKindType;
    readonly code: string | undefined;
    // What the call does, said in the message after "cannot": Read as 'read', Append as 'append to'.
    readonly operation: FileSystemOperationType;
    readonly path: string;
    // The other end of a move or copy, named in the message after the path.
    readonly target?: string;
    // The words after the path, when the kind's own words don't say enough, as the seal's say which root a path fell
    // outside.
    readonly words?: string;
}

// What a failure says after its path, "no such file" or "failed (`ELOOP`)", for a message someone else reads, which
// names a path relative to a project rather than the machine's own path the failure carries.
export function fileSystemFailureCause(failure: FileSystemFailureInterface): string {
    return failureWords(failure.failure, failure.code);
}

// The number the system gives each error code it names, as `ENOENT` is 2.
const systemErrorNumbers: ReadonlyMap<string, number> = new Map(Object.entries(NodeOperatingSystem.constants.errno));

/*
 * What the system itself says for a failure's code, as Node writes it in an error's message: "no such file or directory"
 * for `ENOENT`, where the failure's own message says "no such file". A message that quotes the system's words, as git's
 * do, reads them here. A failure with no system code, as the seal's refusal, says its own words.
 */
export function fileSystemFailureSystemWords(failure: FileSystemFailureInterface): string {
    const number = failure.code === undefined ? undefined : systemErrorNumbers.get(failure.code);
    if(number === undefined) {
        return failureWords(failure.failure, failure.code);
    }
    // Node takes the negative number libuv uses, where the system's own is positive.
    return NodeUtil.getSystemErrorMessage(-number);
}

// A failure the module names itself, as File.remove names IsDirectory when the system says `EPERM` for a directory.
export function fileSystemFailureOf(description: FileSystemFailureDescriptionInterface): FileSystemFailureInterface {
    const target = description.target === undefined ? '' : ` to ${description.target}`;
    const words = description.words ?? failureWords(description.failure, description.code);
    return {
        outcome: 'Failure',
        failure: description.failure,
        message: `cannot ${operationWords[description.operation]} ${description.path}${target}: ${words}`,
        path: description.path,
        code: description.code,
    };
}

// How one call reads the codes it may meet, where they mean something other than they usually do.
export interface FileSystemFailureOptionsInterface {
    // The other end of a move or copy, named in the message after the path.
    readonly target?: string;
    // The kind a code means for this call, as `ENOTDIR` means NotDirectory for Directory.list rather than Missing.
    readonly codeMeanings?: Readonly<Partial<Record<string, FileSystemFailureKindType>>>;
}

// The kind a system error's code usually means.
function failureKindOfCode(code: string): FileSystemFailureKindType {
    switch(code) {
        case 'ENOENT':
        case 'ENOTDIR':
            return 'Missing';
        case 'EACCES':
        case 'EPERM':
            return 'NotPermitted';
        case 'EISDIR':
        case 'ERR_FS_EISDIR':
            return 'IsDirectory';
        case 'EEXIST':
            return 'AlreadyExists';
        case 'ENOTEMPTY':
            return 'NotEmpty';
        default:
            return 'Other';
    }
}

/*
 * The failure a system error code means for the call, its kind read from the code, as a file system that keeps no disk,
 * the memory one, answers what the disk would for the same call.
 */
export function fileSystemFailureOfCode(
    code: string,
    operation: FileSystemOperationType,
    path: string,
    options?: FileSystemFailureOptionsInterface,
): FileSystemFailureInterface {
    return fileSystemFailureOf({
        failure: options?.codeMeanings?.[code] ?? failureKindOfCode(code),
        code,
        operation,
        path,
        ...(options?.target === undefined ? {} : { target: options.target }),
    });
}

/*
 * The failure a thrown system error means for the call: only an error that passes isErrorNumberException with a string
 * code becomes a value, its kind read from the code. Anything else thrown, an AssertionError or an error with no code,
 * is a bug, so it is thrown on.
 */
export function fileSystemFailure(
    error: unknown,
    operation: FileSystemOperationType,
    path: string,
    options?: FileSystemFailureOptionsInterface,
): FileSystemFailureInterface {
    if(!isErrorNumberException(error) || typeof error.code !== 'string') {
        throw error;
    }
    return fileSystemFailureOfCode(error.code, operation, path, options);
}
