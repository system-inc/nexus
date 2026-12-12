/*
 * A database that fails when a plan says to: databaseSqliteFailingAdapter(inner, plan) answers as inner does, except
 * that before each operation it asks the plan, and an operation the plan names a failure for fails with it, before
 * inner sees it, as SQLite would have failed it. So a test makes the third write Busy, or a simulated world
 * (SimulatedEnvironment.ts) fails writes at the rates its faults give, and the code under test meets the failure
 * through the path it takes in the world: a statement throws a DatabaseSqliteFailureError, and its transaction answers
 * it.
 *
 * Only the outermost transaction asks the plan as it begins, as it commits, and once its commit has landed. A savepoint
 * inside one already holds the lock, so it never waits on another connection, and never fails as a transaction's begin
 * or commit can. A failed commit rolls the transaction back, as SQLite's does when its commit fails, while a failure
 * once the commit has landed leaves its rows committed and reaches only the caller, as a crash between a commit and
 * the code waiting on it does.
 *
 * A failure is said in SQLite's own words, with SQLite's name for it, and marked simulated: "/data/os.db: database is
 * locked (simulated)". A Busy fails at once, rather than first waiting out the busy timeout, since every wait here would
 * hold the thread.
 */

// Dependencies - Nexus
import type {
    DatabaseSqliteAdapterInterface,
    DatabaseSqliteConnectionAdapterInterface,
    DatabaseSqliteStatementAdapterInterface,
} from '@nexus/source/databases/DatabaseSqlite';
import type {
    DatabaseSqliteFailureInterface,
    DatabaseSqliteFailureKindType,
} from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';
import {
    databaseSqliteFailure,
    DatabaseSqliteFailureError,
    databaseSqliteResultCodeOfKind,
} from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';

/*
 * What an operation is, as the plan is asked about it:
 * - Open: a connection to the database opens.
 * - Read: a statement reads rows.
 * - Write: a statement runs that answers no rows.
 * - Execute: SQL runs whole, as a schema's creation does.
 * - Begin: the outermost transaction opens, and takes its lock when it is Immediate.
 * - Commit: the outermost transaction's work is done, and it commits.
 * - Committed: the outermost transaction's commit has landed, and the caller has yet to hear it.
 */
export type DatabaseSqliteOperationKindType = 'Open' | 'Read' | 'Write' | 'Execute' | 'Begin' | 'Commit' | 'Committed';

// One operation the plan is asked about.
export interface DatabaseSqliteOperationInterface {
    readonly kind: DatabaseSqliteOperationKindType;
    // The database's path as it was opened.
    readonly path: string;
    // The statement's SQL, for a read, a write and an execute; undefined for the rest.
    readonly sql: string | undefined;
}

// What a plan answers for an operation: the kind it fails with, or undefined to let it run.
export type DatabaseSqliteFailurePlanType = (
    operation: DatabaseSqliteOperationInterface,
) => DatabaseSqliteFailureKindType | undefined;

// The failure kind fails an operation with at path, said as SQLite says it and marked simulated.
function simulatedFailure(kind: DatabaseSqliteFailureKindType, path: string): DatabaseSqliteFailureInterface {
    const resultCode = databaseSqliteResultCodeOfKind(kind);
    const words = resultCode?.words ?? (kind === 'Closed' ? 'the connection is closed' : `a ${kind} failure`);
    return databaseSqliteFailure(kind, path, `${words} (simulated)`, resultCode?.name);
}

/**
 * A database that answers as inner does, but fails each operation plan names a failure for.
 *
 * @example
 * let writes = 0;
 * const database = databaseSqliteFailingAdapter(databaseSqliteMemoryAdapter(), function(operation) {
 *     return operation.kind === 'Write' && ++writes === 3 ? 'Busy' : undefined;
 * });
 */
export function databaseSqliteFailingAdapter(
    inner: DatabaseSqliteAdapterInterface,
    plan: DatabaseSqliteFailurePlanType,
): DatabaseSqliteAdapterInterface {
    // Throws the failure the plan names for the operation, if it names one.
    const ask = function(kind: DatabaseSqliteOperationKindType, path: string, sql: string | undefined): void {
        const failing = plan({ kind, path, sql });
        if(failing !== undefined) {
            throw new DatabaseSqliteFailureError(simulatedFailure(failing, path));
        }
    };

    return {
        open: function(path, options) {
            const failing = plan({ kind: 'Open', path, sql: undefined });
            if(failing !== undefined) {
                return simulatedFailure(failing, path);
            }
            const opened = inner.open(path, options);
            if(opened.outcome === 'Failure') {
                return opened;
            }
            const failingConnection: DatabaseSqliteConnectionAdapterInterface = {
                path: opened.connection.path,
                prepare: function(sql) {
                    const statement = opened.connection.prepare(sql);
                    const failingStatement: DatabaseSqliteStatementAdapterInterface = {
                        run: function(values) {
                            ask('Write', path, sql);
                            return statement.run(values);
                        },
                        get: function(values) {
                            ask('Read', path, sql);
                            return statement.get(values);
                        },
                        all: function(values) {
                            ask('Read', path, sql);
                            return statement.all(values);
                        },
                    };
                    return failingStatement;
                },
                execute: function(sql) {
                    ask('Execute', path, sql);
                    opened.connection.execute(sql);
                },
                transaction: function(work, mode) {
                    if(opened.connection.inTransaction()) {
                        return opened.connection.transaction(work, mode);
                    }
                    ask('Begin', path, undefined);
                    const committed = opened.connection.transaction(function() {
                        const value = work();
                        ask('Commit', path, undefined);
                        return value;
                    }, mode);
                    ask('Committed', path, undefined);
                    return committed;
                },
                inTransaction: opened.connection.inTransaction,
                // A snapshot reads what is committed, which no plan fails
                serialize: opened.connection.serialize,
                isOpen: opened.connection.isOpen,
                close: opened.connection.close,
                fixesStorageSettings: opened.connection.fixesStorageSettings,
            };
            return { outcome: 'Success', connection: failingConnection };
        },
    };
}
