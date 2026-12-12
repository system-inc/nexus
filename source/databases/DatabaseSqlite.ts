/*
 * Where code keeps its records in SQL. The database is a capability, and DatabaseSqlite is how code reaches it:
 * DatabaseSqlite.open(path) asks currentDatabaseSqlite(), the database runWithDatabaseSqlite handed the work, or the
 * entered environment's (see environment/Environment.ts), for a connection to the database at path, and code reads and
 * writes through that connection, never through an engine. So a test runs a store against a database held in memory
 * (DatabaseSqliteMemoryAdapter.ts), a simulation makes its writes fail (DatabaseSqliteFailingAdapter.ts), and a program
 * runs on the machine's own files, without one call site changing. Node's environment hands
 * DatabaseSqliteBetterSqlite3Adapter.ts, files through better-sqlite3, until the house moves to node:sqlite, and a
 * Durable Object hands its work its own database (DatabaseSqliteDurableObjectAdapter.ts).
 *
 * A world's adapter is kept small: it opens a database, prepares and runs a statement, runs a transaction, and reads
 * its engine's errors into DatabaseSqliteResult.ts's kinds. Everything the same in every world lives in the connection
 * DatabaseSqlite.open answers:
 * - Each call's values are checked against what its SQL asks for (DatabaseSqliteStatementText.ts) before an engine sees
 *   them, so a missing name, a stray key, a wrong count or a second statement is refused the same way everywhere.
 * - Each statement is prepared once per connection and kept, so code that writes its SQL inline pays for one compile.
 * - Rows are read through a schema or guard, so the type a caller gets is the type each row was checked to have.
 * - A transaction nests as a savepoint, refuses work that answers a promise, and answers its failure as a value.
 * - The house's opening policy is set explicitly, so no engine's compiled defaults decide it: the write-ahead log, the
 *   foreign keys, how hard a commit waits for the disk and the page cache. A world that fixes how its database is
 *   stored, as a Durable Object does (DatabaseSqliteDurableObjectAdapter.ts), has only its foreign keys set.
 *
 * Every call is synchronous, as SQLite's own are: a transaction's work runs whole, with nothing else interleaved, which
 * a promise-based interface could not promise. Opening and a transaction answer DatabaseSqliteResult.ts's result; a
 * statement inside work throws a DatabaseSqliteFailureError, which unwinds the work and its transaction, and the
 * transaction answers that failure as its value.
 */

// Dependencies - Nexus
import { defineCapability } from '@nexus/source/capabilities/Capability';
import type {
    DatabaseSqliteFailureInterface,
    DatabaseSqliteResultType,
} from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';
import {
    DatabaseSqliteFailureError,
    isDatabaseSqliteFailureError,
} from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';
import type { DatabaseSqliteStatementTextInterface } from '@nexus/source/databases/database-sqlite/DatabaseSqliteStatementText';
import { readStatementText } from '@nexus/source/databases/database-sqlite/DatabaseSqliteStatementText';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { BugError } from '@nexus/source/errors/Bug';
import { type CheckableType, guardFromCheckable } from '@nexus/source/validation/Guard';

// A value SQLite stores and hands back. A blob is a Uint8Array in every world, never a Buffer.
export type DatabaseSqliteValueType = null | number | bigint | string | Uint8Array;

// Values a statement's named parameters take, by their bare names: { id } for @id, :id or $id.
export type DatabaseSqliteNamedValuesType = Readonly<Record<string, DatabaseSqliteValueType>>;

// What one call binds, in order: the named values first, when its SQL names any, then each positional value.
export type DatabaseSqliteBindingType = DatabaseSqliteValueType | DatabaseSqliteNamedValuesType;

// A row as an engine hands it, a plain object of its columns, before a schema says what it holds.
export type DatabaseSqliteRowType = Readonly<Record<string, DatabaseSqliteValueType>>;

// How a transaction takes the write lock: Immediate as it opens, so it waits the busy timeout like any write, or
// Deferred at its first write, which fails at once when another connection wrote since its first read.
export type DatabaseSqliteTransactionModeType = 'Immediate' | 'Deferred';

// How hard a commit waits for the disk, SQLite's synchronous: Normal, Full, or Off for a load that can be run again.
export type DatabaseSqliteDurabilityType = 'Normal' | 'Full' | 'Off';

// The values one call binds, checked and split as an adapter's statement takes them.
export interface DatabaseSqliteBoundValuesInterface {
    readonly named: DatabaseSqliteNamedValuesType | undefined;
    readonly positional: readonly DatabaseSqliteValueType[];
}

// What a write did: how many rows it changed, and the rowid of the row it inserted last.
export interface DatabaseSqliteWriteResultInterface {
    readonly changes: number;
    readonly lastInsertRowid: number | bigint;
}

// One prepared statement as a world runs it. Each call throws a DatabaseSqliteFailureError when the engine says no.
export interface DatabaseSqliteStatementAdapterInterface {
    readonly run: (values: DatabaseSqliteBoundValuesInterface) => DatabaseSqliteWriteResultInterface;
    // The first row, as a plain object whose blobs are Uint8Arrays, or undefined when there is none.
    readonly get: (values: DatabaseSqliteBoundValuesInterface) => DatabaseSqliteRowType | undefined;
    readonly all: (values: DatabaseSqliteBoundValuesInterface) => readonly DatabaseSqliteRowType[];
}

// One open connection as a world provides it. Each call throws a DatabaseSqliteFailureError when the engine says no.
export interface DatabaseSqliteConnectionAdapterInterface {
    readonly path: string;
    readonly prepare: (sql: string) => DatabaseSqliteStatementAdapterInterface;
    // Runs SQL that answers no rows, any number of statements.
    readonly execute: (sql: string) => void;
    /*
     * Runs work inside one transaction, taking the lock as mode says, or inside a savepoint when a transaction is
     * already open, which the outer one commits. It commits what work returns and rolls back when work throws,
     * throwing on what work threw.
     */
    readonly transaction: <Result>(work: () => Result, mode: DatabaseSqliteTransactionModeType) => Result;
    readonly inTransaction: () => boolean;
    // The whole database as the bytes of a SQLite file, one consistent image of what is committed, as SQLite's
    // sqlite3_serialize gives it.
    readonly serialize: () => Uint8Array;
    readonly isOpen: () => boolean;
    readonly close: () => void;
    /*
     * Whether the world decides how the database is stored and refuses to have it set, as a Durable Object's does: the
     * write-ahead log, how hard a commit waits for the disk, and the page cache. DatabaseSqlite.open then leaves them
     * as the world keeps them, rather than failing on a setting it may not make.
     */
    readonly fixesStorageSettings: boolean;
}

// How a world opens a database: what only the world can do as it opens, the rest set on the connection afterward.
export interface DatabaseSqliteAdapterOpenOptionsInterface {
    // Opens for reading only, refusing a database that isn't there.
    readonly readOnly: boolean;
    // Refuses a database that isn't there rather than making an empty one.
    readonly mustExist: boolean;
    // Makes the database's directory first when it is missing, where a world keeps databases in directories.
    readonly createDirectory: boolean;
    // How long a write waits for another connection's lock before it fails Busy.
    readonly busyTimeoutInMilliseconds: number;
    // SQLite extensions to load into the connection before anything runs, each a loadable library's path.
    readonly extensionPaths: readonly string[];
}

// The databases a world provides: opening the one at a path.
export interface DatabaseSqliteAdapterInterface {
    readonly open: (
        path: string,
        options: DatabaseSqliteAdapterOpenOptionsInterface,
    ) => DatabaseSqliteResultType<{ readonly connection: DatabaseSqliteConnectionAdapterInterface }>;
}

const databases = defineCapability<DatabaseSqliteAdapterInterface>('DatabaseSqlite', function(environment) {
    return environment.databaseSqlite;
});

// The database this work was handed, the innermost when runs nest, or the entered environment's outside every run.
export function currentDatabaseSqlite(): DatabaseSqliteAdapterInterface {
    return databases.currentAdapter();
}

// Runs work, and everything it awaits or schedules, against databaseSqlite, answering what work answers.
export function runWithDatabaseSqlite<Result>(
    databaseSqlite: DatabaseSqliteAdapterInterface,
    work: () => Result,
): Result {
    return runWithEnvironment({ databaseSqlite }, work);
}

// How DatabaseSqlite.open opens a database. Each absent option is the house's own choice, said beside it.
export interface DatabaseSqliteOpenOptionsInterface {
    // Absent is false. A read-only database is opened as it stands: no write-ahead log is set on it.
    readonly readOnly?: boolean;
    // Absent is false; a read-only open must find the database whatever this says.
    readonly mustExist?: boolean;
    // Absent is false: a database whose directory is missing fails CannotOpen.
    readonly createDirectory?: boolean;
    // Absent is 15,000: long enough for a migrate or a large sync another process runs to finish, short enough that a
    // write waiting on a stuck one fails rather than hangs, since every wait here holds the thread.
    readonly busyTimeoutInMilliseconds?: number;
    // Absent is true, and false turns them off rather than leaving them as an engine was compiled.
    readonly foreignKeys?: boolean;
    // Absent is Normal: a commit in the write-ahead log survives a crash of the program, and a power cut can lose the
    // last few, which is what the house's stores have run at. A world that fixes its storage settings keeps its own.
    readonly durability?: DatabaseSqliteDurabilityType;
    // Absent is true: readers never wait on a writer, which a database many processes share needs. A world that fixes
    // its storage settings keeps its own.
    readonly writeAheadLog?: boolean;
    // Absent is none.
    readonly extensionPaths?: readonly string[];
}

const defaultBusyTimeoutInMilliseconds = 15_000;

// The page cache each connection keeps, in SQLite's spelling for kibibytes: negative. 16 MB, better-sqlite3's own.
const pageCacheInKibibytes = -16_000;

// How many prepared statements a connection keeps, the least recently used given up first beyond it.
const statementCacheSize = 500;

// What SQLite's synchronous pragma is set to for each durability.
const synchronousSettings: Readonly<Record<DatabaseSqliteDurabilityType, string>> = {
    Normal: 'NORMAL',
    Full: 'FULL',
    Off: 'OFF',
};

// A pragma's name, and a value set on one: words and numbers only, since both are written into the SQL as they are.
const pragmaName = /^[A-Za-z_][A-Za-z0-9_]*$/u;
const pragmaValue = /^-?[A-Za-z0-9_]+$/u;

// A connection as callers reach it: checked reads and writes, transactions and pragmas, over one adapter connection.
export interface DatabaseSqliteConnectionInterface {
    // The database's path as it was opened.
    readonly path: string;
    // Every row the query returns for these values, each checked against isRow, a schema or a guard.
    readonly read: <Row>(sql: string, isRow: CheckableType<Row>, ...values: DatabaseSqliteBindingType[]) => Row[];
    // The first row the query returns for these values, checked against isRow, or undefined when it returns none.
    readonly readFirst: <Row>(
        sql: string,
        isRow: CheckableType<Row>,
        ...values: DatabaseSqliteBindingType[]
    ) => Row | undefined;
    // Runs one statement that answers no rows.
    readonly write: (sql: string, ...values: DatabaseSqliteBindingType[]) => DatabaseSqliteWriteResultInterface;
    // Runs SQL that binds nothing and answers no rows, any number of statements, as a schema's creation is written.
    readonly execute: (sql: string) => void;
    // The value a pragma reads as, its first row's first column, or undefined when it answers no row.
    readonly pragma: (name: string) => DatabaseSqliteValueType | undefined;
    readonly setPragma: (name: string, value: string | number) => void;
    /*
     * Runs work inside one transaction, Immediate unless mode says otherwise, or inside a savepoint when one is open:
     * everything it writes lands together or not at all. Answers what work returned, or the failure a statement in it
     * threw, rolled back. Anything else work throws is thrown on, after the rollback. Work is synchronous: one that
     * answers a promise is rolled back and refused, since its awaits would run after the commit.
     */
    readonly transaction: <Result>(
        work: () => Result,
        mode?: DatabaseSqliteTransactionModeType,
    ) => DatabaseSqliteResultType<{ readonly value: Result }>;
    readonly inTransaction: () => boolean;
    // The whole database as the bytes of a SQLite file, for a snapshot: one consistent image of what is committed.
    readonly serialize: () => Uint8Array;
    readonly isOpen: () => boolean;
    readonly close: () => void;
}

// A statement kept on a connection, with what its text asks to be bound.
interface PreparedStatementInterface {
    readonly statement: DatabaseSqliteStatementAdapterInterface;
    readonly text: DatabaseSqliteStatementTextInterface;
}

// The statement's SQL on one line, as a refusal quotes it.
function oneLine(sql: string): string {
    return sql.replace(/\s+/gu, ' ').trim();
}

// Whether value is one SQLite stores: null, a number, a bigint, a string or a Uint8Array.
function isDatabaseSqliteValue(value: unknown): value is DatabaseSqliteValueType {
    return (
        value === null ||
        typeof value === 'number' ||
        typeof value === 'bigint' ||
        typeof value === 'string' ||
        value instanceof Uint8Array
    );
}

// Whether a binding is the named values rather than one positional value.
function isNamedValues(binding: DatabaseSqliteBindingType): binding is DatabaseSqliteNamedValuesType {
    return typeof binding === 'object' && binding !== null && !(binding instanceof Uint8Array);
}

// Whether what work answered is a promise, or any value awaiting would wait on.
function isThenable(value: unknown): boolean {
    return (
        (typeof value === 'object' || typeof value === 'function') &&
        value !== null &&
        'then' in value &&
        typeof value.then === 'function'
    );
}

/*
 * The values one call binds, checked against what the statement's text asks for, split as an adapter takes them. A
 * mismatch is the calling code's defect, never the world's, so it throws a BugError naming the statement.
 */
function boundValues(
    sql: string,
    text: DatabaseSqliteStatementTextInterface,
    bindings: readonly DatabaseSqliteBindingType[],
): DatabaseSqliteBoundValuesInterface {
    const refuse = function(problem: string): never {
        throw new BugError(`${problem}, in "${oneLine(sql)}"`);
    };
    let named: DatabaseSqliteNamedValuesType | undefined;
    const positional: DatabaseSqliteValueType[] = [];
    bindings.forEach(function(binding, index) {
        if(isNamedValues(binding)) {
            if(index !== 0) {
                refuse('named values come first in a call, before any positional value, and once');
            }
            named = binding;
            return;
        }
        if(!isDatabaseSqliteValue(binding)) {
            refuse(`a value bound is null, a number, a bigint, a string or a Uint8Array, not ${typeof binding}`);
        }
        positional.push(binding);
    });
    if(named === undefined && text.namedParameters.length > 0) {
        refuse(
            `the statement names ${text.namedParameters.map((name) => `@${name}`).join(', ')}, and no named values were given`,
        );
    }
    if(named !== undefined) {
        const given = named;
        for(const name of text.namedParameters) {
            if(!Object.hasOwn(given, name)) {
                refuse(`the named values have no ${name} for @${name}`);
            }
        }
        for(const [name, value] of Object.entries(given)) {
            if(!text.namedParameters.includes(name)) {
                refuse(`the named values have ${name}, which the statement doesn't name`);
            }
            if(!isDatabaseSqliteValue(value)) {
                refuse(
                    `${name} is bound to a ${typeof value}; a value is null, a number, a bigint, a string or a Uint8Array`,
                );
            }
        }
    }
    if(positional.length !== text.positionalCount) {
        refuse(
            `the statement takes ${String(text.positionalCount)} positional value(s), and ${String(positional.length)} were given`,
        );
    }
    return { named, positional };
}

// The error for a row that doesn't match, naming the query on one line.
function rowShapeError(sql: string): Error {
    return new Error(`A row read by "${oneLine(sql)}" does not have the columns its guard expects.`);
}

// The connection callers reach over an adapter's: values checked, statements kept, rows checked, transactions nested.
function connectionOver(connection: DatabaseSqliteConnectionAdapterInterface): DatabaseSqliteConnectionInterface {
    const statements = new Map<string, PreparedStatementInterface>();

    // Refuses a call on a closed connection the same way in every world, before an engine answers it in its own.
    const requireOpen = function(): void {
        if(!connection.isOpen()) {
            throw new DatabaseSqliteFailureError({
                outcome: 'Failure',
                failure: 'Closed',
                message: `${connection.path}: the connection is closed`,
                path: connection.path,
                code: undefined,
            });
        }
    };

    // The statement for sql, prepared the first time it is asked for and kept, the most recently used last.
    const prepared = function(sql: string): PreparedStatementInterface {
        requireOpen();
        const kept = statements.get(sql);
        if(kept !== undefined) {
            statements.delete(sql);
            statements.set(sql, kept);
            return kept;
        }
        const text = readStatementText(sql);
        if(text.holdsMoreThanOneStatement) {
            throw new BugError(
                `a read or a write runs one statement, and "${oneLine(sql)}" holds more; execute runs several`,
            );
        }
        const made = { statement: connection.prepare(sql), text };
        statements.set(sql, made);
        if(statements.size > statementCacheSize) {
            const leastRecent = statements.keys().next();
            if(leastRecent.done !== true) {
                statements.delete(leastRecent.value);
            }
        }
        return made;
    };

    const read = function<Row>(sql: string, isRow: CheckableType<Row>, ...values: DatabaseSqliteBindingType[]): Row[] {
        const kept = prepared(sql);
        const isCheckedRow = guardFromCheckable(isRow);
        const rows: Row[] = [];
        for(const row of kept.statement.all(boundValues(sql, kept.text, values))) {
            if(!isCheckedRow(row)) {
                throw rowShapeError(sql);
            }
            rows.push(row);
        }
        return rows;
    };

    const readFirst = function<Row>(
        sql: string,
        isRow: CheckableType<Row>,
        ...values: DatabaseSqliteBindingType[]
    ): Row | undefined {
        const kept = prepared(sql);
        const row = kept.statement.get(boundValues(sql, kept.text, values));
        if(row === undefined) {
            return undefined;
        }
        if(!guardFromCheckable(isRow)(row)) {
            throw rowShapeError(sql);
        }
        return row;
    };

    const execute = function(sql: string): void {
        requireOpen();
        connection.execute(sql);
    };

    return {
        path: connection.path,
        read,
        readFirst,
        write: function(sql, ...values) {
            const kept = prepared(sql);
            return kept.statement.run(boundValues(sql, kept.text, values));
        },
        execute,
        pragma: function(name) {
            if(!pragmaName.test(name)) {
                throw new BugError(`a pragma is named with letters, digits and underscores, not "${name}"`);
            }
            const kept = prepared(`PRAGMA ${name}`);
            const row = kept.statement.get({ named: undefined, positional: [] });
            return row === undefined ? undefined : Object.values(row)[0];
        },
        setPragma: function(name, value) {
            const written = String(value);
            if(!pragmaName.test(name) || !pragmaValue.test(written)) {
                throw new BugError(`a pragma is set by name to a word or a number, not ${name} = ${written}`);
            }
            execute(`PRAGMA ${name} = ${written}`);
        },
        transaction: function<Result>(
            work: () => Result,
            mode: DatabaseSqliteTransactionModeType = 'Immediate',
        ): DatabaseSqliteResultType<{ readonly value: Result }> {
            try {
                requireOpen();
                const value = connection.transaction(function() {
                    const answered = work();
                    if(isThenable(answered)) {
                        throw new BugError(
                            "a transaction's work is synchronous, and this work answered a promise, so it was rolled " +
                                'back: its awaits would have run after the commit',
                        );
                    }
                    return answered;
                }, mode);
                return { outcome: 'Success', value };
            }
            catch(error) {
                if(isDatabaseSqliteFailureError(error)) {
                    return error.failure;
                }
                throw error;
            }
        },
        inTransaction: function() {
            return connection.isOpen() && connection.inTransaction();
        },
        serialize: function() {
            requireOpen();
            return connection.serialize();
        },
        isOpen: function() {
            return connection.isOpen();
        },
        close: function() {
            statements.clear();
            if(connection.isOpen()) {
                connection.close();
            }
        },
    };
}

/*
 * Sets the house's opening policy on a connection just opened, answering the failure that stopped it, if one did. A
 * world that fixes how its database is stored has only its foreign keys set.
 */
function applyOpeningPolicy(
    connection: DatabaseSqliteConnectionInterface,
    options: DatabaseSqliteOpenOptionsInterface,
    fixesStorageSettings: boolean,
): DatabaseSqliteFailureInterface | undefined {
    try {
        if(!fixesStorageSettings && options.readOnly !== true && options.writeAheadLog !== false) {
            connection.setPragma('journal_mode', 'WAL');
        }
        connection.setPragma('foreign_keys', options.foreignKeys === false ? 'OFF' : 'ON');
        if(!fixesStorageSettings) {
            connection.setPragma('synchronous', synchronousSettings[options.durability ?? 'Normal']);
            connection.setPragma('cache_size', pageCacheInKibibytes);
        }
        return undefined;
    }
    catch(error) {
        if(isDatabaseSqliteFailureError(error)) {
            return error.failure;
        }
        throw error;
    }
}

// The database as callers reach it.
export interface DatabaseSqliteInterface {
    // A connection to the database at path in the database in effect, the caller's to close, or why it couldn't open.
    readonly open: (
        path: string,
        options?: DatabaseSqliteOpenOptionsInterface,
    ) => DatabaseSqliteResultType<{ readonly connection: DatabaseSqliteConnectionInterface }>;
}

/**
 * The DatabaseSqlite capability: DatabaseSqlite.open(path) answers a connection to the database at path, in the
 * database in effect.
 *
 * @example
 * const opened = DatabaseSqlite.open(storePath, { createDirectory: true });
 * if(opened.outcome === 'Failure') return opened;
 * const rows = opened.connection.read('SELECT id FROM notes WHERE author = ?', NoteRowSchema, author);
 */
export const DatabaseSqlite: DatabaseSqliteInterface = {
    open: function(path, options = {}) {
        const readOnly = options.readOnly === true;
        const opened = currentDatabaseSqlite().open(path, {
            readOnly,
            mustExist: readOnly || options.mustExist === true,
            createDirectory: !readOnly && options.createDirectory === true,
            busyTimeoutInMilliseconds: options.busyTimeoutInMilliseconds ?? defaultBusyTimeoutInMilliseconds,
            extensionPaths: options.extensionPaths ?? [],
        });
        if(opened.outcome === 'Failure') {
            return opened;
        }
        const connection = connectionOver(opened.connection);
        const stopped = applyOpeningPolicy(connection, options, opened.connection.fixesStorageSettings);
        if(stopped !== undefined) {
            connection.close();
            return stopped;
        }
        return { outcome: 'Success', connection };
    },
};
