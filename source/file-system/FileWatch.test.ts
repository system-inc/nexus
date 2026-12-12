/*
 * Checks FileWatch.watch against a real temporary directory: what a watch hears and names, what kind of change it says, and
 * whether it holds the process open, each answered by this machine's own system.
 */

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { FileWatch } from '@nexus/source/file-system/FileWatch';
import { Path } from '@nexus/source/file-system/Path';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';

/*
 * How long a watch may take to hear a change before the case fails. macOS tells a watched directory's changes through
 * `fseventsd`, one process serving every watch on the machine, and while the machine or the suite around this file is
 * writing hard it hands a change over seconds late, 12 seconds seen beside the whole nexus suite, with nothing reaching
 * the watch before it, so no earlier sign of readiness can be waited on instead. A watch that hears nothing still
 * fails, only later.
 */
const hearingBoundInMilliseconds = 30_000;

// Waits until check answers true, looking every few milliseconds, or fails once the bound has passed.
async function eventually(check: () => boolean, what: string): Promise<void> {
    const deadline = Clock.elapsedInMilliseconds() + hearingBoundInMilliseconds;
    while(!check()) {
        if(Clock.elapsedInMilliseconds() > deadline) {
            throw new Error(`waited ${hearingBoundInMilliseconds / 1000} seconds and ${what} never happened`);
        }
        await delay(10);
    }
}

Test.group('FileWatch.watch', function() {
    Test.case('tells each change to a file until the watcher is stopped', async function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Watched.txt');
        Assert.succeeded(File.write(path, 'first'));
        let changes = 0;

        const watch = FileWatch.watch(path, {
            changed: function() {
                changes++;
            },
        });
        Assert.succeeded(watch);
        testContext.afterTest(function() {
            watch.watcher.stop();
        });
        // macOS can miss a write made the moment a file's watch starts, so it writes until one is heard.
        await eventually(function() {
            Assert.succeeded(File.append(path, ' more'));
            return changes > 0;
        }, 'a change to the file');
        watch.watcher.stop();
        const changesWhenStopped = changes;
        Assert.succeeded(File.append(path, ' third'));
        await delay(100);
        Assert.equal(changes, changesWhenStopped);
    });

    Test.case('names the entry that changed in a watched directory', async function(testContext) {
        const directory = testContext.temporaryDirectory();
        const names: (string | undefined)[] = [];

        const watch = FileWatch.watch(directory, {
            changed: function(name) {
                names.push(name);
            },
        });
        Assert.succeeded(watch);
        testContext.afterTest(function() {
            watch.watcher.stop();
        });
        // The system starts listening a moment after the watch answers, and drops what came before, so it writes
        // until the entry is heard.
        await eventually(function() {
            Assert.succeeded(File.write(Path.join(directory, 'Arrived.txt'), 'new'));
            return names.includes('Arrived.txt');
        }, 'the new entry named');
    });

    Test.case(
        'hears a change in a directory below with recursive, named by its path below the watched one',
        async function(testContext) {
            const directory = testContext.temporaryDirectory();
            Assert.succeeded(Directory.create(Path.join(directory, 'Inner')));
            const names: (string | undefined)[] = [];

            const watch = FileWatch.watch(
                directory,
                {
                    changed: function(name) {
                        names.push(name);
                    },
                },
                { recursive: true },
            );
            Assert.succeeded(watch);
            testContext.afterTest(function() {
                watch.watcher.stop();
            });
            await eventually(function() {
                Assert.succeeded(File.write(Path.join(directory, 'Inner', 'Deep.txt'), 'new'));
                return names.includes(Path.join('Inner', 'Deep.txt'));
            }, 'the change below named');
        },
    );

    Test.case('fails NotFound for a path with nothing at it', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Absent.txt');

        const watch = FileWatch.watch(path, {
            changed: function() {
                // Nothing is there to change.
            },
        });
        Assert.failed(watch, { message: `cannot watch ${path}: no such file` });
        Assert.equal(watch.failure, 'NotFound');
    });

    Test.case(
        "says Changed for a watched file's content and Renamed once its name is taken away",
        async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const path = Path.join(directory, 'os.db-wal');
            Assert.succeeded(File.write(path, 'first'));
            const changes: string[] = [];

            const watch = FileWatch.watch(path, {
                changed: function(name, change) {
                    changes.push(change);
                },
            });
            Assert.succeeded(watch);
            testContext.afterTest(function() {
                watch.watcher.stop();
            });
            await eventually(function() {
                Assert.succeeded(File.append(path, ' more'));
                return changes.includes('Changed');
            }, 'a change to the content');
            // macOS folds a rename close behind a write into one event it says as Changed, so the name goes back and
            // forth until a rename is heard on its own.
            const aside = Path.join(directory, 'os.db-wal.old');
            await eventually(function() {
                Assert.succeeded(File.exists(path) ? File.move(path, aside) : File.move(aside, path));
                return changes.includes('Renamed');
            }, 'the rename');
        },
    );

    // A watch that holds the process open is among the resources Node counts as keeping it running.
    Test.case('lets the process end with persistent false, and holds it open by default', function(testContext) {
        const directory = testContext.temporaryDirectory();
        const ignoreChanges = function(): void {
            // Only whether the watch holds the process open is asked.
        };
        const holdingWatches = function(): number {
            return process.getActiveResourcesInfo().filter(function(resource) {
                return resource === 'FSEventWrap';
            }).length;
        };
        const before = holdingWatches();

        const loose = FileWatch.watch(directory, { changed: ignoreChanges }, { persistent: false });
        Assert.succeeded(loose);
        testContext.afterTest(function() {
            loose.watcher.stop();
        });
        const afterLoose = holdingWatches();
        const held = FileWatch.watch(directory, { changed: ignoreChanges });
        Assert.succeeded(held);
        testContext.afterTest(function() {
            held.watcher.stop();
        });

        Assert.equal(afterLoose, before);
        Assert.equal(holdingWatches(), before + 1);
    });
});
