/*
 * Holds the simulation's run loop to driving work to each of its endings without waiting, to replaying a seed exactly,
 * to starting a program again after a crash, and to what it is for: finding the seed that loses a file. The
 * demonstration saves a document two ways, crashing wherever the seed says and starting again to check the document is
 * the old one or the new one: written in place and flushed, which some seed tears, and written durably under another
 * name and moved over the old, which no seed does.
 */

// Dependencies - Nexus
import { Assert, AssertionError, Shape } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Random } from '@nexus/source/security/Random';
import { Simulation } from '@nexus/source/testing/Simulation';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';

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

Test.simulate(
    'keeps a document saved by renaming whole through a crash anywhere',
    { seeds: 200, ...crashingWorld, afterCrash: documentIsWhole },
    saveByRenaming,
);

Test.simulate('reads back what it wrote after waiting, under every seed', { seeds: 25 }, async function() {
    const token = Random.token(12);
    await waitFor(Random.integerBelow(10_000));
    Assert.succeeded(File.write('/notes/today.txt', token, { createDirectories: true }));
    await waitFor(250);
    Assert.has(File.readText('/notes/today.txt'), { outcome: 'Success', text: token });
});
