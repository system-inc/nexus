/*
 * Databases held in memory: databaseSqliteMemoryAdapter() makes a set of them, for work run against it with
 * runWithDatabaseSqlite (see DatabaseSqlite.ts), as a test that must write no file does, or a simulated world
 * (SimulatedEnvironment.ts).
 *
 * Each is SQLite itself, node:sqlite's engine on a database in memory, so the SQL a store runs is the SQL the machine
 * runs. That makes it Node's only: it buys a database with no file, fresh for each adapter, not SQL without SQLite.
 *
 * A path names one database for the adapter's life. Its first open makes it empty, and every open after reaches the
 * same one, closed connections and all, as a file stays on a disk: a store and the test reading behind it see the same
 * rows. Every connection to a path shares one engine connection, so there is no lock to wait on and no write-ahead log;
 * a test of two writers contending runs against files. A read-only connection is held to reading with SQLite's
 * query_only around each of its calls, and refuses a path nothing has opened yet, as a missing file is refused.
 *
 * node:sqlite is asked for only when the first database opens, so a world that never opens one never loads it, and on
 * Node 24, never prints its experimental warning. Rows are read as arrays and made into plain objects here, which is
 * faster than node:sqlite's own objects, whose null prototype also sets them apart from every other world's rows.
 */

// Dependencies - Node
import type * as NodeSqlite from 'node:sqlite';

// Dependencies - Nexus
import type {
    DatabaseSqliteAdapterInterface,
    DatabaseSqliteAdapterOpenOptionsInterface,
    DatabaseSqliteBoundValuesInterface,
    DatabaseSqliteConnectionAdapterInterface,
    DatabaseSqliteRowType,
    DatabaseSqliteTransactionModeType,
    DatabaseSqliteValueType,
} from '@nexus/source/databases/DatabaseSqlite';
import type { DatabaseSqliteFailureInterface } from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';
import {
    databaseSqliteFailure,
    DatabaseSqliteFailureError,
    databaseSqliteFailureKindOfResultCodeName,
    databaseSqliteResultCodeName,
    isDatabaseSqliteFailureError,
} from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';
import { BugError } from '@nexus/source/errors/Bug';
import { isObjectRecord } from '@nexus/source/validation/Guard';

// One database the adapter holds: its engine connection, and the extensions already loaded into it.
interface MemoryDatabaseInterface {
    readonly engine: NodeSqlite.DatabaseSync;
    readonly extensionPaths: Set<string>;
}

/*
 * An error node:sqlite throws for SQLite, with SQLite's numbered result. Its other errors are a caller's defect, and so
 * is the RangeError it throws for an integer beyond what a JavaScript number holds exactly, which goes on up as one.
 */
interface EngineErrorInterface {
    readonly message: string;
    readonly errcode: number;
}

// The savepoints a nested transaction opens, numbered so a savepoint inside another never shares its name.
let savepointCount = 0;

/*
 * node:sqlite's constructor. Its class is DatabaseSync on Node 24 and both DatabaseSync and Database on Node 26, where
 * DatabaseSync is a deprecated name that warns nothing, so the name both answer to is the one used.
 */
function engineConstructor(): typeof NodeSqlite.DatabaseSync {
    if(typeof process !== 'object' || typeof process.getBuiltinModule !== 'function') {
        throw new BugError('databaseSqliteMemoryAdapter runs only in Node, whose node:sqlite holds its databases');
    }
    return process.getBuiltinModule('node:sqlite').DatabaseSync;
}

// Whether error is one node:sqlite threw for SQLite.
function isEngineError(error: unknown): error is EngineErrorInterface {
    return isObjectRecord(error) && typeof error.message === 'string' && typeof error.errcode === 'number';
}

// The failure an engine error says.
function failureOf(path: string, error: EngineErrorInterface): DatabaseSqliteFailureInterface {
    const name = databaseSqliteResultCodeName(error.errcode);
    return databaseSqliteFailure(databaseSqliteFailureKindOfResultCodeName(name ?? ''), path, error.message, name);
}

// Runs a call into the engine, throwing an engine error as the failure it says, and any other as it is.
function engineCall<Result>(path: string, call: () => Result): Result {
    try {
        return call();
    }
    catch(error) {
        if(!isEngineError(error)) {
            throw error;
        }
        throw new DatabaseSqliteFailureError(failureOf(path, error));
    }
}

// Whether value is one SQLite stores, as node:sqlite reads it.
function isStoredValue(value: unknown): value is DatabaseSqliteValueType {
    return (
        value === null ||
        typeof value === 'number' ||
        typeof value === 'bigint' ||
        typeof value === 'string' ||
        value instanceof Uint8Array
    );
}

// A row node:sqlite read as an array, as a plain object keyed by its columns' names; a later column of the same name
// wins, as an object row's does in every engine.
function rowOf(names: readonly string[], values: unknown): DatabaseSqliteRowType {
    if(!Array.isArray(values)) {
        throw new BugError('node:sqlite read a row that is not an array, though it was asked for arrays');
    }
    const row: Record<string, DatabaseSqliteValueType> = {};
    names.forEach(function(name, index) {
        const value: unknown = values[index];
        if(!isStoredValue(value)) {
            throw new BugError(`node:sqlite read ${typeof value} for ${name}, which SQLite never stores`);
        }
        row[name] = value;
    });
    return row;
}

// Runs a statement with its values, its named values first when there are any, as node:sqlite takes them.
function runBound(
    statement: NodeSqlite.StatementSync,
    values: DatabaseSqliteBoundValuesInterface,
): ReturnType<NodeSqlite.StatementSync['run']> {
    return values.named === undefined
        ? statement.run(...values.positional)
        : statement.run(values.named, ...values.positional);
}

// The first row a statement reads with its values, as runBound binds them.
function getBound(statement: NodeSqlite.StatementSync, values: DatabaseSqliteBoundValuesInterface): unknown {
    return values.named === undefined
        ? statement.get(...values.positional)
        : statement.get(values.named, ...values.positional);
}

// Every row a statement reads with its values, as runBound binds them.
function allBound(statement: NodeSqlite.StatementSync, values: DatabaseSqliteBoundValuesInterface): readonly unknown[] {
    return values.named === undefined
        ? statement.all(...values.positional)
        : statement.all(values.named, ...values.positional);
}

// Runs SQL that answers nothing on the engine, throwing what it threw as the failure it says.
function executeOn(engine: NodeSqlite.DatabaseSync, path: string, sql: string): void {
    engineCall(path, function() {
        engine.exec(sql);
    });
}

// Runs work in one transaction, or a savepoint inside the one already open, in SQL, as SQLite's own engines take it.
function sqlTransaction<Result>(
    engine: NodeSqlite.DatabaseSync,
    path: string,
    work: () => Result,
    mode: DatabaseSqliteTransactionModeType,
): Result {
    if(engine.isTransaction) {
        savepointCount += 1;
        const savepoint = `nexus_savepoint_${String(savepointCount)}`;
        executeOn(engine, path, `SAVEPOINT ${savepoint}`);
        try {
            const value = work();
            executeOn(engine, path, `RELEASE ${savepoint}`);
            return value;
        }
        catch(error) {
            executeOn(engine, path, `ROLLBACK TO ${savepoint}`);
            executeOn(engine, path, `RELEASE ${savepoint}`);
            throw error;
        }
    }
    executeOn(engine, path, mode === 'Immediate' ? 'BEGIN IMMEDIATE' : 'BEGIN DEFERRED');
    try {
        const value = work();
        executeOn(engine, path, 'COMMIT');
        return value;
    }
    catch(error) {
        // SQLite rolls a transaction back itself on some failures, a full disk among them, and leaves none to end.
        if(engine.isTransaction) {
            executeOn(engine, path, 'ROLLBACK');
        }
        throw error;
    }
}

// Loads the extension at extensionPath into the engine, answering the failure that stopped it, if one did. Loading is
// allowed only for the load, so SQL run later can't load one of its own.
function loadExtension(
    engine: NodeSqlite.DatabaseSync,
    path: string,
    extensionPath: string,
): DatabaseSqliteFailureInterface | undefined {
    engine.enableLoadExtension(true);
    try {
        engineCall(path, function() {
            engine.loadExtension(extensionPath);
        });
        return undefined;
    }
    catch(error) {
        if(!isDatabaseSqliteFailureError(error)) {
            throw error;
        }
        return error.failure;
    }
    finally {
        engine.enableLoadExtension(false);
    }
}

// A connection to database, held to reading when it was opened read-only, until it is closed.
function connectionTo(
    database: MemoryDatabaseInterface,
    path: string,
    options: DatabaseSqliteAdapterOpenOptionsInterface,
): DatabaseSqliteConnectionAdapterInterface {
    let open = true;
    // Runs a call for this connection, held to reading when it was opened read-only.
    const asOpened = function<Result>(call: () => Result): Result {
        if(!options.readOnly) {
            return engineCall(path, call);
        }
        database.engine.exec('PRAGMA query_only = ON');
        try {
            return engineCall(path, call);
        }
        finally {
            database.engine.exec('PRAGMA query_only = OFF');
        }
    };
    return {
        path,
        prepare: function(sql) {
            const statement = engineCall(path, function() {
                return database.engine.prepare(sql);
            });
            statement.setReturnArrays(true);
            // The columns' names, read as the statement runs, since a schema change can change what * names
            const names = function(): string[] {
                return statement.columns().map(function(column) {
                    return column.name;
                });
            };
            return {
                run: function(values) {
                    const result = asOpened(function() {
                        return runBound(statement, values);
                    });
                    return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
                },
                get: function(values) {
                    const row = asOpened(function() {
                        return getBound(statement, values);
                    });
                    return row === undefined ? undefined : rowOf(names(), row);
                },
                all: function(values) {
                    const rows = asOpened(function() {
                        return allBound(statement, values);
                    });
                    const columnNames = names();
                    return rows.map(function(row) {
                        return rowOf(columnNames, row);
                    });
                },
            };
        },
        execute: function(sql) {
            asOpened(function() {
                database.engine.exec(sql);
            });
        },
        transaction: function(work, mode) {
            return sqlTransaction(database.engine, path, work, mode);
        },
        inTransaction: function() {
            return database.engine.isTransaction;
        },
        serialize: function() {
            // node:sqlite serializes from Node 26.1; its types say so for every Node, so the method is looked for here
            const serializes: unknown = Reflect.get(database.engine, 'serialize');
            if(typeof serializes !== 'function') {
                throw new BugError(
                    `a database in memory is serialized on Node 26.1 or later, and this is ${process.version}`,
                );
            }
            return engineCall(path, function() {
                return database.engine.serialize();
            });
        },
        isOpen: function() {
            return open;
        },
        close: function() {
            open = false;
        },
        fixesStorageSettings: false,
    };
}

/**
 * A set of databases held in memory, each made empty by its path's first open.
 *
 * @example
 * runWithDatabaseSqlite(databaseSqliteMemoryAdapter(), function() {
 *     const store = new NotesStore('/notes.db');
 * });
 */
export function databaseSqliteMemoryAdapter(): DatabaseSqliteAdapterInterface {
    const held = new Map<string, MemoryDatabaseInterface>();

    // The database at path, made empty now when nothing has opened it yet.
    const databaseAt = function(
        path: string,
        options: DatabaseSqliteAdapterOpenOptionsInterface,
    ): MemoryDatabaseInterface | DatabaseSqliteFailureInterface {
        const existing = held.get(path);
        if(existing !== undefined) {
            return existing;
        }
        if(options.mustExist) {
            return databaseSqliteFailure('CannotOpen', path, 'unable to open database file', 'SQLITE_CANTOPEN');
        }
        const made = {
            engine: new (engineConstructor())(':memory:', {
                allowExtension: true,
                timeout: options.busyTimeoutInMilliseconds,
            }),
            extensionPaths: new Set<string>(),
        };
        made.engine.enableLoadExtension(false);
        held.set(path, made);
        return made;
    };

    return {
        open: function(path, options) {
            const database = databaseAt(path, options);
            if('outcome' in database) {
                return database;
            }
            for(const extensionPath of options.extensionPaths) {
                if(!database.extensionPaths.has(extensionPath)) {
                    const stopped = loadExtension(database.engine, path, extensionPath);
                    if(stopped !== undefined) {
                        return stopped;
                    }
                    database.extensionPaths.add(extensionPath);
                }
            }
            return { outcome: 'Success', connection: connectionTo(database, path, options) };
        },
    };
}
