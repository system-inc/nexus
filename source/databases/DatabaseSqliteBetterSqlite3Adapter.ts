/*
 * The machine's own database files, through better-sqlite3: what Node's environment hands the DatabaseSqlite capability
 * (see DatabaseSqlite.ts) while the house's stores move onto the capability with their engine unchanged. When they have
 * all moved, Node's environment hands node:sqlite's files instead, and this goes, with better-sqlite3 itself.
 *
 * Nexus depends on no SQLite package. better-sqlite3 is a native addon a program installs, so this loads it the first
 * time a database opens, from this file's place in the tree, as a require here would (Modules.ts): a program that
 * installs it, as ahra does, opens its files through it, and one that doesn't is answered a failure saying so, and
 * never loads the addon at all.
 *
 * It answers what every world answers, so a test can't come to lean on what only this engine does: rows are plain
 * objects copied from the engine's, each blob a Uint8Array rather than better-sqlite3's Buffer, and the engine's errors
 * read into DatabaseSqliteResult.ts's kinds by their SQLite names. Transactions are better-sqlite3's own, which nest as
 * savepoints, so a store moved onto the capability commits as it did before. Each open makes its directory first when
 * asked, through the file system in effect, so a test's seal sees it.
 */

// Dependencies - Nexus
import type {
    DatabaseSqliteAdapterInterface,
    DatabaseSqliteBoundValuesInterface,
    DatabaseSqliteConnectionAdapterInterface,
    DatabaseSqliteRowType,
    DatabaseSqliteValueType,
} from '@nexus/source/databases/DatabaseSqlite';
import type { DatabaseSqliteFailureInterface } from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';
import {
    databaseSqliteFailure,
    DatabaseSqliteFailureError,
    databaseSqliteFailureKindOfResultCodeName,
} from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';
import { BugError } from '@nexus/source/errors/Bug';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { ModulesNativeAdapter } from '@nexus/source/system/modules/ModulesNativeAdapter';
import { isObjectRecord } from '@nexus/source/validation/Guard';

// What this calls of a better-sqlite3 statement.
interface BetterSqlite3StatementInterface {
    readonly run: (...parameters: unknown[]) => { readonly changes: number; readonly lastInsertRowid: number | bigint };
    readonly get: (...parameters: unknown[]) => unknown;
    readonly all: (...parameters: unknown[]) => unknown[];
}

// What this calls of a better-sqlite3 connection.
interface BetterSqlite3DatabaseInterface {
    readonly prepare: (sql: string) => BetterSqlite3StatementInterface;
    readonly exec: (sql: string) => unknown;
    readonly transaction: (work: () => void) => { readonly immediate: () => void; readonly deferred: () => void };
    readonly loadExtension: (path: string) => unknown;
    // A Buffer, which is a Uint8Array
    readonly serialize: () => Uint8Array;
    readonly close: () => unknown;
    readonly inTransaction: boolean;
    readonly open: boolean;
}

// better-sqlite3's constructor, with the options this passes it.
type BetterSqlite3ConstructorType = new (
    path: string,
    options: { readonly readonly: boolean; readonly fileMustExist: boolean; readonly timeout: number },
) => BetterSqlite3DatabaseInterface;

/*
 * Whether the module loaded is better-sqlite3's constructor. Its export is one function, so a function is what is
 * checked; the package's own name, asked for by this file alone, is what says the function is the constructor.
 */
function isBetterSqlite3Constructor(value: unknown): value is BetterSqlite3ConstructorType {
    return typeof value === 'function';
}

let loadedConstructor: BetterSqlite3ConstructorType | undefined;

// better-sqlite3's constructor, loaded the first time it is asked for, or the failure that kept it from loading.
function betterSqlite3(path: string): BetterSqlite3ConstructorType | DatabaseSqliteFailureInterface {
    if(loadedConstructor !== undefined) {
        return loadedConstructor;
    }
    const loaded = ModulesNativeAdapter.load('better-sqlite3', Path.moduleFile(import.meta));
    if(loaded.outcome === 'Failure') {
        return databaseSqliteFailure('Other', path, `better-sqlite3 can't be loaded: ${loaded.message}`, undefined);
    }
    if(!isBetterSqlite3Constructor(loaded.module)) {
        return databaseSqliteFailure('Other', path, 'better-sqlite3 loaded, and exports no constructor', undefined);
    }
    loadedConstructor = loaded.module;
    return loadedConstructor;
}

// An error SQLite said through better-sqlite3, its SqliteError, which names its result: `SQLITE_BUSY`.
interface SqliteErrorInterface {
    readonly message: string;
    readonly code: string;
}

// Whether error is SQLite's, rather than one of better-sqlite3's own, which say the caller's defect.
function isSqliteError(error: unknown): error is SqliteErrorInterface {
    return (
        isObjectRecord(error) &&
        typeof error.code === 'string' &&
        error.code.startsWith('SQLITE_') &&
        typeof error.message === 'string'
    );
}

// The failure a SQLite error says.
function failureOf(path: string, error: SqliteErrorInterface): DatabaseSqliteFailureInterface {
    return databaseSqliteFailure(
        databaseSqliteFailureKindOfResultCodeName(error.code),
        path,
        error.message,
        error.code,
    );
}

// Runs a call into the engine, throwing a SQLite error as the failure it says, and any other as it is.
function engineCall<Result>(path: string, call: () => Result): Result {
    try {
        return call();
    }
    catch(error) {
        if(!isSqliteError(error)) {
            throw error;
        }
        throw new DatabaseSqliteFailureError(failureOf(path, error));
    }
}

// A row as every world hands it: a plain object of the engine's columns, each blob a Uint8Array over the Buffer's bytes.
function rowOf(row: unknown): DatabaseSqliteRowType {
    if(!isObjectRecord(row)) {
        throw new BugError('better-sqlite3 read a row that is not an object');
    }
    const copied: Record<string, DatabaseSqliteValueType> = {};
    for(const [name, value] of Object.entries(row)) {
        if(value instanceof Uint8Array) {
            copied[name] =
                value.constructor === Uint8Array
                    ? value
                    : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        }
        else if(value === null || typeof value === 'number' || typeof value === 'bigint' || typeof value === 'string') {
            copied[name] = value;
        }
        else {
            throw new BugError(`better-sqlite3 read ${typeof value} for ${name}, which SQLite never stores`);
        }
    }
    return copied;
}

// The parameters a call passes better-sqlite3: its named values first when there are any, then each positional one.
function parametersOf(values: DatabaseSqliteBoundValuesInterface): unknown[] {
    return values.named === undefined ? [...values.positional] : [values.named, ...values.positional];
}

// A connection over a better-sqlite3 database already open.
function connectionOver(
    path: string,
    database: BetterSqlite3DatabaseInterface,
): DatabaseSqliteConnectionAdapterInterface {
    return {
        path,
        prepare: function(sql) {
            const statement = engineCall(path, () => database.prepare(sql));
            return {
                run: function(values) {
                    const result = engineCall(path, () => statement.run(...parametersOf(values)));
                    return { changes: result.changes, lastInsertRowid: result.lastInsertRowid };
                },
                get: function(values) {
                    const row = engineCall(path, () => statement.get(...parametersOf(values)));
                    return row === undefined ? undefined : rowOf(row);
                },
                all: function(values) {
                    return engineCall(path, () => statement.all(...parametersOf(values))).map(rowOf);
                },
            };
        },
        execute: function(sql) {
            engineCall(path, () => database.exec(sql));
        },
        transaction: function<Result>(work: () => Result, mode: 'Immediate' | 'Deferred'): Result {
            // better-sqlite3's transaction answers nothing typed, so what work returns is carried out beside it.
            let answered: { readonly value: Result } | undefined;
            const transaction = database.transaction(function() {
                answered = { value: work() };
            });
            engineCall(path, function() {
                if(mode === 'Immediate') {
                    transaction.immediate();
                }
                else {
                    transaction.deferred();
                }
            });
            if(answered === undefined) {
                throw new BugError("better-sqlite3 committed a transaction whose work didn't run");
            }
            return answered.value;
        },
        inTransaction: function() {
            return database.inTransaction;
        },
        serialize: function() {
            // A Uint8Array over the Buffer's bytes, as every world hands a database's bytes
            const bytes = engineCall(path, () => database.serialize());
            return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        },
        isOpen: function() {
            return database.open;
        },
        close: function() {
            database.close();
        },
        fixesStorageSettings: false,
    };
}

/**
 * The machine's database files, through better-sqlite3, as Node's environment hands them.
 *
 * @example
 * const opened = runWithDatabaseSqlite(DatabaseSqliteBetterSqlite3Adapter, () => DatabaseSqlite.open(path));
 */
export const DatabaseSqliteBetterSqlite3Adapter: DatabaseSqliteAdapterInterface = {
    open: function(path, options) {
        if(options.createDirectory) {
            const created = Directory.create(Path.directory(path));
            if(created.outcome === 'Failure') {
                return databaseSqliteFailure('CannotOpen', path, created.message, undefined);
            }
        }
        // better-sqlite3 refuses a missing directory itself, with a TypeError, before SQLite sees the path, where SQLite
        // would have said it can't open the file; this answers as SQLite would.
        else if(!File.exists(Path.directory(path))) {
            return databaseSqliteFailure('CannotOpen', path, 'unable to open database file', 'SQLITE_CANTOPEN');
        }
        const BetterSqlite3 = betterSqlite3(path);
        if(!isBetterSqlite3Constructor(BetterSqlite3)) {
            return BetterSqlite3;
        }
        let database: BetterSqlite3DatabaseInterface;
        try {
            database = new BetterSqlite3(path, {
                readonly: options.readOnly,
                fileMustExist: options.mustExist,
                timeout: options.busyTimeoutInMilliseconds,
            });
        }
        catch(error) {
            if(!isSqliteError(error)) {
                throw error;
            }
            return failureOf(path, error);
        }
        for(const extensionPath of options.extensionPaths) {
            try {
                database.loadExtension(extensionPath);
            }
            catch(error) {
                if(!isSqliteError(error)) {
                    throw error;
                }
                database.close();
                return failureOf(path, error);
            }
        }
        return { outcome: 'Success', connection: connectionOver(path, database) };
    },
};
