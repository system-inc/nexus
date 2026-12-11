// Holds databaseFailingAdapter to failing exactly the operations its plan names, as SQLite would have failed them.

// Dependencies - Nexus
import type { DatabaseConnectionInterface } from '@nexus/source/databases/Database';
import { Database, runWithDatabase } from '@nexus/source/databases/Database';
import type {
    DatabaseFailurePlanType,
    DatabaseOperationInterface,
} from '@nexus/source/databases/DatabaseFailingAdapter';
import { databaseFailingAdapter } from '@nexus/source/databases/DatabaseFailingAdapter';
import { databaseMemoryAdapter } from '@nexus/source/databases/DatabaseMemoryAdapter';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Test } from '@nexus/source/testing/Test';
import { Schema } from '@nexus/source/validation/Schema';

const valueRowSchema = Schema.object({ value: Schema.string() });

// Runs work on a database of values whose operations plan judges, opened once the table is made.
function withPlannedDatabase(
    plan: DatabaseFailurePlanType,
    work: (connection: DatabaseConnectionInterface) => void,
): void {
    const memory = databaseMemoryAdapter();
    runWithDatabase(memory, function() {
        requireSuccessOutcome(Database.open('/values.db')).connection.execute('CREATE TABLE entries (value TEXT)');
    });
    runWithDatabase(databaseFailingAdapter(memory, plan), function() {
        const connection = requireSuccessOutcome(Database.open('/values.db')).connection;
        try {
            work(connection);
        }
        finally {
            connection.close();
        }
    });
}

Test.group('databaseFailingAdapter', function() {
    Test.case('fails the write the plan names, said as SQLite says it and marked simulated', function() {
        let writes = 0;
        withPlannedDatabase(
            function(operation) {
                if(operation.kind === 'Write') {
                    writes += 1;
                }
                return operation.kind === 'Write' && writes === 2 ? 'Busy' : undefined;
            },
            function(connection) {
                connection.write('INSERT INTO entries VALUES (?)', 'first');
                const thrown = Assert.throws(() => connection.write('INSERT INTO entries VALUES (?)', 'second'), {
                    name: 'DatabaseFailureError',
                    message: '/values.db: database is locked (simulated)',
                });
                connection.write('INSERT INTO entries VALUES (?)', 'third');

                Assert.has<unknown>(thrown, { failure: { failure: 'Busy', code: 'SQLITE_BUSY' } });
                Assert.equal(connection.read('SELECT value FROM entries', valueRowSchema), [
                    { value: 'first' },
                    { value: 'third' },
                ]);
            },
        );
    });

    Test.case('answers a failed open as the failure the plan names', function() {
        const database = databaseFailingAdapter(databaseMemoryAdapter(), function(operation) {
            return operation.kind === 'Open' ? 'CannotOpen' : undefined;
        });

        runWithDatabase(database, function() {
            Assert.has(Database.open('/anywhere.db'), {
                outcome: 'Failure',
                failure: 'CannotOpen',
                message: '/anywhere.db: unable to open database file (simulated)',
            });
        });
    });

    Test.case('fails a transaction at its begin before its work runs, and answers the failure', function() {
        let ran = false;
        withPlannedDatabase(
            function(operation) {
                return operation.kind === 'Begin' ? 'Busy' : undefined;
            },
            function(connection) {
                const answered = connection.transaction(function() {
                    ran = true;
                });

                Assert.has(answered, { outcome: 'Failure', failure: 'Busy' });
                Assert.false(ran);
            },
        );
    });

    Test.case('rolls a transaction back when its commit fails, and asks nothing of a savepoint inside it', function() {
        const asked: DatabaseOperationInterface['kind'][] = [];
        withPlannedDatabase(
            function(operation) {
                asked.push(operation.kind);
                return operation.kind === 'Commit' ? 'DiskFull' : undefined;
            },
            function(connection) {
                asked.length = 0;
                const answered = connection.transaction(function() {
                    connection.write('INSERT INTO entries VALUES (?)', 'outer');
                    return connection.transaction(function() {
                        connection.write('INSERT INTO entries VALUES (?)', 'inner');
                    }).outcome;
                });

                Assert.has(answered, { outcome: 'Failure', failure: 'DiskFull', code: 'SQLITE_FULL' });
                Assert.equal(asked, ['Begin', 'Write', 'Write', 'Commit']);
                Assert.equal(connection.read('SELECT value FROM entries', valueRowSchema), []);
            },
        );
    });

    Test.case('asks about each operation with its database and its statement', function() {
        const asked: DatabaseOperationInterface[] = [];
        withPlannedDatabase(
            function(operation) {
                asked.push(operation);
                return undefined;
            },
            function(connection) {
                asked.length = 0;
                connection.read('SELECT value FROM entries', valueRowSchema);
                connection.execute('DELETE FROM entries');
            },
        );

        Assert.equal(asked, [
            { kind: 'Read', path: '/values.db', sql: 'SELECT value FROM entries' },
            { kind: 'Execute', path: '/values.db', sql: 'DELETE FROM entries' },
        ]);
    });
});
