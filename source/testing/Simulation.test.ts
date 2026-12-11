/*
 * Holds the simulation's run loop to driving work to each of its endings without waiting, to replaying a seed exactly,
 * and to what it is for: finding the seed that loses a file. The demonstration saves a document two ways under
 * simulated crashes, writing it in place and flushing it, and writing a temporary file durably then moving it over the
 * document, and the simulation finds seeds that lose the first and none that lose the second.
 */

// Dependencies - Nexus
import { Assert, Shape } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import type { FileSystemFaultyAdapterInterface } from '@nexus/source/file-system/FileSystemFaultyAdapter';
import { Random } from '@nexus/source/security/Random';
import type { SimulationRunType } from '@nexus/source/testing/Simulation';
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

// The file system a run left, as the machine finds it starting again when the run crashed.
function fileSystemAfter(run: SimulationRunType<void>): FileSystemFaultyAdapterInterface {
    return run.ending === 'Crashed' ? run.environment.fileSystem.restart() : run.environment.fileSystem;
}

// What one way of saving does under each of seeds, with the machine crashing at rate at each operation: the seeds
// whose document came back as neither the old text nor the new, and how many runs crashed.
interface SaveUnderCrashesInterface {
    readonly losingSeeds: readonly number[];
    readonly crashedRuns: number;
}

async function saveUnderCrashes(save: () => Promise<void>, seeds: number): Promise<SaveUnderCrashesInterface> {
    const losingSeeds: number[] = [];
    let crashedRuns = 0;
    for(let seed = 0; seed < seeds; seed++) {
        const run = await Simulation.run(seed, save, {
            files: { [documentPath]: oldText },
            faultRates: { FileSystemCrash: 0.15 },
        });
        Assert.oneOf(run.ending, ['Settled', 'Crashed'] as const, `seed ${String(seed)}`);
        crashedRuns += run.ending === 'Crashed' ? 1 : 0;
        const read = fileSystemAfter(run).file.readText(documentPath);
        if(read.outcome === 'Failure' || (read.text !== oldText && read.text !== newText)) {
            losingSeeds.push(seed);
        }
    }
    return { losingSeeds, crashedRuns };
}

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
        'finds a seed that loses a document saved in place, and none that loses one saved by renaming',
        async function(testContext) {
            const inPlace = await saveUnderCrashes(saveInPlace, 200);
            const byRenaming = await saveUnderCrashes(saveByRenaming, 200);
            testContext.log(
                `saved in place: ${String(inPlace.crashedRuns)} of 200 runs crashed, seeds ` +
                    `${inPlace.losingSeeds.join(', ')} lost the document`,
            );
            testContext.log(`saved by renaming: ${String(byRenaming.crashedRuns)} of 200 runs crashed, none lost it`);
            Assert.notEmpty(inPlace.losingSeeds, 'a crash between the write and its flush tears the document');
            Assert.empty(byRenaming.losingSeeds);
            Assert.atLeast(byRenaming.crashedRuns, 40, 'the renaming save was crashed often, at every step');
        },
    );
});

Test.simulate('reads back what it wrote after waiting, under every seed', { seeds: 25 }, async function() {
    const token = Random.token(12);
    await waitFor(Random.integerBelow(10_000));
    Assert.succeeded(File.write('/notes/today.txt', token, { createDirectories: true }));
    await waitFor(250);
    Assert.has(File.readText('/notes/today.txt'), { outcome: 'Success', text: token });
});
