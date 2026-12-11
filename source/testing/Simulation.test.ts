/*
 * Holds the simulation's run loop to driving work to each of its endings without waiting, to replaying a seed exactly,
 * to starting a program again after a crash, and to what it is for: finding the seed that loses a file. The
 * demonstration saves a document two ways, crashing wherever the seed says and starting again to check the document is
 * the old one or the new one: written in place and flushed, which some seed tears, and written durably under another
 * name and moved over the old, which no seed does. A database crashed at a write or a commit keeps what committed and
 * nothing of a transaction open at the crash, wherever the seed crashes it.
 */

// Dependencies - Nexus
import type { DatabaseSqliteConnectionInterface } from '@nexus/source/databases/DatabaseSqlite';
import { DatabaseSqlite } from '@nexus/source/databases/DatabaseSqlite';
import { Assert, AssertionError, Shape } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Random } from '@nexus/source/security/Random';
import { Simulation } from '@nexus/source/testing/Simulation';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';
import { Schema } from '@nexus/source/validation/Schema';

const documentPath = '/data/document.txt';
const oldText = 'the old document';
const newText = 'the new document, rewritten at greater length';

// Resolves once delayInMilliseconds have passed on the clock in effect.
function waitFor(delayInMilliseconds: number): Promise<void> {
    return new Promise(function(resolve) {
        Clock.schedule(resolve, delayInMilliseconds);
    });
}

// Saves the document by writing over it in place, then flushing it.
async function saveInPlace(): Promise<void> {
    await waitFor(5);
    Assert.succeeded(File.write(documentPath, newText));
    await waitFor(5);
    Assert.succeeded(File.flushToDisk(documentPath));
}

// Saves the document by writing a temporary file durably beside it, then moving that over it.
async function saveByRenaming(): Promise<void> {
    const temporaryPath = `${documentPath}.saving`;
    await waitFor(5);
    Assert.succeeded(File.write(temporaryPath, newText, { durable: true }));
    await waitFor(5);
    Assert.succeeded(File.move(temporaryPath, documentPath));
}

// The program starting again after a crash, finding the document whole: the old one or the new, never torn or missing.
function documentIsWhole(): void {
    const read = File.readText(documentPath);
    Assert.succeeded(read);
    Assert.oneOf(read.text, [oldText, newText]);
}

// The world both saves run in: the old document on disk, and a crash possible at every step, 15 times in 100.
const crashingWorld = { files: { [documentPath]: oldText }, faultRates: { FileSystemCrash: 0.15 } } as const;

// Work that waits on timers, draws, writes and reads files, at the given fault rates, so its trace has much to say.
async function busyWork(): Promise<string> {
    const results: string[] = [];
    await Promise.all(
        [30, 10, 20, 10].map(async function(delay, index) {
            await waitFor(delay);
            const write = File.write(`/work/${String(index)}.txt`, Random.token(8), { createDirectories: true });
            results.push(`${String(index)} ${write.outcome}`);
        }),
    );
    return results.join(', ');
}

const recordsPath = '/data/records.db';
const entryRowSchema = Schema.object({ value: Schema.string() });
const tableRowSchema = Schema.object({ name: Schema.string() });

// The entries a connection reads, in the order they were written, or undefined before the table was made.
function entriesOn(connection: DatabaseSqliteConnectionInterface): readonly string[] | undefined {
    if(connection.readFirst("SELECT name FROM sqlite_master WHERE name = 'entries'", tableRowSchema) === undefined) {
        return undefined;
    }
    return connection.read('SELECT value FROM entries ORDER BY rowid', entryRowSchema).map(function(row) {
        return row.value;
    });
}

// The entries the program finds, opening the database again.
function readEntries(): readonly string[] | undefined {
    return entriesOn(requireSuccessOutcome(DatabaseSqlite.open(recordsPath)).connection);
}

// Records an entry on its own, then two more in one transaction, the database crashing wherever the seed says, and
// reads the entries back.
async function recordEntries(): Promise<readonly string[] | undefined> {
    const connection = requireSuccessOutcome(DatabaseSqlite.open(recordsPath)).connection;
    connection.execute('CREATE TABLE entries (value TEXT)');
    connection.write('INSERT INTO entries VALUES (?)', 'old');
    await waitFor(5);
    requireSuccessOutcome(
        connection.transaction(function() {
            connection.write('INSERT INTO entries VALUES (?)', 'first');
            connection.write('INSERT INTO entries VALUES (?)', 'second');
        }),
    );
    return entriesOn(connection);
}

// One place recordEntries asks whether the machine crashes, and the entries the program finds when it crashed there.
interface RecordsCrashPointInterface {
    readonly subject: string;
    readonly entries: readonly string[] | undefined;
}

/*
 * Each place recordEntries asks whether the machine crashes, in order, and the entries the program finds starting again
 * when it crashed there: opening the database sets four pragmas, then the table is made, the lone entry written, and
 * the transaction writes twice, commits, and hears its commit landed.
 */
const recordsCrashPoints: readonly RecordsCrashPointInterface[] = [
    ...Array.from({ length: 4 }, function() {
        return { subject: `Execute ${recordsPath}`, entries: undefined };
    }),
    { subject: `Execute ${recordsPath}`, entries: undefined },
    { subject: `Write ${recordsPath}`, entries: [] },
    { subject: `Write ${recordsPath}`, entries: ['old'] },
    // Between the transaction's two writes: neither is kept.
    { subject: `Write ${recordsPath}`, entries: ['old'] },
    // As the commit starts, before it lands: the old entries.
    { subject: `Commit ${recordsPath}`, entries: ['old'] },
    // Once the commit has landed: the new ones too.
    { subject: `Committed ${recordsPath}`, entries: ['old', 'first', 'second'] },
];

// The database crash decisions a run's trace holds, in order, each as its subject and whether it happened.
function databaseCrashDecisions(trace: readonly string[]): { subject: string; happened: boolean }[] {
    return trace.flatMap(function(line) {
        const decision = /^fault DatabaseSqliteCrash (.+) (happens|passes)$/u.exec(line);
        return decision?.[1] === undefined ? [] : [{ subject: decision[1], happened: decision[2] === 'happens' }];
    });
}

Test.group('a simulation', function() {
    Test.case(
        'runs work waiting an hour of timers to its end at once, its clock jumping between them',
        async function() {
            const run = await Simulation.run(1, async function() {
                await waitFor(3_600_000);
                await waitFor(1);
                return Clock.elapsedInMilliseconds();
            });
            Assert.equal(run.ending, 'Settled');
            Assert.has(run, { ending: 'Settled', result: 3_600_001 });
            Assert.equal(run.environment.clock.elapsedInMilliseconds(), 3_600_001);
            Assert.contains(run.trace, 'step to 3600000 milliseconds elapsed');
            Assert.equal(run.trace.at(-1), 'ends Settled');
        },
    );

    Test.case('ends Threw with the error when the work throws, or work it scheduled does', async function() {
        const rejected = await Simulation.run(1, async function() {
            await waitFor(10);
            throw new Error('the work failed');
        });
        Assert.has(rejected, { ending: 'Threw', error: Shape.has({ message: 'the work failed' }) });
        const fromTimer = await Simulation.run(1, function() {
            Clock.schedule(function() {
                throw new Error('a timer failed');
            }, 10);
            return new Promise<void>(function() {
                // Never settles: the timer's throw ends the run first.
            });
        });
        Assert.has(fromTimer, { ending: 'Threw', error: Shape.has({ message: 'a timer failed' }) });
    });

    Test.case('ends Stalled when the work waits on nothing that could wake it', async function() {
        const run = await Simulation.run(1, function() {
            return new Promise<void>(function() {
                // Nothing ever resolves this.
            });
        });
        Assert.equal(run.ending, 'Stalled');
    });

    Test.case('ends at its deadline in simulated time, or at its step limit', async function() {
        const forever = function(): Promise<void> {
            Clock.scheduleRepeating(function() {
                // Runs every minute for as long as the clock steps.
            }, 60_000);
            return new Promise<void>(function() {
                // Never settles.
            });
        };
        const pastDeadline = await Simulation.run(1, forever, { deadlineInMilliseconds: 600_000 });
        Assert.equal(pastDeadline.ending, 'DeadlineReached');
        Assert.equal(pastDeadline.environment.clock.elapsedInMilliseconds(), 600_000);
        const pastLimit = await Simulation.run(1, forever, { stepLimit: 5 });
        Assert.equal(pastLimit.ending, 'StepLimitReached');
    });

    Test.case('replays a seed exactly: the same seed twice, the same trace and hash', async function() {
        const options = { faultRates: { FileSystemWriteFails: 0.3, FileSystemDiskFills: 0.05 } };
        const first = await Simulation.run(77, busyWork, options);
        const second = await Simulation.run(77, busyWork, options);
        Assert.equal(second.trace, first.trace);
        Assert.equal(second.traceHash, first.traceHash);
        Assert.has(second, { ending: 'Settled', result: first.ending === 'Settled' ? first.result : '' });
    });

    Test.case('goes another way under another seed, its hash differing', async function() {
        const options = { faultRates: { FileSystemWriteFails: 0.3 } };
        const runs = await Promise.all(
            [1, 2, 3, 4].map(function(seed) {
                return Simulation.run(seed, busyWork, options);
            }),
        );
        Assert.equal(
            new Set(
                runs.map(function(run) {
                    return run.traceHash;
                }),
            ).size,
            4,
        );
    });

    Test.case(
        'starts the program again after a crash, its clock going on, and ends as its last life does',
        async function() {
            const run = await Simulation.run(
                1,
                async function() {
                    await waitFor(1_000);
                    // The machine crashes as this write starts, so it throws and the life ends here.
                    Assert.succeeded(File.write('/a.txt', 'a'));
                    return 'first life';
                },
                {
                    faultRates: { FileSystemCrash: 1 },
                    lifeLimit: 3,
                    afterCrash: function() {
                        return `life after a crash, at ${String(Clock.elapsedInMilliseconds())} milliseconds`;
                    },
                },
            );
            Assert.has(run, { ending: 'Settled', lives: 2, result: 'life after a crash, at 1000 milliseconds' });
            Assert.contains(run.trace, 'life 2 starts');
        },
    );

    Test.case(
        'ends Crashed when nothing starts the program again, or every life it may have crashed',
        async function() {
            const crashes = function(): void {
                Assert.succeeded(File.write('/a.txt', 'a'));
            };
            const once = await Simulation.run(1, crashes, { faultRates: { FileSystemCrash: 1 } });
            Assert.has(once, { ending: 'Crashed', lives: 1 });
            const always = await Simulation.run(1, crashes, {
                faultRates: { FileSystemCrash: 1 },
                lifeLimit: 4,
                afterCrash: crashes,
            });
            Assert.has(always, { ending: 'Crashed', lives: 4 });
        },
    );

    Test.case(
        'finds a seed whose crash tears a document saved in place, found when the program starts again',
        async function(testContext) {
            const tearingSeeds: number[] = [];
            for(let seed = 0; seed < 200; seed++) {
                const run = await Simulation.run(seed, saveInPlace, { ...crashingWorld, afterCrash: documentIsWhole });
                Assert.oneOf(run.ending, ['Settled', 'Threw'] as const, `seed ${String(seed)}`);
                if(run.ending === 'Threw') {
                    Assert.equal(run.lives, 2, `seed ${String(seed)} failed in the life after its crash`);
                    Assert.instanceOf(run.error, AssertionError);
                    Assert.matches(run.error.message, /^Assert\.oneOf failed/u);
                    // The failure this case looks for, judged here as Assert.throws judges one, so the case lets it stand.
                    run.error.judged = true;
                    tearingSeeds.push(seed);
                }
            }
            testContext.log(`saved in place, the document came back torn under seeds ${tearingSeeds.join(', ')}`);
            Assert.notEmpty(tearingSeeds, 'a crash between the write and its flush tears the document');
        },
    );

    Test.case('crashes the renaming save often, so the simulation of it below means something', async function() {
        const runs = await Promise.all(
            Array.from({ length: 200 }, function(unused, seed) {
                return Simulation.run(seed, saveByRenaming, { ...crashingWorld, afterCrash: documentIsWhole });
            }),
        );
        const restarted = runs.filter(function(run) {
            return run.lives > 1;
        }).length;
        Assert.atLeast(restarted, 40, 'the renaming save crashed at every step under some seed');
    });
});

Test.group("a simulation's setup", function() {
    Test.case('builds with every fault off, then arms them for the work, and the trace says where', async function() {
        const run = await Simulation.run(
            1,
            function() {
                const fixture = File.readText('/work/fixture.txt');
                return {
                    fixture: fixture.outcome === 'Success' ? fixture.text : undefined,
                    written: File.write('/work/output.txt', 'the work').outcome,
                };
            },
            {
                faultRates: { FileSystemWriteFails: 1 },
                setup: async function() {
                    await waitFor(10);
                    Assert.succeeded(File.write('/work/fixture.txt', 'the fixture', { createDirectories: true }));
                },
            },
        );
        // The setup's write lands, and the work's fails, as every write does at this rate.
        Assert.has(run, { ending: 'Settled', result: { fixture: 'the fixture', written: 'Failure' } });
        const off = run.trace.indexOf('faults off');
        const armed = run.trace.indexOf('faults armed');
        const firstFault = run.trace.findIndex(function(line) {
            return line.startsWith('fault ');
        });
        Assert.between(off, 0, armed);
        Assert.atLeast(firstFault, armed + 1, 'no fault is drawn before the faults are armed');
    });

    Test.case('leaves the trace of a run without one as it was', async function() {
        const run = await Simulation.run(1, busyWork, { faultRates: { FileSystemWriteFails: 0.3 } });
        Assert.doesNotContain(run.trace, 'faults off');
        Assert.doesNotContain(run.trace, 'faults armed');
    });

    Test.case('ends the run Threw when it throws, before the work begins', async function() {
        let workRan = false;
        const run = await Simulation.run(
            1,
            function() {
                workRan = true;
            },
            {
                setup: function() {
                    throw new Error('the setup failed');
                },
            },
        );
        Assert.has(run, { ending: 'Threw', error: Shape.has({ message: 'the setup failed' }) });
        Assert.false(workRan);
    });
});

Test.group('a simulated database', function() {
    Test.case(
        'keeps what committed and nothing of a transaction open at the crash, wherever a write or a commit crashes',
        async function(testContext) {
            // How many seeds crashed at each crash point, by its place in recordsCrashPoints.
            const crashesAtPoint: number[] = recordsCrashPoints.map(function() {
                return 0;
            });
            for(let seed = 0; seed < 300; seed++) {
                const run = await Simulation.run(seed, recordEntries, {
                    faultRates: { DatabaseSqliteCrash: 0.1 },
                    afterCrash: readEntries,
                });
                const decisions = databaseCrashDecisions(run.trace);
                const crashPoint = decisions.findIndex(function(decision) {
                    return decision.happened;
                });
                if(crashPoint === -1) {
                    Assert.has(
                        run,
                        { ending: 'Settled', lives: 1, result: ['old', 'first', 'second'] },
                        `seed ${String(seed)}`,
                    );
                    continue;
                }
                const expected = recordsCrashPoints[crashPoint];
                if(expected === undefined) {
                    return Assert.fail(`seed ${String(seed)} crashed past the last crash point`);
                }
                Assert.equal(
                    decisions.slice(0, crashPoint + 1).map(function(decision) {
                        return decision.subject;
                    }),
                    recordsCrashPoints.slice(0, crashPoint + 1).map(function(point) {
                        return point.subject;
                    }),
                    `seed ${String(seed)} asked at the crash points in order`,
                );
                Assert.has(run, { ending: 'Settled', result: expected.entries }, `seed ${String(seed)}`);
                crashesAtPoint[crashPoint] = (crashesAtPoint[crashPoint] ?? 0) + 1;
            }
            testContext.log(`crashes at each crash point: ${crashesAtPoint.join(', ')}`);
            // Between the transaction's writes, as its commit starts, and once it has landed.
            Assert.atLeast(crashesAtPoint[7] ?? 0, 1, "some seed crashed between the transaction's two writes");
            Assert.atLeast(crashesAtPoint[8] ?? 0, 1, 'some seed crashed as the commit started');
            Assert.atLeast(crashesAtPoint[9] ?? 0, 1, 'some seed crashed once the commit had landed');
        },
    );

    Test.case('replays a database crash exactly: the same seed twice, the same trace and hash', async function() {
        const options = { faultRates: { DatabaseSqliteCrash: 0.1 }, afterCrash: readEntries };
        let crashed = 0;
        for(let seed = 0; seed < 20; seed++) {
            const first = await Simulation.run(seed, recordEntries, options);
            const second = await Simulation.run(seed, recordEntries, options);
            Assert.equal(second.traceHash, first.traceHash, `seed ${String(seed)}`);
            Assert.equal(second.trace, first.trace, `seed ${String(seed)}`);
            if(first.lives > 1) {
                crashed++;
            }
        }
        Assert.atLeast(crashed, 1, 'some seed crashed the database');
    });

    Test.case('rolls back a transaction left open across an await when the machine crashes', async function() {
        // Whether the database is inside a transaction, and the entries it holds.
        const databaseState = function(): { inTransaction: boolean; entries: readonly string[] | undefined } {
            const connection = requireSuccessOutcome(DatabaseSqlite.open(recordsPath)).connection;
            return { inTransaction: connection.inTransaction(), entries: entriesOn(connection) };
        };
        const run = await Simulation.run(
            1,
            async function() {
                const connection = requireSuccessOutcome(DatabaseSqlite.open(recordsPath)).connection;
                connection.execute('CREATE TABLE entries (value TEXT)');
                connection.write('INSERT INTO entries VALUES (?)', 'old');
                connection.execute('BEGIN IMMEDIATE');
                connection.write('INSERT INTO entries VALUES (?)', 'uncommitted');
                await waitFor(5);
                // The machine crashes as this write starts, with the transaction still open.
                Assert.succeeded(File.write('/a.txt', 'a'));
                return databaseState();
            },
            { faultRates: { FileSystemCrash: 1 }, lifeLimit: 2, afterCrash: databaseState },
        );
        Assert.has(run, { ending: 'Settled', lives: 2, result: { inTransaction: false, entries: ['old'] } });
    });
});

Test.simulate(
    'keeps a document saved by renaming whole through a crash anywhere',
    { seeds: 200, ...crashingWorld, afterCrash: documentIsWhole },
    saveByRenaming,
);

Test.simulate(
    "runs its setup in each seed's world with every fault off, before the body",
    {
        seeds: 25,
        faultRates: { FileSystemWriteFails: 1 },
        setup: function() {
            Assert.succeeded(File.write('/fixture/planted.txt', 'planted', { createDirectories: true }));
        },
    },
    function() {
        Assert.has(File.readText('/fixture/planted.txt'), { outcome: 'Success', text: 'planted' });
        Assert.failed(File.write('/fixture/planted.txt', 'written by the body'));
    },
);

Test.simulate('reads back what it wrote after waiting, under every seed', { seeds: 25 }, async function() {
    const token = Random.token(12);
    await waitFor(Random.integerBelow(10_000));
    Assert.succeeded(File.write('/notes/today.txt', token, { createDirectories: true }));
    await waitFor(250);
    Assert.has(File.readText('/notes/today.txt'), { outcome: 'Success', text: token });
});
