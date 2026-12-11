// Holds the simulated environment to building the same world from the same seed, every capability the work reaches
// answering from it, and every one it doesn't simulate yet refusing rather than reaching the real machine.

// Dependencies - Nexus
import { DatabaseSqlite } from '@nexus/source/databases/DatabaseSqlite';
import { runWithEnvironment } from '@nexus/source/environment/Environment';
import { EnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { simulatedEnvironment, SimulatedTimeZones } from '@nexus/source/environment/environments/SimulatedEnvironment';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Log } from '@nexus/source/log/Log';
import { currentDatagram } from '@nexus/source/protocols/Datagram';
import { Random } from '@nexus/source/security/Random';
import { currentProcess } from '@nexus/source/system/Process';
import { currentProgram } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';
import { TimeZone } from '@nexus/source/time/TimeZone';
import { Schema } from '@nexus/source/validation/Schema';

// What work reads of the world seed builds: its zone, its time, a draw and its environment.
function worldRead(seed: number): readonly unknown[] {
    const world = simulatedEnvironment(seed);
    return runWithEnvironment(world.life().overlay, function() {
        return [TimeZone.current(), Clock.nowInMilliseconds(), Random.integerBelow(1_000_000)];
    });
}

Test.group('a simulated environment', function() {
    Test.case('builds the same world from the same seed, and another from another', function() {
        Assert.equal(worldRead(31), worldRead(31));
        const worlds = new Set(
            [31, 32, 33, 34].map(function(seed) {
                return JSON.stringify(worldRead(seed));
            }),
        );
        Assert.equal(worlds.size, 4);
    });

    Test.case('sets its world in a zone and a moment the seed picks, said in its trace', function() {
        for(let seed = 0; seed < 20; seed++) {
            const world = simulatedEnvironment(seed);
            Assert.oneOf(world.timeZone, SimulatedTimeZones);
            Assert.between(world.clock.nowInMilliseconds(), Date.UTC(2000, 0, 1), Date.UTC(2038, 0, 1));
            Assert.equal(world.trace.lines()[0], `seed ${String(seed)}`);
            Assert.equal(world.trace.lines()[1], `time zone ${world.timeZone}`);
        }
    });

    Test.case('hands the work its files, an empty dictionary of variables, and a log it records', function() {
        const world = simulatedEnvironment(2, { files: { '/settings.json': '{"theme":"dark"}' } });
        const read = runWithEnvironment(world.life().overlay, function() {
            Log.warning('cache cold, %d entries', 0);
            return {
                settings: File.readText('/settings.json'),
                home: EnvironmentVariables.get('HOME'),
                variables: EnvironmentVariables.all(),
            };
        });
        Assert.has(read.settings, { outcome: 'Success', text: '{"theme":"dark"}' });
        Assert.equal(read.home, undefined);
        Assert.equal(read.variables, {});
        Assert.equal(world.logRecords, [{ level: 'Warning', values: ['cache cold, %d entries', 0] }]);
    });

    Test.case('refuses what it does not simulate yet, by name, rather than reach the real machine', function() {
        const world = simulatedEnvironment(3);
        const reaches: readonly (readonly [string, () => unknown])[] = [
            ['Datagram', currentDatagram],
            ['Program', currentProgram],
            ['Process', currentProcess],
        ];
        for(const [name, reach] of reaches) {
            Assert.throws(
                function() {
                    runWithEnvironment(world.life().overlay, reach);
                },
                {
                    message: new RegExp(
                        `^${name} isn't simulated yet: .*refuses rather than reach the real machine`,
                        'u',
                    ),
                },
                name,
            );
        }
    });

    Test.case(
        'starts the program again after a crash on what the disk kept, the last life and its timers gone',
        function() {
            const world = simulatedEnvironment(4, { files: { '/kept.txt': 'kept' } });
            const first = world.life();
            Assert.equal(first.number, 1);
            Assert.throws(
                function() {
                    return world.startAgain();
                },
                { message: /starts again only after its life crashed/u },
            );
            let lastLifeTimerRan = false;
            runWithEnvironment(first.overlay, function() {
                Clock.schedule(function() {
                    lastLifeTimerRan = true;
                }, 1_000);
                Assert.succeeded(File.write('/written.txt', 'never flushed'));
            });
            first.fileSystem.crash();
            const second = world.startAgain();
            Assert.equal(second.number, 2);
            Assert.equal(world.life(), second);
            Assert.equal(world.clock.step(), undefined, "the crashed life's timer died with it");
            Assert.false(lastLifeTimerRan);
            const read = runWithEnvironment(second.overlay, function() {
                return File.readText('/kept.txt');
            });
            Assert.has(read, { outcome: 'Success', text: 'kept' });
            Assert.throws(
                function() {
                    return runWithEnvironment(first.overlay, function() {
                        return File.readText('/kept.txt');
                    });
                },
                { message: /the simulated machine crashed/u },
                'work left from the crashed life reaches only its own file system',
            );
            Assert.contains(world.trace.lines(), 'life 2 starts');
        },
    );

    Test.case('keeps committed rows across a crash, and refuses a connection the crashed life opened', function() {
        const world = simulatedEnvironment(9);
        const first = world.life();
        const opened = runWithEnvironment(first.overlay, function() {
            const connection = requireSuccessOutcome(DatabaseSqlite.open('/records.db')).connection;
            connection.execute('CREATE TABLE records (value TEXT)');
            connection.write('INSERT INTO records VALUES (?)', 'committed');
            return connection;
        });
        first.fileSystem.crash();
        const second = world.startAgain();

        Assert.has(
            opened.transaction(function() {
                return 1;
            }),
            { outcome: 'Failure', failure: 'Closed' },
        );
        const read = runWithEnvironment(second.overlay, function() {
            const connection = requireSuccessOutcome(DatabaseSqlite.open('/records.db')).connection;
            return connection.read('SELECT value FROM records', Schema.object({ value: Schema.string() }));
        });
        Assert.equal(read, [{ value: 'committed' }]);
    });

    Test.case('crashes the machine at a database write at its crash rate, and says so in the trace', function() {
        const world = simulatedEnvironment(9, { faultRates: { DatabaseSqliteCrash: 1 } });

        const opened = runWithEnvironment(world.life().overlay, function() {
            return DatabaseSqlite.open('/records.db');
        });

        Assert.has(opened, { outcome: 'Failure', failure: 'Closed' });
        Assert.true(world.life().fileSystem.crashed());
        Assert.contains(world.trace.lines(), 'fault DatabaseSqliteCrash Execute /records.db happens');
    });

    Test.case('refuses every database call once the machine has crashed, before the next life starts', function() {
        const world = simulatedEnvironment(9);
        const first = world.life();
        const opened = runWithEnvironment(first.overlay, function() {
            const connection = requireSuccessOutcome(DatabaseSqlite.open('/records.db')).connection;
            connection.execute('CREATE TABLE records (value TEXT)');
            connection.write('INSERT INTO records VALUES (?)', 'committed');
            return connection;
        });
        first.fileSystem.crash();

        Assert.throws(
            function() {
                opened.write('INSERT INTO records VALUES (?)', 'after the crash');
            },
            { name: 'DatabaseSqliteFailureError' },
        );
        Assert.throws(
            function() {
                opened.read('SELECT value FROM records', Schema.object({ value: Schema.string() }));
            },
            { name: 'DatabaseSqliteFailureError' },
        );
        const second = world.startAgain();
        const read = runWithEnvironment(second.overlay, function() {
            const connection = requireSuccessOutcome(DatabaseSqlite.open('/records.db')).connection;
            return connection.read('SELECT value FROM records', Schema.object({ value: Schema.string() }));
        });
        Assert.equal(read, [{ value: 'committed' }]);
    });

    Test.case('fails a database write at its busy rate, and says so in the trace', function() {
        const world = simulatedEnvironment(9, { faultRates: { DatabaseSqliteBusy: 1 } });

        const opened = runWithEnvironment(world.life().overlay, function() {
            return DatabaseSqlite.open('/records.db');
        });

        Assert.has(opened, {
            outcome: 'Failure',
            failure: 'Busy',
            message: '/records.db: database is locked (simulated)',
        });
        Assert.contains(world.trace.lines(), 'fault DatabaseSqliteBusy /records.db happens');
    });
});
