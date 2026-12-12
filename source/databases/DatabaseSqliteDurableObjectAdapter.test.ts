/*
 * Holds databaseSqliteDurableObjectAdapter to answering through the DatabaseSqlite capability as every world does, over
 * a fake of a Durable Object's storage. The fake is SQLite itself, a database in memory (DatabaseSqliteMemoryAdapter.ts),
 * made to answer as the object's storage answers where the two differ: values bound by number alone and counted, every
 * number bound as a real, a floating-point value (as node:sqlite binds them too), blobs read as ArrayBuffers, errors thrown as plain Errors
 * worded as the object words them, transactions refused in SQL and run by transactionSync as one savepoint name at
 * every depth, the pragmas it refuses refused, and its foreign keys left on whatever an open asks.
 */

// Dependencies - Nexus
import type { DatabaseSqliteConnectionInterface } from '@nexus/source/databases/DatabaseSqlite';
import { DatabaseSqlite, runWithDatabaseSqlite } from '@nexus/source/databases/DatabaseSqlite';
import type {
    DurableObjectSqlBindingExternalType,
    DurableObjectSqlCursorExternalInterface,
    DurableObjectStorageExternalInterface,
} from '@nexus/source/databases/DatabaseSqliteDurableObjectAdapter';
import { databaseSqliteDurableObjectAdapter } from '@nexus/source/databases/DatabaseSqliteDurableObjectAdapter';
import type { DatabaseSqliteOperationKindType } from '@nexus/source/databases/DatabaseSqliteFailingAdapter';
import { databaseSqliteFailingAdapter } from '@nexus/source/databases/DatabaseSqliteFailingAdapter';
import { databaseSqliteMemoryAdapter } from '@nexus/source/databases/DatabaseSqliteMemoryAdapter';
import {
    databaseSqliteResultCodeOfKind,
    isDatabaseSqliteFailureError,
} from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';
import { readStatementText } from '@nexus/source/databases/database-sqlite/DatabaseSqliteStatementText';
import { Assert, Shape } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Path } from '@nexus/source/file-system/Path';
import { builtinImportsReachedFrom, builtinImportText } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { Test } from '@nexus/source/testing/Test';
import { Schema } from '@nexus/source/validation/Schema';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

// The path the object's database is opened by in every case here.
const databasePath = '/chat.db';

// The pragmas a Durable Object runs; it refuses every other.
const allowedPragmas = new Set([
    'foreign_keys',
    'defer_foreign_keys',
    'case_sensitive_like',
    'ignore_check_constraints',
    'legacy_alter_table',
    'recursive_triggers',
    'reverse_unordered_selects',
    'table_list',
    'table_info',
    'table_xinfo',
    'index_info',
    'index_list',
    'index_xinfo',
    'foreign_key_check',
    'foreign_key_list',
    'quick_check',
    'optimize',
    'data_version',
    'page_size',
]);

const transactionStatement = /^\s*(?:BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/iu;
const pragmaStatement = /^\s*PRAGMA\s+(?<name>\w+)\s*(?<setting>=)?/iu;

// A fake storage, and how many of its cursors were closed while rows were left to read.
interface FakeStorageInterface {
    readonly storage: DurableObjectStorageExternalInterface;
    readonly cursorsClosedEarly: () => number;
}

// An error the memory adapter threw, as the object throws it: a plain Error ending with SQLite's names.
function asObjectError(error: unknown): unknown {
    if(!isDatabaseSqliteFailureError(error)) {
        return error;
    }
    const primary = databaseSqliteResultCodeOfKind(error.failure.failure)?.name ?? error.failure.code ?? 'SQLITE_ERROR';
    const extended =
        error.failure.code !== undefined && error.failure.code !== primary ? ` (extended: ${error.failure.code})` : '';
    return new Error(`${error.failure.message.slice(error.failure.path.length + 2)}: ${primary}${extended}`);
}

// Runs a call into the memory adapter, throwing its failure as the object would.
function asObject<Result>(call: () => Result): Result {
    try {
        return call();
    }
    catch(error) {
        throw asObjectError(error);
    }
}

// A value the object was handed, as the memory adapter binds it: bytes as a Uint8Array, anything the object can't
// take refused.
function boundValue(binding: DurableObjectSqlBindingExternalType): null | number | string | Uint8Array {
    if(binding instanceof ArrayBuffer) {
        return new Uint8Array(binding);
    }
    if(ArrayBuffer.isView(binding)) {
        return new Uint8Array(binding.buffer, binding.byteOffset, binding.byteLength);
    }
    if(binding === null || typeof binding === 'number' || typeof binding === 'string') {
        return binding;
    }
    throw new TypeError(`a Durable Object binds no ${typeof binding}`);
}

// A cursor over rows already read, as the object's first step runs a statement before the cursor is read.
function cursorOver(
    rows: readonly Readonly<Record<string, unknown>>[],
    onClosedEarly: () => void,
): DurableObjectSqlCursorExternalInterface {
    let next = 0;
    return {
        next: function() {
            const row = rows[next];
            if(row === undefined) {
                return { done: true };
            }
            next += 1;
            return { done: false, value: row };
        },
        toArray: function() {
            const rest = rows.slice(next);
            next = rows.length;
            return rest;
        },
        close: function() {
            if(next < rows.length) {
                onClosedEarly();
            }
            next = rows.length;
        },
    };
}

// A Durable Object's storage, faked over a database in memory.
function fakeStorage(): FakeStorageInterface {
    const engine = requireSuccessOutcome(
        databaseSqliteMemoryAdapter().open('/durable-object.sqlite', {
            readOnly: false,
            mustExist: false,
            createDirectory: false,
            busyTimeoutInMilliseconds: 0,
            extensionPaths: [],
        }),
    ).connection;
    let closedEarly = 0;
    const onClosedEarly = function(): void {
        closedEarly += 1;
    };

    const exec = function(
        query: string,
        ...bindings: DurableObjectSqlBindingExternalType[]
    ): DurableObjectSqlCursorExternalInterface {
        if(transactionStatement.test(query)) {
            throw new Error(
                'To execute a transaction, please use the state.storage.transaction() or ' +
                    'state.storage.transactionSync() APIs instead of the SQL BEGIN TRANSACTION or SAVEPOINT statements.',
            );
        }
        const pragma = pragmaStatement.exec(query)?.groups;
        if(pragma?.name !== undefined) {
            if(!allowedPragmas.has(pragma.name.toLowerCase())) {
                throw new Error('not authorized: SQLITE_AUTH');
            }
            // Setting foreign keys does nothing once an event has touched SQLite, which every open here has
            if(pragma.name.toLowerCase() === 'foreign_keys' && pragma.setting !== undefined) {
                return cursorOver([], onClosedEarly);
            }
        }
        const text = readStatementText(query);
        if(text.holdsMoreThanOneStatement) {
            if(bindings.length > 0) {
                throw new Error(
                    'When executing multiple SQL statements in a single call, only the last statement can have parameters.',
                );
            }
            // The object answers the last statement's rows; nothing here reads them
            asObject(function() {
                engine.execute(query);
            });
            return cursorOver([], onClosedEarly);
        }
        if(bindings.length !== text.parameterSlots.length) {
            throw new Error('Wrong number of parameter bindings for SQL query.');
        }
        // Back from numbers to what the memory adapter binds, through the same slots the adapter numbered them by
        const named: Record<string, null | number | string | Uint8Array> = {};
        const positional: (null | number | string | Uint8Array)[] = Array.from(
            { length: text.positionalCount },
            () => null,
        );
        text.parameterSlots.forEach(function(slot, index) {
            const value = boundValue(bindings[index] ?? null);
            if(slot.kind === 'Named') {
                named[slot.name] = value;
            }
            else if(slot.kind === 'Positional') {
                positional[slot.position - 1] = value;
            }
        });
        const rows = asObject(() =>
            engine.prepare(query).all({ named: text.namedParameters.length > 0 ? named : undefined, positional }),
        );
        return cursorOver(
            rows.map(function(row) {
                const read: Record<string, unknown> = {};
                for(const [name, value] of Object.entries(row)) {
                    read[name] = value instanceof Uint8Array ? value.slice().buffer : value;
                }
                return read;
            }),
            onClosedEarly,
        );
    };

    return {
        storage: {
            sql: { exec },
            transactionSync: function<Result>(closure: () => Result): Result {
                engine.execute('SAVEPOINT _cf_sync_savepoint');
                try {
                    const result = closure();
                    engine.execute('RELEASE _cf_sync_savepoint');
                    return result;
                }
                catch(error) {
                    engine.execute('ROLLBACK TO _cf_sync_savepoint');
                    engine.execute('RELEASE _cf_sync_savepoint');
                    throw error;
                }
            },
        },
        cursorsClosedEarly: function() {
            return closedEarly;
        },
    };
}

// Runs work on the object's database of notes, opened through the capability over storage.
function withNotes(
    storage: DurableObjectStorageExternalInterface,
    work: (connection: DatabaseSqliteConnectionInterface) => void,
): void {
    runWithDatabaseSqlite(databaseSqliteDurableObjectAdapter(storage, databasePath), function() {
        const connection = requireSuccessOutcome(DatabaseSqlite.open(databasePath)).connection;
        try {
            connection.execute(`
                CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL UNIQUE, weight REAL);
                CREATE TABLE IF NOT EXISTS attachments (
                    id INTEGER PRIMARY KEY, note_id INTEGER NOT NULL REFERENCES notes(id), bytes BLOB
                );
            `);
            work(connection);
        }
        finally {
            connection.close();
        }
    });
}

// What a call threw, as a database failure's kind, code and message, or any other error's name and message.
function thrown(call: () => unknown): unknown {
    const error = Assert.throws(call);
    if(isDatabaseSqliteFailureError(error)) {
        return { failure: error.failure.failure, code: error.failure.code, message: error.failure.message };
    }
    return Error.isError(error) ? { name: error.name, message: error.message } : error;
}

const noteRowSchema = Schema.object({ id: Schema.number(), body: Schema.string(), weight: Schema.number().nullable() });
const bodyRowSchema = Schema.object({ body: Schema.string() });

Test.group('databaseSqliteDurableObjectAdapter', function() {
    Test.case('opens without setting what the object fixes, and writes and reads rows as plain objects', function() {
        withNotes(fakeStorage().storage, function(connection) {
            const first = connection.write('INSERT INTO notes (body, weight) VALUES (?, ?)', 'first', 1.5);
            const second = connection.write('INSERT INTO notes (body, weight) VALUES (?, ?)', 'second', null);
            const updated = connection.write('UPDATE notes SET weight = ?', 2);
            const read = connection.read('SELECT id, body, weight FROM notes ORDER BY id', noteRowSchema);

            Assert.equal(
                [first, second, updated],
                [
                    { changes: 1, lastInsertRowid: 1 },
                    { changes: 1, lastInsertRowid: 2 },
                    { changes: 2, lastInsertRowid: 2 },
                ],
            );
            Assert.equal(read, [
                { id: 1, body: 'first', weight: 2 },
                { id: 2, body: 'second', weight: 2 },
            ]);
            Assert.same(Object.getPrototypeOf(read[0]), Object.prototype);
            Assert.equal(connection.pragma('foreign_keys'), 1);
        });
    });

    Test.case('binds named values by the numbers SQLite gives their names, beside positional ones', function() {
        withNotes(fakeStorage().storage, function(connection) {
            connection.write('INSERT INTO notes (body, weight) VALUES (@body, :weight)', { body: 'named', weight: 3 });

            Assert.equal(
                connection.readFirst(
                    'SELECT id, body, weight FROM notes WHERE weight > ? AND body = $body',
                    noteRowSchema,
                    { body: 'named' },
                    1,
                ),
                { id: 1, body: 'named', weight: 3 },
            );
        });
    });

    Test.case('reads a blob back as a Uint8Array', function() {
        withNotes(fakeStorage().storage, function(connection) {
            connection.write('INSERT INTO notes (body) VALUES (?)', 'with bytes');
            connection.write('INSERT INTO attachments (note_id, bytes) VALUES (?, ?)', 1, new Uint8Array([1, 2, 3]));
            const row = connection.readFirst(
                'SELECT bytes FROM attachments',
                Schema.object({ bytes: Schema.custom((value): value is Uint8Array => value instanceof Uint8Array) }),
            );

            Assert.equal(row?.bytes, new Uint8Array([1, 2, 3]));
            Assert.same(Object.getPrototypeOf(row?.bytes), Uint8Array.prototype);
        });
    });

    Test.case('binds every number as a REAL, so a TEXT column stores a whole one with its decimal point', function() {
        withNotes(fakeStorage().storage, function(connection) {
            connection.execute('CREATE TABLE labels (label TEXT)');
            connection.write('INSERT INTO labels (label) VALUES (?)', 1);

            Assert.equal(connection.read('SELECT label FROM labels', Schema.object({ label: Schema.string() })), [
                { label: '1.0' },
            ]);
            Assert.equal(
                connection.readFirst(
                    'SELECT typeof(?) AS type, 7 / ? AS quotient',
                    Schema.object({ type: Schema.string(), quotient: Schema.number() }),
                    1,
                    2,
                ),
                { type: 'real', quotient: 3.5 },
            );
        });
    });

    Test.case('binds a bigint a number holds exactly, and refuses one beyond it as a defect', function() {
        withNotes(fakeStorage().storage, function(connection) {
            connection.write('INSERT INTO notes (id, body) VALUES (?, ?)', 42n, 'big');

            Assert.equal(connection.read('SELECT id FROM notes', Schema.object({ id: Schema.number() })), [{ id: 42 }]);
            Assert.throws(() => connection.write('INSERT INTO notes (id, body) VALUES (?, ?)', 2n ** 60n, 'bigger'), {
                name: 'BugError',
                message: /can't hold 1152921504606846976 exactly/u,
            });
        });
    });

    Test.case('reads what the object says into failures of their kind, with their extended names', function() {
        withNotes(fakeStorage().storage, function(connection) {
            connection.write('INSERT INTO notes (body) VALUES (?)', 'taken');

            Assert.equal(
                thrown(() => connection.read('SELECT body FROM nowhere', bodyRowSchema)),
                {
                    failure: 'Statement',
                    code: 'SQLITE_ERROR',
                    message: '/chat.db: no such table: nowhere',
                },
            );
            Assert.equal(
                thrown(() => connection.write('INSERT INTO notes (body) VALUES (?)', 'taken')),
                {
                    failure: 'Constraint',
                    code: 'SQLITE_CONSTRAINT_UNIQUE',
                    message: '/chat.db: UNIQUE constraint failed: notes.body',
                },
            );
            Assert.equal(
                thrown(() => connection.write('INSERT INTO attachments (note_id) VALUES (?)', 99)),
                {
                    failure: 'Constraint',
                    code: 'SQLITE_CONSTRAINT_FOREIGNKEY',
                    message: '/chat.db: FOREIGN KEY constraint failed',
                },
            );
        });
    });

    Test.case('reads the words before an offset, and the refusal to commit after a critical error', function() {
        const throwing = function(error: Error): DurableObjectStorageExternalInterface {
            return {
                sql: {
                    exec: function() {
                        throw error;
                    },
                },
                transactionSync: function() {
                    throw error;
                },
            };
        };
        const answersOf = function(error: Error): readonly unknown[] {
            const connection = requireSuccessOutcome(
                databaseSqliteDurableObjectAdapter(throwing(error), databasePath).open(databasePath, {
                    readOnly: false,
                    mustExist: false,
                    createDirectory: false,
                    busyTimeoutInMilliseconds: 0,
                    extensionPaths: [],
                }),
            ).connection;
            return [
                thrown(function() {
                    connection.execute('SELEC 1');
                }),
                thrown(() => connection.transaction(() => 1, 'Immediate')),
            ];
        };

        Assert.equal(answersOf(new Error('near "SELEC": syntax error at offset 0: SQLITE_ERROR')), [
            { failure: 'Statement', code: 'SQLITE_ERROR', message: '/chat.db: near "SELEC": syntax error at offset 0' },
            { name: 'Error', message: 'near "SELEC": syntax error at offset 0: SQLITE_ERROR' },
        ]);
        Assert.equal(answersOf(new Error('Cannot commit transaction due to an earlier SQL critical error')), [
            { name: 'Error', message: 'Cannot commit transaction due to an earlier SQL critical error' },
            {
                failure: 'Other',
                code: undefined,
                message: '/chat.db: Cannot commit transaction due to an earlier SQL critical error',
            },
        ]);
        Assert.equal(answersOf(new Error('Wrong number of parameter bindings for SQL query.')), [
            { name: 'Error', message: 'Wrong number of parameter bindings for SQL query.' },
            { name: 'Error', message: 'Wrong number of parameter bindings for SQL query.' },
        ]);
    });

    Test.case('runs a transaction through transactionSync, nesting as a savepoint and counting its depth', function() {
        withNotes(fakeStorage().storage, function(connection) {
            const depths: boolean[] = [connection.inTransaction()];
            const outer = connection.transaction(function() {
                connection.write('INSERT INTO notes (body) VALUES (?)', 'outer');
                depths.push(connection.inTransaction());
                return connection.transaction(function() {
                    connection.write('INSERT INTO notes (body) VALUES (?)', 'inner');
                    connection.write('INSERT INTO notes (body) VALUES (?)', 'outer');
                }).outcome;
            });
            const thrownOn = thrown(() =>
                connection.transaction(function() {
                    connection.write('INSERT INTO notes (body) VALUES (?)', 'lost');
                    throw new Error('the work changed its mind');
                }),
            );
            depths.push(connection.inTransaction());

            Assert.equal(outer, { outcome: 'Success', value: 'Failure' });
            Assert.equal(thrownOn, { name: 'Error', message: 'the work changed its mind' });
            Assert.equal(connection.read('SELECT body FROM notes', bodyRowSchema), [{ body: 'outer' }]);
            Assert.equal(depths, [false, true, false]);
        });
    });

    Test.case('lets a failing plan ask about the outermost transaction alone', function() {
        const asked: DatabaseSqliteOperationKindType[] = [];
        const storage = fakeStorage().storage;
        const failing = databaseSqliteFailingAdapter(
            databaseSqliteDurableObjectAdapter(storage, databasePath),
            function(operation) {
                if(operation.kind === 'Begin' || operation.kind === 'Commit' || operation.kind === 'Committed') {
                    asked.push(operation.kind);
                }
                return undefined;
            },
        );

        const committed = runWithDatabaseSqlite(failing, function() {
            const connection = requireSuccessOutcome(DatabaseSqlite.open(databasePath)).connection;
            connection.execute('CREATE TABLE entries (value TEXT)');
            const outer = connection.transaction(function() {
                return connection.transaction(function() {
                    connection.write('INSERT INTO entries VALUES (?)', 'nested');
                }).outcome;
            });
            connection.close();
            return outer;
        });

        Assert.equal(committed, { outcome: 'Success', value: 'Success' });
        Assert.equal(asked, ['Begin', 'Commit', 'Committed']);
    });

    Test.case(
        'holds one database, and answers why it opens no other, nor one read-only or with an extension',
        function() {
            runWithDatabaseSqlite(databaseSqliteDurableObjectAdapter(fakeStorage().storage, databasePath), function() {
                Assert.has(DatabaseSqlite.open('/elsewhere.db'), {
                    outcome: 'Failure',
                    failure: 'CannotOpen',
                    message: '/elsewhere.db: a Durable Object holds one database, opened as /chat.db',
                });
                Assert.has(DatabaseSqlite.open(databasePath, { readOnly: true }), {
                    outcome: 'Failure',
                    failure: 'CannotOpen',
                    message: Shape.matches(/nothing holds a connection to reading alone/u),
                });
                Assert.has(DatabaseSqlite.open(databasePath, { extensionPaths: ['/vector.so'] }), {
                    outcome: 'Failure',
                    failure: 'CannotOpen',
                    message: Shape.matches(/loads no extension/u),
                });
            });
        },
    );

    Test.case('reaches the same rows from a second open, and refuses a closed connection', function() {
        const storage = fakeStorage().storage;
        withNotes(storage, function(connection) {
            connection.write('INSERT INTO notes (body) VALUES (?)', 'kept');
        });

        withNotes(storage, function(connection) {
            Assert.equal(connection.read('SELECT body FROM notes', bodyRowSchema), [{ body: 'kept' }]);
            connection.close();
            Assert.equal(
                thrown(() => connection.read('SELECT body FROM notes', bodyRowSchema)),
                {
                    failure: 'Closed',
                    code: undefined,
                    message: '/chat.db: the connection is closed',
                },
            );
        });
    });

    Test.case('closes the cursor a first row was read from, and refuses to serialize', function() {
        const fake = fakeStorage();
        withNotes(fake.storage, function(connection) {
            connection.write('INSERT INTO notes (body) VALUES (?)', 'one');
            connection.write('INSERT INTO notes (body) VALUES (?)', 'two');

            Assert.equal(connection.readFirst('SELECT body FROM notes ORDER BY id', bodyRowSchema), { body: 'one' });
            Assert.equal(fake.cursorsClosedEarly(), 1);
            Assert.throws(() => connection.serialize(), { name: 'BugError', message: /point-in-time bookmark/u });
        });
    });

    Test.case('refuses SQL that begins a transaction itself, as the object does', function() {
        withNotes(fakeStorage().storage, function(connection) {
            Assert.throws(
                function() {
                    connection.execute('BEGIN');
                },
                { name: 'Error', message: /transactionSync/u },
            );
        });
    });

    Test.case('loads no module built into Node, so a Worker lacking Node compatibility loads it', function() {
        Assert.empty(
            builtinImportsReachedFrom(nexusRoot, 'source/databases/DatabaseSqliteDurableObjectAdapter.ts').map(
                builtinImportText,
            ),
            'DatabaseSqliteDurableObjectAdapter.ts runs inside a Durable Object, so nothing it loads may load a ' +
                'module built into Node',
        );
    });
});
