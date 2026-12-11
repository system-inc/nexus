/*
 * Holds the DatabaseSqlite capability to answering the same in every world: each row below runs against a database held
 * in memory and against a file through better-sqlite3, and both must answer what the row expects, so a test written
 * against one can't lean on what only the other does. A failure's message is compared after its path, which differs
 * between the worlds by design. Then what only files do: a write-ahead log, a directory made, and a second connection
 * waiting on the first's lock.
 */

// Dependencies - Nexus
import type {
    DatabaseSqliteAdapterInterface,
    DatabaseSqliteConnectionInterface,
    DatabaseSqliteOpenOptionsInterface,
} from '@nexus/source/databases/DatabaseSqlite';
import { currentDatabaseSqlite, DatabaseSqlite, runWithDatabaseSqlite } from '@nexus/source/databases/DatabaseSqlite';
import { DatabaseSqliteBetterSqlite3Adapter } from '@nexus/source/databases/DatabaseSqliteBetterSqlite3Adapter';
import { databaseSqliteMemoryAdapter } from '@nexus/source/databases/DatabaseSqliteMemoryAdapter';
import type { DatabaseSqliteResultType } from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';
import { isDatabaseSqliteFailureError } from '@nexus/source/databases/database-sqlite/DatabaseSqliteResult';
import { NodeEnvironment } from '@nexus/source/environment/environments/NodeEnvironment';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { ModulesNativeAdapter } from '@nexus/source/system/modules/ModulesNativeAdapter';
import type { TestTableRowInterface } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';
import { Schema } from '@nexus/source/validation/Schema';

// better-sqlite3 is the program's to install, so where it isn't, what needs its files is skipped, saying so.
const betterSqlite3Skip =
    ModulesNativeAdapter.resolve('better-sqlite3', Path.moduleFile(import.meta)).outcome === 'Success'
        ? undefined
        : 'better-sqlite3 is not installed where nexus is';

// Opens a database beside the notes database a row runs on, by its name, in the row's world.
type OpenBesideType = (
    name: string,
    options?: DatabaseSqliteOpenOptionsInterface,
) => DatabaseSqliteResultType<{ readonly connection: DatabaseSqliteConnectionInterface }>;

// One thing a database is asked, run in each world: what it does on a fresh notes database, and what each call answers.
interface DatabaseRowInterface extends TestTableRowInterface {
    readonly act: (connection: DatabaseSqliteConnectionInterface, openBeside: OpenBesideType) => readonly unknown[];
    readonly expected: readonly unknown[];
}

const noteRowSchema = Schema.object({ id: Schema.number(), body: Schema.string(), weight: Schema.number().nullable() });
const bodyRowSchema = Schema.object({ body: Schema.string() });

// What a failure says, without the path it opens with, since the path differs from world to world.
function said(message: string, path: string): string {
    return message.startsWith(`${path}: `) ? message.slice(path.length + 2) : message;
}

// What a call threw, as the worlds can be compared on it: a database failure by its kind, code and words, and any other
// error by its name and message.
function thrown(call: () => unknown): unknown {
    const error = Assert.throws(call);
    if(isDatabaseSqliteFailureError(error)) {
        return {
            name: error.name,
            failure: error.failure.failure,
            code: error.failure.code,
            said: said(error.failure.message, error.failure.path),
        };
    }
    return Error.isError(error) ? { name: error.name, message: error.message } : error;
}

// What a call answered, as the worlds can be compared on it: a failure by its kind, code and words, a success as it is.
function answered(result: DatabaseSqliteResultType<object>): unknown {
    if(result.outcome === 'Failure') {
        return {
            outcome: 'Failure',
            failure: result.failure,
            code: result.code,
            said: said(result.message, result.path),
        };
    }
    return result;
}

// Opens a notes database in the world adapter keeps, at path, and runs the row on it, closing what it opened.
function answersOfRow(
    adapter: DatabaseSqliteAdapterInterface,
    directory: string,
    row: DatabaseRowInterface,
): readonly unknown[] {
    return runWithDatabaseSqlite(adapter, function() {
        const openBeside: OpenBesideType = function(name, options) {
            return DatabaseSqlite.open(Path.join(directory, name), options);
        };
        const connection = requireSuccessOutcome(openBeside('notes.db')).connection;
        try {
            connection.execute(`
                CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL UNIQUE, weight REAL);
                CREATE TABLE attachments (id INTEGER PRIMARY KEY, note_id INTEGER NOT NULL REFERENCES notes(id), bytes BLOB);
            `);
            return row.act(connection, openBeside);
        }
        finally {
            connection.close();
        }
    });
}

const rows: readonly DatabaseRowInterface[] = [
    {
        name: 'rows written, then read back through a schema as plain objects',
        act: function(connection) {
            const written = connection.write('INSERT INTO notes (body, weight) VALUES (?, ?)', 'first', 1.5);
            connection.write('INSERT INTO notes (body, weight) VALUES (?, ?)', 'second', null);
            const read = connection.read('SELECT id, body, weight FROM notes ORDER BY id', noteRowSchema);
            return [
                written,
                read,
                Object.getPrototypeOf(read[0]) === Object.prototype,
                connection.readFirst('SELECT id, body, weight FROM notes WHERE id = ?', noteRowSchema, 9),
            ];
        },
        expected: [
            { changes: 1, lastInsertRowid: 1 },
            [
                { id: 1, body: 'first', weight: 1.5 },
                { id: 2, body: 'second', weight: null },
            ],
            true,
            undefined,
        ],
    },
    {
        name: 'named values bound by their bare names, whichever prefix the SQL writes',
        act: function(connection) {
            connection.write('INSERT INTO notes (body, weight) VALUES (@body, :weight)', { body: 'named', weight: 2 });
            return [
                connection.readFirst(
                    'SELECT id, body, weight FROM notes WHERE body = $body AND weight > ?',
                    noteRowSchema,
                    { body: 'named' },
                    1,
                ),
            ];
        },
        expected: [{ id: 1, body: 'named', weight: 2 }],
    },
    {
        name: 'a blob, read back as a Uint8Array and never a Buffer',
        act: function(connection) {
            connection.write('INSERT INTO notes (body) VALUES (?)', 'with bytes');
            connection.write('INSERT INTO attachments (note_id, bytes) VALUES (?, ?)', 1, new Uint8Array([1, 2, 3]));
            const row = connection.readFirst(
                'SELECT bytes FROM attachments',
                Schema.object({ bytes: Schema.custom((value): value is Uint8Array => value instanceof Uint8Array) }),
            );
            return [row?.bytes, Object.getPrototypeOf(row?.bytes) === Uint8Array.prototype];
        },
        expected: [new Uint8Array([1, 2, 3]), true],
    },
    {
        name: "values that don't match what the statement asks for, refused before the engine sees them",
        act: function(connection) {
            const insert = 'INSERT INTO notes (body, weight) VALUES (@body, @weight)';
            return [
                thrown(() => connection.write(insert, { body: 'no weight' })),
                thrown(() => connection.write(insert, { body: 'stray', weight: 1, colour: 'red' })),
                thrown(() => connection.write('INSERT INTO notes (body) VALUES (?)')),
                thrown(() => connection.write('INSERT INTO notes (body) VALUES (?)', 'a', 'b')),
                thrown(() => connection.write('SELECT 1; SELECT 2')),
                connection.read('SELECT id, body, weight FROM notes', noteRowSchema),
            ];
        },
        expected: [
            {
                name: 'BugError',
                message:
                    'the named values have no weight for @weight, in "INSERT INTO notes (body, weight) VALUES (@body, @weight)"',
            },
            {
                name: 'BugError',
                message:
                    "the named values have colour, which the statement doesn't name, in " +
                    '"INSERT INTO notes (body, weight) VALUES (@body, @weight)"',
            },
            {
                name: 'BugError',
                message:
                    'the statement takes 1 positional value(s), and 0 were given, in "INSERT INTO notes (body) VALUES (?)"',
            },
            {
                name: 'BugError',
                message:
                    'the statement takes 1 positional value(s), and 2 were given, in "INSERT INTO notes (body) VALUES (?)"',
            },
            {
                name: 'BugError',
                message:
                    'a read or a write runs one statement, and "SELECT 1; SELECT 2" holds more; execute runs several',
            },
            [],
        ],
    },
    {
        name: 'a row that lacks what its schema expects, refused naming the query',
        act: function(connection) {
            connection.write('INSERT INTO notes (body) VALUES (?)', 'only a body');
            return [thrown(() => connection.read('SELECT id FROM notes', noteRowSchema))];
        },
        expected: [
            {
                name: 'Error',
                message: 'A row read by "SELECT id FROM notes" does not have the columns its guard expects.',
            },
        ],
    },
    {
        name: 'a statement the engine refuses, thrown as a failure of its kind',
        act: function(connection) {
            return [thrown(() => connection.read('SELECT body FROM nowhere', bodyRowSchema))];
        },
        expected: [
            {
                name: 'DatabaseSqliteFailureError',
                failure: 'Statement',
                code: 'SQLITE_ERROR',
                said: 'no such table: nowhere',
            },
        ],
    },
    {
        name: 'a transaction, landing every write together and answering what its work returned',
        act: function(connection) {
            const committed = connection.transaction(function() {
                connection.write('INSERT INTO notes (body) VALUES (?)', 'one');
                connection.write('INSERT INTO notes (body) VALUES (?)', 'two');
                return 'done';
            });
            return [committed, connection.read('SELECT body FROM notes', bodyRowSchema), connection.inTransaction()];
        },
        expected: [{ outcome: 'Success', value: 'done' }, [{ body: 'one' }, { body: 'two' }], false],
    },
    {
        name: 'a transaction rolled back whole, answering the failure a statement in it threw',
        act: function(connection) {
            connection.write('INSERT INTO notes (body) VALUES (?)', 'taken');
            const rolledBack = connection.transaction(function() {
                connection.write('INSERT INTO notes (body) VALUES (?)', 'fresh');
                connection.write('INSERT INTO notes (body) VALUES (?)', 'taken');
                return 'never';
            });
            return [answered(rolledBack), connection.read('SELECT body FROM notes', bodyRowSchema)];
        },
        expected: [
            {
                outcome: 'Failure',
                failure: 'Constraint',
                code: 'SQLITE_CONSTRAINT_UNIQUE',
                said: 'UNIQUE constraint failed: notes.body',
            },
            [{ body: 'taken' }],
        ],
    },
    {
        name: 'a transaction nested as a savepoint, whose failure rolls back only its own work',
        act: function(connection) {
            const outer = connection.transaction(function() {
                connection.write('INSERT INTO notes (body) VALUES (?)', 'outer');
                return connection.transaction(function() {
                    connection.write('INSERT INTO notes (body) VALUES (?)', 'inner');
                    connection.write('INSERT INTO notes (body) VALUES (?)', 'outer');
                }).outcome;
            });
            return [outer, connection.read('SELECT body FROM notes', bodyRowSchema)];
        },
        expected: [{ outcome: 'Success', value: 'Failure' }, [{ body: 'outer' }]],
    },
    {
        name: 'a transaction whose work throws, or answers a promise, rolled back and thrown on',
        act: function(connection) {
            return [
                thrown(() =>
                    connection.transaction(function() {
                        connection.write('INSERT INTO notes (body) VALUES (?)', 'lost');
                        throw new Error('the work changed its mind');
                    }),
                ),
                thrown(() =>
                    connection.transaction(async function() {
                        connection.write('INSERT INTO notes (body) VALUES (?)', 'also lost');
                        await Promise.resolve();
                    }),
                ),
                connection.read('SELECT body FROM notes', bodyRowSchema),
                connection.inTransaction(),
            ];
        },
        expected: [
            { name: 'Error', message: 'the work changed its mind' },
            {
                name: 'BugError',
                message:
                    "a transaction's work is synchronous, and this work answered a promise, so it was rolled back: " +
                    'its awaits would have run after the commit',
            },
            [],
            false,
        ],
    },
    {
        name: "the house opening policy, set rather than left to an engine's compiled defaults",
        act: function(_, openBeside) {
            const usual = requireSuccessOutcome(openBeside('usual.db')).connection;
            const loose = requireSuccessOutcome(
                openBeside('loose.db', { foreignKeys: false, durability: 'Full' }),
            ).connection;
            try {
                return [
                    usual.pragma('foreign_keys'),
                    usual.pragma('synchronous'),
                    usual.pragma('cache_size'),
                    loose.pragma('foreign_keys'),
                    loose.pragma('synchronous'),
                ];
            }
            finally {
                usual.close();
                loose.close();
            }
        },
        expected: [1, 1, -16_000, 0, 2],
    },
    {
        name: 'a foreign key that points at nothing, refused',
        act: function(connection) {
            return [thrown(() => connection.write('INSERT INTO attachments (note_id) VALUES (?)', 99))];
        },
        expected: [
            {
                name: 'DatabaseSqliteFailureError',
                failure: 'Constraint',
                code: 'SQLITE_CONSTRAINT_FOREIGNKEY',
                said: 'FOREIGN KEY constraint failed',
            },
        ],
    },
    {
        name: 'a second open of the same path, reaching the same rows',
        act: function(connection) {
            connection.write('INSERT INTO notes (body) VALUES (?)', 'kept');
            const again = requireSuccessOutcome(DatabaseSqlite.open(connection.path)).connection;
            try {
                return [again.read('SELECT body FROM notes', bodyRowSchema)];
            }
            finally {
                again.close();
            }
        },
        expected: [[{ body: 'kept' }]],
    },
    {
        name: "a database that must exist and doesn't, and a write to a read-only one, refused",
        act: function(connection, openBeside) {
            connection.write('INSERT INTO notes (body) VALUES (?)', 'present');
            const reader = requireSuccessOutcome(DatabaseSqlite.open(connection.path, { readOnly: true })).connection;
            try {
                return [
                    answered(openBeside('missing.db', { mustExist: true })),
                    answered(openBeside('missing.db', { readOnly: true })),
                    reader.read('SELECT body FROM notes', bodyRowSchema),
                    thrown(() => reader.write('INSERT INTO notes (body) VALUES (?)', 'refused')),
                    connection.write('INSERT INTO notes (body) VALUES (?)', 'still writable').changes,
                ];
            }
            finally {
                reader.close();
            }
        },
        expected: [
            {
                outcome: 'Failure',
                failure: 'CannotOpen',
                code: 'SQLITE_CANTOPEN',
                said: 'unable to open database file',
            },
            {
                outcome: 'Failure',
                failure: 'CannotOpen',
                code: 'SQLITE_CANTOPEN',
                said: 'unable to open database file',
            },
            [{ body: 'present' }],
            {
                name: 'DatabaseSqliteFailureError',
                failure: 'ReadOnly',
                code: 'SQLITE_READONLY',
                said: 'attempt to write a readonly database',
            },
            1,
        ],
    },
    {
        name: 'a closed connection, refusing every call the same way',
        act: function(_, openBeside) {
            const closed = requireSuccessOutcome(openBeside('closed.db')).connection;
            closed.close();
            return [
                closed.isOpen(),
                thrown(() => closed.read('SELECT 1 AS one', Schema.object({ one: Schema.number() }))),
                answered(
                    closed.transaction(function() {
                        return 1;
                    }),
                ),
            ];
        },
        expected: [
            false,
            {
                name: 'DatabaseSqliteFailureError',
                failure: 'Closed',
                code: undefined,
                said: 'the connection is closed',
            },
            { outcome: 'Failure', failure: 'Closed', code: undefined, said: 'the connection is closed' },
        ],
    },
];

Test.group('DatabaseSqlite', function() {
    Test.table(
        'answers alike in memory and in files through better-sqlite3',
        betterSqlite3Skip === undefined ? {} : { skip: betterSqlite3Skip },
        rows,
        function(testContext, row) {
            // Each world has an adapter of its own, so the memory one's root is a directory of its own.
            const inMemory = answersOfRow(databaseSqliteMemoryAdapter(), '/', row);
            const inFiles = answersOfRow(DatabaseSqliteBetterSqlite3Adapter, testContext.temporaryDirectory(), row);

            Assert.equal(inMemory, row.expected, 'in memory');
            Assert.equal(inFiles, row.expected, 'in files through better-sqlite3');
        },
    );
});

Test.group(
    "better-sqlite3's database files",
    betterSqlite3Skip === undefined ? {} : { skip: betterSqlite3Skip },
    function() {
        Test.case("are the databases Node's environment hands, outside every run", function() {
            Assert.same(NodeEnvironment.databaseSqlite, DatabaseSqliteBetterSqlite3Adapter);
            Assert.same(currentDatabaseSqlite(), DatabaseSqliteBetterSqlite3Adapter);
        });

        Test.case('keep a write-ahead log, and make their directory when asked', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'made', 'here', 'log.db');

            Assert.has(DatabaseSqlite.open(path), { failure: 'CannotOpen' });
            const connection = requireSuccessOutcome(DatabaseSqlite.open(path, { createDirectory: true })).connection;
            try {
                Assert.equal(connection.pragma('journal_mode'), 'wal');
                Assert.true(File.exists(path));
            }
            finally {
                connection.close();
            }
        });

        Test.case('fail Busy when another connection holds the lock past the busy timeout', function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'contended.db');
            const holder = requireSuccessOutcome(DatabaseSqlite.open(path)).connection;
            const waiter = requireSuccessOutcome(
                DatabaseSqlite.open(path, { busyTimeoutInMilliseconds: 20 }),
            ).connection;
            try {
                holder.execute('CREATE TABLE counts (value INTEGER)');
                const held = holder.transaction(function() {
                    holder.write('INSERT INTO counts VALUES (?)', 1);
                    return waiter.transaction(function() {
                        waiter.write('INSERT INTO counts VALUES (?)', 2);
                    });
                });

                Assert.has<unknown>(held, {
                    outcome: 'Success',
                    value: { outcome: 'Failure', failure: 'Busy', code: 'SQLITE_BUSY' },
                });
                Assert.equal(waiter.read('SELECT value FROM counts', Schema.object({ value: Schema.number() })), [
                    { value: 1 },
                ]);
            }
            finally {
                holder.close();
                waiter.close();
            }
        });

        Test.case("serialize what is committed as a SQLite file's bytes, a Uint8Array", function(testContext) {
            const connection = requireSuccessOutcome(
                DatabaseSqlite.open(Path.join(testContext.temporaryDirectory(), 'serialized.db')),
            ).connection;
            try {
                connection.execute('CREATE TABLE kept (value TEXT)');
                connection.write('INSERT INTO kept VALUES (?)', 'committed');

                const bytes = connection.serialize();
                Assert.same(Object.getPrototypeOf(bytes), Uint8Array.prototype);
                Assert.equal(new TextDecoder().decode(bytes.subarray(0, 15)), 'SQLite format 3');
            }
            finally {
                connection.close();
            }
        });
    },
);

// node:sqlite serializes from Node 26.1, so where it can't, serializing a database in memory is skipped, saying so.
const memorySerializeSkip =
    typeof Reflect.get(process.getBuiltinModule('node:sqlite').DatabaseSync.prototype, 'serialize') === 'function'
        ? undefined
        : `node:sqlite serializes from Node 26.1, and this is ${process.version}`;

Test.group('databases in memory', function() {
    Test.case(
        "serialize what is committed as a SQLite file's bytes",
        memorySerializeSkip === undefined ? {} : { skip: memorySerializeSkip },
        function() {
            runWithDatabaseSqlite(databaseSqliteMemoryAdapter(), function() {
                const connection = requireSuccessOutcome(DatabaseSqlite.open('/serialized.db')).connection;
                connection.execute('CREATE TABLE kept (value TEXT)');

                Assert.equal(new TextDecoder().decode(connection.serialize().subarray(0, 15)), 'SQLite format 3');
            });
        },
    );

    Test.case("hold each adapter's databases apart from another's", function() {
        const first = databaseSqliteMemoryAdapter();
        const second = databaseSqliteMemoryAdapter();

        runWithDatabaseSqlite(first, function() {
            requireSuccessOutcome(DatabaseSqlite.open('/apart.db')).connection.execute(
                'CREATE TABLE only_here (value TEXT)',
            );
        });

        runWithDatabaseSqlite(second, function() {
            const connection = requireSuccessOutcome(DatabaseSqlite.open('/apart.db')).connection;
            Assert.equal(
                connection.read(
                    "SELECT name FROM sqlite_master WHERE type = 'table'",
                    Schema.object({ name: Schema.string() }),
                ),
                [],
            );
        });
    });
});
