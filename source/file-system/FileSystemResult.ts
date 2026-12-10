/*
 * What every call to nexus's file system module answers: a result in Adamic's host shape, `{ outcome: 'Success', ... }`
 * or `{ outcome: 'Failure', failure, message, path, code }`, so Assert.succeeded and Check.succeeded read it with no
 * adapter. The failure's own kind is a closed set, mapped from the system's error code, never from its message, so it
 * reads the same on every platform; the message uses Adamic's words, `cannot read <path>: no such file`, so nexus and
 * Adamic can be held to the same text.
 */

// Dependencies - Nexus
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { failureKindFromSystemNameAmong } from '@nexus/source/system/SystemFailure';

/*
 * Why a file system call failed, as a closed set, each kind that a system's code says meaning what it means in the
 * shared dictionary (system/SystemFailure.ts):
 * - NotFound: nothing is at the path (`ENOENT`), or the path runs through something that isn't a directory (`ENOTDIR`)
 *   where the path is read or asked about, as Adamic says "no such file" for both.
 * - AccessDenied: the permissions of the path, or of a directory on the way to it, don't let this process do it
 *   (`EACCES`).
 * - NotPermitted: the call needs privileges this process doesn't hold, or the system's privacy protection refused it
 *   (`EPERM`).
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
 * - DiskFull: the volume has no space left (`ENOSPC`).
 * - QuotaExceeded: the user's share of the volume is spent (`EDQUOT`).
 * - ReadOnly: the volume is mounted read-only (`EROFS`).
 * - NameTooLong: the path, or a name in it, is longer than the system allows (`ENAMETOOLONG`).
 * - LinkLoop: following the path's symbolic links goes around in a loop, or too deep (`ELOOP` where links are
 *   followed).
 * - CrossesDevices: a move or a link would cross from one volume to another (`EXDEV`).
 * - TooManyOpen: this process holds as many open files as it may (`EMFILE`).
 * - TooManyOpenInSystem: the whole system holds as many open files as it may (`ENFILE`).
 * - DeviceFailed: the disk under the path failed to read or write (`EIO`).
 * - Busy: something else is using the path, as a volume mounted there (`EBUSY`).
 * - Sealed: the test's seal refused a path outside the project and the case's temporary directories, without
 *   touching the disk. The operating system never answers this; its own refusals are AccessDenied and NotPermitted.
 * - Other: every other code (`EINVAL`, `ENOTSUP`, ...), named in the message and in code.
 */
export type FileSystemFailureKindType =
    | 'NotFound'
    | 'AccessDenied'
    | 'NotPermitted'
    | 'IsDirectory'
    | 'IsSymbolicLink'
    | 'NotDirectory'
    | 'AlreadyExists'
    | 'NotEmpty'
    | 'NoReader'
    | 'NotNamedPipe'
    | 'DiskFull'
    | 'QuotaExceeded'
    | 'ReadOnly'
    | 'NameTooLong'
    | 'LinkLoop'
    | 'CrossesDevices'
    | 'TooManyOpen'
    | 'TooManyOpenInSystem'
    | 'DeviceFailed'
    | 'Busy'
    | 'Sealed'
    | 'Other';

export interface FileSystemFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: FileSystemFailureKindType;
    // Names the path: "cannot read /a/b.json: no such file".
    readonly message: string;
    // The path as the caller gave it; for move and copy, the source, unless the seal refused the target.
    readonly path: string;
    // The system's name for the error, byte for byte as Node gave it (`ENOENT`, `EPERM`, `ERR_FS_EISDIR`); undefined for
    // Sealed, which the system never saw.
    readonly code: string | undefined;
}

// A call's answer: a success carrying the call's own fields, or a failure saying why.
export type FileSystemResultType<Fields extends object = object> =
    ({ readonly outcome: 'Success' } & Fields) | FileSystemFailureInterface;

// What a failure's message says after its path, for each kind but Sealed, whose words the seal gives.
function failureWords(failure: FileSystemFailureKindType, code: string | undefined): string {
    switch(failure) {
        case 'NotFound':
            return 'no such file';
        // Both refusals say Adamic's words, so a message reads the same whichever the system gave.
        case 'AccessDenied':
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
        case 'DiskFull':
            return 'no space left on the volume';
        case 'QuotaExceeded':
            return 'the disk quota is spent';
        case 'ReadOnly':
            return 'the volume is read-only';
        case 'NameTooLong':
            return 'the name is too long';
        case 'LinkLoop':
            return 'its symbolic links go around in a loop';
        case 'CrossesDevices':
            return 'it would cross from one volume to another';
        case 'TooManyOpen':
            return 'this process has too many files open';
        case 'TooManyOpenInSystem':
            return 'the system has too many files open';
        case 'DeviceFailed':
            return 'the disk failed to read or write';
        case 'Busy':
            return 'it is busy';
        case 'Sealed':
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
    // The kind a code means for this call, as `ENOTDIR` means NotDirectory for Directory.list rather than NotFound.
    readonly codeMeanings?: Readonly<Partial<Record<string, FileSystemFailureKindType>>>;
}

// The kinds of the shared dictionary a file system call's code may say; any other reads as Other.
const fileSystemKindsFromSystem = [
    'NotFound',
    'AccessDenied',
    'NotPermitted',
    'IsDirectory',
    'AlreadyExists',
    'NotEmpty',
    'DiskFull',
    'QuotaExceeded',
    'ReadOnly',
    'NameTooLong',
    'LinkLoop',
    'CrossesDevices',
    'TooManyOpen',
    'TooManyOpenInSystem',
    'DeviceFailed',
    'Busy',
] as const satisfies readonly FileSystemFailureKindType[];

/*
 * The codes File reads its own way, before the shared dictionary: `ENOTDIR` where a path is read or asked about says
 * nothing is there, as Adamic says "no such file" for both, unless a call's codeMeanings read it as NotDirectory; and
 * Node's own `ERR_FS_EISDIR`, which no system gives.
 */
const fileSystemKindOfCode: ReadonlyMap<string, FileSystemFailureKindType> = new Map([
    ['ENOTDIR', 'NotFound'],
    ['ERR_FS_EISDIR', 'IsDirectory'],
]);

// The kind a system error's code usually means: File's own reading first, then the shared dictionary's.
function failureKindOfCode(code: string): FileSystemFailureKindType {
    return fileSystemKindOfCode.get(code) ?? failureKindFromSystemNameAmong(code, fileSystemKindsFromSystem);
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
