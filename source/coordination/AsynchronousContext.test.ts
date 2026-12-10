// Holds AsynchronousContext to the value each run sees: its own, through every await and timer, beside runs going on
// at once.

// Dependencies - Nexus
import { AsynchronousContext } from '@nexus/source/coordination/AsynchronousContext';
import { delay } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { ClockNativeAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';

// Waits a turn of the timers, so what comes after runs in a callback the run didn't call itself.
async function nextTimer(): Promise<void> {
    await delay(1);
}

Test.group('AsynchronousContext', function() {
    Test.case('answers undefined outside every run', function() {
        const context = new AsynchronousContext<string>();
        Assert.equal(context.get(), undefined);
    });

    Test.case('answers the value a run was given, inside it, and undefined again after', function() {
        const context = new AsynchronousContext<string>();
        const seen = context.run('inside', function() {
            return context.get();
        });
        Assert.equal(seen, 'inside');
        Assert.equal(context.get(), undefined);
    });

    Test.case('answers what the work answers, a promise as the promise', async function() {
        const context = new AsynchronousContext<number>();
        Assert.equal(
            context.run(2, function() {
                return 40;
            }),
            40,
        );
        const answered = await context.run(2, async function() {
            await nextTimer();
            return (context.get() ?? 0) * 21;
        });
        Assert.equal(answered, 42);
    });

    Test.case('keeps the value through awaits, timers and callbacks the work starts', async function() {
        const context = new AsynchronousContext<string>();
        const seen: (string | undefined)[] = [];
        await context.run('carried', async function() {
            await nextTimer();
            seen.push(context.get());
            await new Promise<void>(function(resolve) {
                // The platform's own timer, never a clock in effect, since surviving it is what the case proves.
                ClockNativeAdapter.schedule(function() {
                    seen.push(context.get());
                    resolve();
                }, 1);
            });
            queueMicrotask(function() {
                seen.push(context.get());
            });
            await nextTimer();
        });
        Assert.equal(seen, ['carried', 'carried', 'carried']);
    });

    Test.case('gives each run going on at once its own value', async function() {
        const context = new AsynchronousContext<string>();
        const seen = await Promise.all(
            ['first', 'second', 'third'].map(function(name, index) {
                return context.run(name, async function() {
                    // Each waits a different time, so their turns interleave.
                    await delay(3 - index);
                    await nextTimer();
                    return context.get();
                });
            }),
        );
        Assert.equal(seen, ['first', 'second', 'third']);
    });

    Test.case('lets a run inside another hide its value until the inner run ends', function() {
        const context = new AsynchronousContext<string>();
        context.run('outer', function() {
            context.run('inner', function() {
                Assert.equal(context.get(), 'inner');
            });
            Assert.equal(context.get(), 'outer');
        });
    });

    Test.case('runs work outside every run with runOutside, through its awaits', async function() {
        const context = new AsynchronousContext<string>();
        await context.run('held', async function() {
            const outside = await context.runOutside(async function() {
                await nextTimer();
                return context.get();
            });
            Assert.equal(outside, undefined);
            Assert.equal(context.get(), 'held');
        });
    });

    Test.case('keeps two contexts apart', function() {
        const first = new AsynchronousContext<string>();
        const second = new AsynchronousContext<number>();
        first.run('one', function() {
            second.run(2, function() {
                Assert.equal(first.get(), 'one');
                Assert.equal(second.get(), 2);
            });
            Assert.equal(second.get(), undefined);
        });
    });

    Test.case('lets what the work throws go on up, its value gone after', function() {
        const context = new AsynchronousContext<string>();
        Assert.throws(
            function() {
                context.run('thrown', function() {
                    throw new Error('the work failed');
                });
            },
            { message: 'the work failed' },
        );
        Assert.equal(context.get(), undefined);
    });
});
