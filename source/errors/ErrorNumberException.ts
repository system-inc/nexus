/*
 * Reading a Node system error honestly.
 *
 * A failed file, socket, or process call throws an `Error` carrying a `code` such as `ENOENT` or
 * `EPERM`, and the code is what a caller branches on. TypeScript types a `catch` binding as
 * `unknown`, so the usual way in is `(error as NodeJS.ErrnoException).code`: a cast that checks
 * nothing, repeated at every read, which pushes callers to alias it into a local just to stop
 * repeating the cast.
 *
 * The guard replaces the cast with a check. Once it passes, `error.code` reads directly and narrows
 * like any other property, so the alias has no reason to exist.
 */

// Dependencies - Nexus
import { errorMessage } from '@nexus/source/errors/ThrownValue';

/*
 * A Node system error: an `Error` whose `code` names the error number, such as `ENOENT`, with the number, the call and
 * the path that failed when Node knows them. The shape of Node's `NodeJS.ErrnoException`, written here so the guard
 * names no runtime's ambient namespace, and assignable to Node's wherever a caller passes it on.
 */
export interface ErrorNumberExceptionInterface extends Error {
    errno?: number;
    code?: string;
    path?: string;
    syscall?: string;
}

/**
 * Whether a thrown value is a Node system error, an `Error` whose `code`, when present, is a string.
 *
 * A value that is not an `Error` is never one, whatever properties it carries. An `Error` with a
 * numeric `code` is not one either: that is the shape of a child process exit, whose code is a
 * number, and reading it as an error number's name would compare against the wrong kind of value.
 *
 * Whether the value is an `Error` is asked with `Error.isError`, not `instanceof Error`. An error made
 * in another realm (a `vm` context, a worker, a test runner's sandbox such as Jest's) is a real `Error`
 * whose prototype is that realm's, so `instanceof` answers false and a genuine `ENOENT` would be rethrown.
 *
 * @example
 * try {
 *     NodeFileSystem.unlinkSync(filePath);
 * }
 * catch(error) {
 *     if(!isErrorNumberException(error) || error.code !== 'ENOENT') throw error;
 * }
 */
export function isErrorNumberException(value: unknown): value is ErrorNumberExceptionInterface {
    if(!Error.isError(value)) return false;
    if(!('code' in value)) return true;
    return value.code === undefined || typeof value.code === 'string';
}

/**
 * Whether a thrown value is the error a file system call throws for a path that isn't there, `ENOENT`.
 *
 * @example
 * catch(error) {
 *     if(isFileNotFoundError(error)) return undefined;
 *     throw error;
 * }
 */
export function isFileNotFoundError(value: unknown): boolean {
    return isErrorNumberException(value) && value.code === 'ENOENT';
}

/**
 * A system error's cause without its path, which names the machine's own files and has no place in a message
 * someone else reads. Node writes `CODE: what, call 'path'`, and the what is kept. A value whose message has
 * neither part comes back as its message whole.
 *
 * @example
 * // ENOENT: no such file or directory, open '/home/someone/project/a.txt'
 * errorCauseWithoutPath(error); // no such file or directory
 */
export function errorCauseWithoutPath(value: unknown): string {
    return errorMessage(value)
        .replace(/^[A-Z]+: /u, '')
        .replace(/, [a-z]+ '.*'$/u, '');
}
