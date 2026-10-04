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

/**
 * Whether a thrown value is a Node system error, an `Error` whose `code`, when present, is a string.
 *
 * A value that is not an `Error` is never one, whatever properties it carries. An `Error` with a
 * numeric `code` is not one either: that is the shape of a child process exit, whose code is a
 * number, and reading it as an errno string would compare against the wrong kind of value.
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
 *     if(!isErrnoException(error) || error.code !== 'ENOENT') throw error;
 * }
 */
export function isErrnoException(value: unknown): value is NodeJS.ErrnoException {
    if(!Error.isError(value)) return false;
    if(!('code' in value)) return true;
    return value.code === undefined || typeof value.code === 'string';
}
