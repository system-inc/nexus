/*
 * A Durable Object's own database, through its storage's SQL: databaseSqliteDurableObjectAdapter(ctx.storage, path)
 * is what a Durable Object hands its work with runWithDatabaseSqlite (see DatabaseSqlite.ts), so a store written
 * against the capability runs in a Worker as it runs on a machine's files. Its calls are synchronous, as the
 * capability's are, so nothing else runs between a transaction's statements.
 *
 * A Durable Object holds exactly one database, always there. The adapter is made with the path its work opens it by,
 * and answers CannotOpen for any other, so two stores can't share one database without saying so. There is no other
 * connection to wait on: a transaction's mode changes nothing, no call ever fails Busy, and a busy timeout, a missing
 * directory and a database that must exist mean nothing here. The object refuses the rest of what an open can ask, so
 * the adapter answers each as a failure saying why: a read-only open (nothing holds a connection to reading alone, so
 * a caller that wants it keeps to reading itself), and an extension to load (FTS5, JSON and math functions are built
 * in). The object decides how its database is stored, refusing the write-ahead log, synchronous and cache_size from
 * SQL, so DatabaseSqlite.open leaves those to it. Its foreign keys are on, and turning them off does nothing once the
 * object's event has touched SQLite; defer_foreign_keys is what relaxes them.
 *
 * How the object's SQL differs, and what the adapter does about it:
 * - It binds by number alone, so named values go to the numbers SQLite gives their names, read from the statement's
 *   text (DatabaseSqliteStatementText.ts's parameterSlots).
 * - It binds every number as a real, a floating-point value, a whole one too, since it has no way to bind an integer.
 *   An `INTEGER` or `NUMERIC` column turns a whole real back into an integer, so most stores never see it, but a
 *   `TEXT` column stores 1 as '1.0', an untyped column keeps a real, 7 / ? is 3.5, and typeof(?) is 'real'. Nothing here
 *   can change it; a store that keeps whole numbers as text binds them as strings.
 * - It binds no bigint, so one that a number holds exactly binds as that number, and a larger one is refused as the
 *   caller's defect. It reads integers back as numbers, exact to 2^53, and rounded past it.
 * - It reads a blob as an ArrayBuffer, which is read here as a Uint8Array, as every world hands blobs.
 * - Its cursor says nothing of what a write changed, so a write is followed by SQLite's changes() and
 *   last_insert_rowid(), as better-sqlite3 reads them.
 * - It runs a transaction as a savepoint through transactionSync, which nests, and refuses `BEGIN` and `SAVEPOINT` in SQL.
 *   It keeps every event inside a transaction of its own, so whether one is open is counted here, from the
 *   transactions this adapter began.
 * - It throws a plain Error whose message ends with SQLite's names for the result, "UNIQUE constraint failed:
 *   notes.body: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_UNIQUE)", which is read into DatabaseSqliteResult.ts's
 *   kinds. An error with no such names is the object refusing a caller's defect, and goes on up as it is.
 * - It has no way to serialize the database; a Durable Object's snapshot is its point-in-time bookmark instead.
 *
 * Nexus has no Cloudflare types, so the storage is typed by the few members used, which a Durable Object's
 * ctx.storage has. It loads nothing built into Node.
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
import type { DatabaseSqliteStatementTextInterface } from '@nexus/source/databases/database-sqlite/DatabaseSqliteStatementText';
import { readStatementText } from '@nexus/source/databases/database-sqlite/DatabaseSqliteStatementText';
import { BugError } from '@nexus/source/errors/Bug';
import { isObjectRecord } from '@nexus/source/validation/Guard';

// A value a Durable Object's SQL binds, as Cloudflare's SqlStorage takes it.
export type DurableObjectSqlBindingExternalType = ArrayBuffer | ArrayBufferView | string | number | null;

// What this reads of a Durable Object's SQL cursor, Cloudflare's SqlStorageCursor.
export interface DurableObjectSqlCursorExternalInterface {
    readonly next: () => { readonly done?: boolean; readonly value?: Readonly<Record<string, unknown>> };
    readonly toArray: () => readonly Readonly<Record<string, unknown>>[];
    // Ends a cursor read only in part, so its statement is free to run again; the runtime has it, and workers-types
    // leaves it out.
    readonly close?: () => void;
}

// What this calls of a Durable Object's SQL, Cloudflare's SqlStorage.
export interface DurableObjectSqlStorageExternalInterface {
    readonly exec: (
        query: string,
        ...bindings: DurableObjectSqlBindingExternalType[]
    ) => DurableObjectSqlCursorExternalInterface;
}

// What this calls of a Durable Object's storage, ctx.storage.
export interface DurableObjectStorageExternalInterface {
    readonly sql: DurableObjectSqlStorageExternalInterface;
    readonly transactionSync: <Result>(closure: () => Result) => Result;
}

// SQLite's names for a result at the end of the object's message, after what SQLite said: "...: SQLITE_CONSTRAINT
// (extended: SQLITE_CONSTRAINT_UNIQUE)".
const engineMessage = /^(?<said>[\s\S]*): (?<primary>SQLITE_[A-Z]+)(?: \(extended: (?<extended>SQLITE_[A-Z_]+)\))?$/u;

/*
 * What the object throws from transactionSync when a statement failed in a way that rolled its whole event back (a
 * full disk, a device error, no memory), even where work caught that statement's failure.
 */
const criticalErrorMessage = 'Cannot commit transaction due to an earlier SQL critical error';

// What a write changed, read after it.
const writeFactsSql = 'SELECT changes() AS changes, last_insert_rowid() AS lastInsertRowid';

// What a plain Error says, the kind the object throws, or undefined for anything else, a BugError or a failure among
// them, whose names are their own.
function plainErrorMessage(error: unknown): string | undefined {
    return isObjectRecord(error) && error.name === 'Error' && typeof error.message === 'string'
        ? error.message
        : undefined;
}

// Whether error is one the object threw for SQLite, its message ending with SQLite's names for the result.
function isEngineError(error: unknown): boolean {
    return engineMessage.test(plainErrorMessage(error) ?? '');
}

// Whether error is the object refusing to commit after a critical error.
function isCriticalError(error: unknown): boolean {
    return plainErrorMessage(error) === criticalErrorMessage;
}

// The failure an engine error says.
function failureOf(path: string, error: unknown): DatabaseSqliteFailureInterface {
    const message = plainErrorMessage(error) ?? '';
    const groups = engineMessage.exec(message)?.groups;
    const code = groups?.extended ?? groups?.primary;
    if(groups?.said === undefined || code === undefined) {
        throw new BugError(`"${message}" was read as an engine error, and names no result`);
    }
    return databaseSqliteFailure(databaseSqliteFailureKindOfResultCodeName(code), path, groups.said, code);
}

// Runs a call into the object, throwing an engine error as the failure it says, and any other as it is.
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

// A value as the object binds it: a bigint as the number that holds it exactly, refused where none does.
function bindingOf(value: DatabaseSqliteValueType, sql: string): DurableObjectSqlBindingExternalType {
    if(typeof value !== 'bigint') {
        return value;
    }
    if(value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
        throw new BugError(
            `a Durable Object binds a bigint as a number, which can't hold ${String(value)} exactly, in "${sql}"`,
        );
    }
    return Number(value);
}

// The values a call binds, in the order SQLite numbers the statement's parameters.
function bindingsOf(
    sql: string,
    text: DatabaseSqliteStatementTextInterface,
    values: DatabaseSqliteBoundValuesInterface,
): DurableObjectSqlBindingExternalType[] {
    return text.parameterSlots.map(function(slot, index) {
        if(slot.kind === 'Unbound') {
            return null;
        }
        const value = slot.kind === 'Named' ? values.named?.[slot.name] : values.positional[slot.position - 1];
        if(value === undefined) {
            // DatabaseSqlite.ts checks every call's values against the same text before an adapter sees them
            throw new BugError(`no value was given for parameter ${String(index + 1)}, in "${sql}"`);
        }
        return bindingOf(value, sql);
    });
}

// A row as every world hands it: a plain object of its columns, each blob a Uint8Array over the bytes read.
function rowOf(row: Readonly<Record<string, unknown>>): DatabaseSqliteRowType {
    const copied: Record<string, DatabaseSqliteValueType> = {};
    for(const [name, value] of Object.entries(row)) {
        if(value instanceof ArrayBuffer) {
            copied[name] = new Uint8Array(value);
        }
        else if(value === null || typeof value === 'number' || typeof value === 'string') {
            copied[name] = value;
        }
        else {
            throw new BugError(`a Durable Object read ${typeof value} for ${name}, which its SQL never answers`);
        }
    }
    return copied;
}

/**
 * A Durable Object's database, reached at path, as a Durable Object hands it to its work.
 *
 * @example
 * const databases = databaseSqliteDurableObjectAdapter(ctx.storage, '/chat.db');
 * runWithDatabaseSqlite(databases, () => new ChatStore('/chat.db'));
 */
export function databaseSqliteDurableObjectAdapter(
    storage: DurableObjectStorageExternalInterface,
    path: string,
): DatabaseSqliteAdapterInterface {
    // How deep the transactions this adapter began are nested, shared by every connection, since all reach one database.
    let transactionDepth = 0;

    // A connection to the object's database, until it is closed.
    const connection = function(): DatabaseSqliteConnectionAdapterInterface {
        let open = true;
        return {
            path,
            prepare: function(sql) {
                const text = readStatementText(sql);
                const execute = function(
                    values: DatabaseSqliteBoundValuesInterface,
                ): DurableObjectSqlCursorExternalInterface {
                    const bindings = bindingsOf(sql, text, values);
                    return engineCall(path, () => storage.sql.exec(sql, ...bindings));
                };
                return {
                    run: function(values) {
                        const cursor = execute(values);
                        // Read whole, so a write that returns its rows has finished before what it changed is read
                        engineCall(path, () => cursor.toArray());
                        const facts = engineCall(path, () => storage.sql.exec(writeFactsSql).toArray())[0];
                        if(
                            !isObjectRecord(facts) ||
                            typeof facts.changes !== 'number' ||
                            typeof facts.lastInsertRowid !== 'number'
                        ) {
                            throw new BugError("a Durable Object didn't read what a write changed as numbers");
                        }
                        return { changes: facts.changes, lastInsertRowid: facts.lastInsertRowid };
                    },
                    get: function(values) {
                        const cursor = execute(values);
                        const first = engineCall(path, () => cursor.next());
                        cursor.close?.();
                        return first.done === true || first.value === undefined ? undefined : rowOf(first.value);
                    },
                    all: function(values) {
                        const cursor = execute(values);
                        return engineCall(path, () => cursor.toArray()).map(rowOf);
                    },
                };
            },
            execute: function(sql) {
                engineCall(path, () => storage.sql.exec(sql).toArray());
            },
            transaction: function(work) {
                transactionDepth += 1;
                try {
                    return storage.transactionSync(work);
                }
                catch(error) {
                    // What work threw goes on up as it is; only the object's own refusal to commit is read here.
                    if(!isCriticalError(error)) {
                        throw error;
                    }
                    throw new DatabaseSqliteFailureError(
                        databaseSqliteFailure('Other', path, criticalErrorMessage, undefined),
                    );
                }
                finally {
                    transactionDepth -= 1;
                }
            },
            inTransaction: function() {
                return transactionDepth > 0;
            },
            serialize: function() {
                throw new BugError(
                    `${path}: a Durable Object's database is not serialized; its snapshot is a point-in-time bookmark`,
                );
            },
            isOpen: function() {
                return open;
            },
            close: function() {
                open = false;
            },
            fixesStorageSettings: true,
        };
    };

    return {
        open: function(openedPath, options) {
            if(openedPath !== path) {
                return databaseSqliteFailure(
                    'CannotOpen',
                    openedPath,
                    `a Durable Object holds one database, opened as ${path}`,
                    undefined,
                );
            }
            if(options.readOnly) {
                return databaseSqliteFailure(
                    'CannotOpen',
                    openedPath,
                    "a Durable Object's database opens for reading and writing: nothing holds a connection to reading " +
                        'alone, so a caller that wants it keeps to reading itself',
                    undefined,
                );
            }
            if(options.extensionPaths.length > 0) {
                return databaseSqliteFailure(
                    'CannotOpen',
                    openedPath,
                    'a Durable Object loads no extension; its FTS5, JSON and math functions are built in',
                    undefined,
                );
            }
            return { outcome: 'Success', connection: connection() };
        },
    };
}
