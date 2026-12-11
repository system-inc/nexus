/*
 * What the database capability answers when the world says no: `{ outcome: 'Failure', failure, message, path, code }`,
 * whose failure is one kind from a closed set read from SQLite's result code, the same kind whichever engine answered.
 * An adapter reads its engine's words into these kinds: better-sqlite3 names a result (`SQLITE_BUSY_SNAPSHOT`),
 * node:sqlite numbers it (517), and both read as Busy. A failure keeps SQLite's own name beside its kind, so reading a
 * code into a kind loses nothing.
 *
 * Where a call answers a value (opening a database, a transaction), the failure is that value. Where a statement runs
 * inside work, it throws a DatabaseSqliteFailureError carrying the same failure, which unwinds the work and its
 * transaction, and the transaction answers the failure as its value.
 */

// Dependencies - Nexus
import { isObjectRecord } from '@nexus/source/validation/Guard';

/*
 * Why a database call failed, as a closed set, each kind what SQLite's primary result code says:
 * - Busy: another connection holds the lock this one needs, and the busy timeout ran out waiting for it, or the
 *   transaction's read snapshot went stale under a write (`SQLITE_BUSY`, `SQLITE_BUSY_SNAPSHOT`).
 * - Locked: a table is locked inside this same connection, by a statement still reading it (`SQLITE_LOCKED`).
 * - ReadOnly: the database was opened read-only, or its file can't be written (`SQLITE_READONLY`).
 * - Interrupted: the statement was interrupted before it finished (`SQLITE_INTERRUPT`).
 * - DeviceFailed: the disk under the database failed to read or write (`SQLITE_IOERR`).
 * - Corrupt: the database file is damaged (`SQLITE_CORRUPT`).
 * - NotADatabase: the file isn't a SQLite database (`SQLITE_NOTADB`).
 * - DiskFull: the volume has no room for what the write needed (`SQLITE_FULL`).
 * - CannotOpen: the file couldn't be opened: missing where it must exist, or its directory missing or unreadable
 *   (`SQLITE_CANTOPEN`).
 * - TooBig: a string or blob is larger than SQLite allows (`SQLITE_TOOBIG`).
 * - Constraint: a write broke a constraint, a unique key, a foreign key, a `NOT NULL` or a `CHECK`, named in code
 *   (`SQLITE_CONSTRAINT_UNIQUE`).
 * - Mismatch: a value of the wrong type went where a strict column or a rowid takes another (`SQLITE_MISMATCH`).
 * - Statement: the statement doesn't parse, or names a table or column that isn't there (`SQLITE_ERROR`).
 * - Closed: the connection was closed before the call, or a simulated world's life that opened it has ended.
 * - Other: every other code (`SQLITE_NOMEM`, `SQLITE_MISUSE`, ...), named in the message and in code.
 */
export type DatabaseSqliteFailureKindType =
    | 'Busy'
    | 'Locked'
    | 'ReadOnly'
    | 'Interrupted'
    | 'DeviceFailed'
    | 'Corrupt'
    | 'NotADatabase'
    | 'DiskFull'
    | 'CannotOpen'
    | 'TooBig'
    | 'Constraint'
    | 'Mismatch'
    | 'Statement'
    | 'Closed'
    | 'Other';

export interface DatabaseSqliteFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: DatabaseSqliteFailureKindType;
    // Names the database and what SQLite said: "/data/os.db: database is locked".
    readonly message: string;
    // The database's path as it was opened.
    readonly path: string;
    // SQLite's name for the result, its extended name where the engine gave one (`SQLITE_CONSTRAINT_UNIQUE`); undefined
    // where SQLite said nothing, as a closed connection the capability refused itself.
    readonly code: string | undefined;
}

// A call's answer: a success carrying the call's own fields, or a failure saying why.
export type DatabaseSqliteResultType<Fields extends object = object> =
    ({ readonly outcome: 'Success' } & Fields) | DatabaseSqliteFailureInterface;

/*
 * What a statement throws when the world says no, carrying the failure its transaction answers: shaped as
 * OutcomeFailureError is, its failure's message and the failure itself, and no bug (errors/Bug.ts).
 *
 * It extends Error rather than OutcomeFailureError, so this module needs nothing from errors/Outcome.ts as it loads.
 * Node's environment imports the database adapters, and a server bundle loads that environment inside the cycle
 * errors/Outcome.ts begins, through BugReport.ts, the log and the environment, so a class extending OutcomeFailureError
 * here would be defined while OutcomeFailureError is still being.
 */
export class DatabaseSqliteFailureError extends Error {
    readonly failure: DatabaseSqliteFailureInterface;

    constructor(failure: DatabaseSqliteFailureInterface) {
        super(failure.message);
        this.name = 'DatabaseSqliteFailureError';
        this.failure = failure;
    }
}

/*
 * Whether error is a DatabaseSqliteFailureError, read by its shape rather than its class, since a realm can load nexus
 * more than once (a bundler's layers each take a copy), and an adapter from one copy throws to a caller in another.
 */
export function isDatabaseSqliteFailureError(error: unknown): error is DatabaseSqliteFailureError {
    return (
        error instanceof Error &&
        error.name === 'DatabaseSqliteFailureError' &&
        'failure' in error &&
        isObjectRecord(error.failure) &&
        error.failure.outcome === 'Failure' &&
        typeof error.failure.failure === 'string' &&
        typeof error.failure.message === 'string' &&
        typeof error.failure.path === 'string'
    );
}

// One of SQLite's primary result codes: its name, its number, the kind it reads as, and the words SQLite says for it.
interface DatabaseSqliteResultCodeInterface {
    readonly name: string;
    readonly number: number;
    readonly kind: DatabaseSqliteFailureKindType;
    readonly words: string;
}

// SQLite's primary result codes that are failures, from sqlite3.h, with the words sqlite3_errstr gives each.
const primaryResultCodes: readonly DatabaseSqliteResultCodeInterface[] = [
    { name: 'SQLITE_ERROR', number: 1, kind: 'Statement', words: 'SQL logic error' },
    { name: 'SQLITE_INTERNAL', number: 2, kind: 'Other', words: 'internal logic error' },
    { name: 'SQLITE_PERM', number: 3, kind: 'Other', words: 'access permission denied' },
    { name: 'SQLITE_ABORT', number: 4, kind: 'Other', words: 'query aborted' },
    { name: 'SQLITE_BUSY', number: 5, kind: 'Busy', words: 'database is locked' },
    { name: 'SQLITE_LOCKED', number: 6, kind: 'Locked', words: 'database table is locked' },
    { name: 'SQLITE_NOMEM', number: 7, kind: 'Other', words: 'out of memory' },
    { name: 'SQLITE_READONLY', number: 8, kind: 'ReadOnly', words: 'attempt to write a readonly database' },
    { name: 'SQLITE_INTERRUPT', number: 9, kind: 'Interrupted', words: 'interrupted' },
    { name: 'SQLITE_IOERR', number: 10, kind: 'DeviceFailed', words: 'disk I/O error' },
    { name: 'SQLITE_CORRUPT', number: 11, kind: 'Corrupt', words: 'database disk image is malformed' },
    { name: 'SQLITE_NOTFOUND', number: 12, kind: 'Other', words: 'unknown operation' },
    { name: 'SQLITE_FULL', number: 13, kind: 'DiskFull', words: 'database or disk is full' },
    { name: 'SQLITE_CANTOPEN', number: 14, kind: 'CannotOpen', words: 'unable to open database file' },
    { name: 'SQLITE_PROTOCOL', number: 15, kind: 'Other', words: 'locking protocol' },
    { name: 'SQLITE_EMPTY', number: 16, kind: 'Other', words: 'unknown error' },
    { name: 'SQLITE_SCHEMA', number: 17, kind: 'Other', words: 'database schema has changed' },
    { name: 'SQLITE_TOOBIG', number: 18, kind: 'TooBig', words: 'string or blob too big' },
    { name: 'SQLITE_CONSTRAINT', number: 19, kind: 'Constraint', words: 'constraint failed' },
    { name: 'SQLITE_MISMATCH', number: 20, kind: 'Mismatch', words: 'datatype mismatch' },
    { name: 'SQLITE_MISUSE', number: 21, kind: 'Other', words: 'bad parameter or other API misuse' },
    { name: 'SQLITE_NOLFS', number: 22, kind: 'Other', words: 'large file support is disabled' },
    { name: 'SQLITE_AUTH', number: 23, kind: 'Other', words: 'authorization denied' },
    { name: 'SQLITE_FORMAT', number: 24, kind: 'Other', words: 'auxiliary database format error' },
    { name: 'SQLITE_RANGE', number: 25, kind: 'Other', words: 'column index out of range' },
    { name: 'SQLITE_NOTADB', number: 26, kind: 'NotADatabase', words: 'file is not a database' },
];

// The extended result codes a caller reacts to by name, by number, from sqlite3.h: each is its primary code in the low
// byte and a detail above it. One not named here reads as its primary code's name.
const extendedResultCodeNames: ReadonlyMap<number, string> = new Map([
    [261, 'SQLITE_BUSY_RECOVERY'],
    [517, 'SQLITE_BUSY_SNAPSHOT'],
    [773, 'SQLITE_BUSY_TIMEOUT'],
    [262, 'SQLITE_LOCKED_SHAREDCACHE'],
    [264, 'SQLITE_READONLY_RECOVERY'],
    [520, 'SQLITE_READONLY_CANTLOCK'],
    [776, 'SQLITE_READONLY_ROLLBACK'],
    [1032, 'SQLITE_READONLY_DBMOVED'],
    [526, 'SQLITE_CANTOPEN_ISDIR'],
    [782, 'SQLITE_CANTOPEN_FULLPATH'],
    [275, 'SQLITE_CONSTRAINT_CHECK'],
    [531, 'SQLITE_CONSTRAINT_COMMITHOOK'],
    [787, 'SQLITE_CONSTRAINT_FOREIGNKEY'],
    [1043, 'SQLITE_CONSTRAINT_FUNCTION'],
    [1299, 'SQLITE_CONSTRAINT_NOTNULL'],
    [1555, 'SQLITE_CONSTRAINT_PRIMARYKEY'],
    [1811, 'SQLITE_CONSTRAINT_TRIGGER'],
    [2067, 'SQLITE_CONSTRAINT_UNIQUE'],
    [2323, 'SQLITE_CONSTRAINT_VTAB'],
    [2579, 'SQLITE_CONSTRAINT_ROWID'],
    [2835, 'SQLITE_CONSTRAINT_PINNED'],
    [3091, 'SQLITE_CONSTRAINT_DATATYPE'],
]);

// The primary code a name says: itself, or the one an extended name begins with (SQLITE_BUSY for SQLITE_BUSY_SNAPSHOT).
function primaryResultCodeOfName(name: string): DatabaseSqliteResultCodeInterface | undefined {
    return primaryResultCodes.find(function(resultCode) {
        return name === resultCode.name || name.startsWith(`${resultCode.name}_`);
    });
}

// The kind SQLite's name for a result reads as: Busy for SQLITE_BUSY and SQLITE_BUSY_SNAPSHOT, Other for a name SQLite
// doesn't give.
export function databaseSqliteFailureKindOfResultCodeName(name: string): DatabaseSqliteFailureKindType {
    return primaryResultCodeOfName(name)?.kind ?? 'Other';
}

// SQLite's name for a numbered result, its extended name where this knows it and its primary name otherwise, or
// undefined for a number that is neither.
export function databaseSqliteResultCodeName(code: number): string | undefined {
    const primaryNumber = code % 256;
    return (
        extendedResultCodeNames.get(code) ??
        primaryResultCodes.find(function(resultCode) {
            return resultCode.number === primaryNumber;
        })?.name
    );
}

// SQLite's name and words for a kind, as a simulated failure says it: SQLITE_BUSY and "database is locked" for Busy, and
// undefined for a kind SQLite never answers, or Other, which stands for many codes rather than one.
export function databaseSqliteResultCodeOfKind(
    kind: DatabaseSqliteFailureKindType,
): { readonly name: string; readonly words: string } | undefined {
    if(kind === 'Other') {
        return undefined;
    }
    return primaryResultCodes.find(function(resultCode) {
        return resultCode.kind === kind;
    });
}

// A failure of kind for the database at path, saying what SQLite said, with SQLite's name for it when there is one.
export function databaseSqliteFailure(
    kind: DatabaseSqliteFailureKindType,
    path: string,
    said: string,
    code: string | undefined,
): DatabaseSqliteFailureInterface {
    return { outcome: 'Failure', failure: kind, message: `${path}: ${said}`, path, code };
}
