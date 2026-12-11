/*
 * A lock between processes that the operating system lets go of when its holder ends, however it ends: a crash, a
 * `SIGKILL` and a power cut leave nothing behind to clean up, where a lock file holding a process id goes stale and
 * every taker has to judge whether its holder is still alive.
 *
 * ProcessLock.tryAcquire(path) takes the lock or answers at once that another holds it; it never waits. It is SQLite's
 * write lock on a scratch database at path, held by one connection of the database in effect (DatabaseSqlite.ts)
 * inside `BEGIN IMMEDIATE`: the write lock is the one lock SQLite keeps across processes, the file locks under it are
 * the operating system's, which it drops with the process that held them, and with no busy timeout a second taker's
 * `BEGIN IMMEDIATE` fails Busy at once, which answers Held. The lock is the same between two connections in one
 * process, so a second take in the holder's own process is refused too. Nothing is ever written, so the database stays
 * empty and a holder that dies leaves no journal to recover.
 *
 * Release rolls the transaction back and closes the connection. Keep the lock referenced for as long as it is held: an
 * engine may close a connection nothing reaches when it collects it, which lets go of the lock early, as better-sqlite3
 * does. The lock needs a world whose databases are files, as a program's are: a world that holds them in memory
 * (DatabaseSqliteMemoryAdapter.ts) shares one engine between every connection to a path, and has no lock between them.
 */

// Dependencies - Nexus
import type { DatabaseSqliteConnectionInterface } from '@nexus/source/databases/DatabaseSqlite';
import { DatabaseSqlite } from '@nexus/source/databases/DatabaseSqlite';
import type { DatabaseSqliteFailureKindType } from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';
import { isDatabaseSqliteFailureError } from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';

/*
 * Why a lock wasn't taken: Held, when another holder has it, in this process or another, or the database's own kind
 * (DatabaseSqliteResult.ts) when the scratch database at path couldn't be opened or locked for another reason.
 */
export type ProcessLockFailureKindType = 'Held' | Exclude<DatabaseSqliteFailureKindType, 'Busy'>;

export interface ProcessLockFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: ProcessLockFailureKindType;
    // Names the lock's path and why: "/state/update.lock.sqlite: another holder has the lock".
    readonly message: string;
    readonly path: string;
    // SQLite's name for the result where the database said one (`SQLITE_BUSY` for Held), undefined where it said none.
    readonly code: string | undefined;
}

// A lock taken, held until release, or until the process holding it ends.
export interface ProcessLockInterface {
    // The scratch database the lock is held on, as tryAcquire was given it.
    readonly path: string;
    // Lets go of the lock. Called again it does nothing.
    readonly release: () => void;
}

export type ProcessLockResultType =
    { readonly outcome: 'Success'; readonly lock: ProcessLockInterface } | ProcessLockFailureInterface;

// The failure that says another holder has the lock at path.
function heldFailure(path: string, code: string | undefined): ProcessLockFailureInterface {
    return { outcome: 'Failure', failure: 'Held', message: `${path}: another holder has the lock`, path, code };
}

// Lets go of the write lock and the connection holding it, rolling back the transaction that took it while it's open.
function releaseConnection(connection: DatabaseSqliteConnectionInterface): void {
    try {
        if(connection.inTransaction()) {
            connection.execute('ROLLBACK');
        }
    }
    finally {
        connection.close();
    }
}

// The lock as callers reach it.
export interface ProcessLockModuleInterface {
    // Takes the lock on the scratch database at path, making it and its directory when missing, or answers at once
    // why it couldn't: Held when another holder has it.
    readonly tryAcquire: (path: string) => ProcessLockResultType;
}

/**
 * A lock between processes, let go of by release or by its holder's end.
 *
 * @example
 * const acquired = ProcessLock.tryAcquire(Path.join(stateDirectory, 'update.lock.sqlite'));
 * if(acquired.outcome === 'Failure') return acquired;
 * try {
 *     update();
 * }
 * finally {
 *     acquired.lock.release();
 * }
 */
export const ProcessLock: ProcessLockModuleInterface = {
    tryAcquire: function(path) {
        const opened = DatabaseSqlite.open(path, {
            createDirectory: true,
            busyTimeoutInMilliseconds: 0,
            foreignKeys: false,
            writeAheadLog: false,
        });
        if(opened.outcome === 'Failure') {
            return opened.failure === 'Busy' ? heldFailure(path, opened.code) : { ...opened, failure: opened.failure };
        }
        try {
            opened.connection.execute('BEGIN IMMEDIATE');
        }
        catch(error) {
            opened.connection.close();
            if(!isDatabaseSqliteFailureError(error)) {
                throw error;
            }
            if(error.failure.failure === 'Busy') {
                return heldFailure(path, error.failure.code);
            }
            return { ...error.failure, failure: error.failure.failure };
        }
        let released = false;
        return {
            outcome: 'Success',
            lock: {
                path,
                release: function() {
                    if(released) {
                        return;
                    }
                    released = true;
                    releaseConnection(opened.connection);
                },
            },
        };
    },
};
