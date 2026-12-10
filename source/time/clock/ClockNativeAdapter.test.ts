// Holds the machine's clock to running work after its delay, a delay past the longest one timer holds included.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';
import { ClockNativeAdapter, ClockNativeUnheldAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';

// The module under test, by its path, for a child to import.
const clockNativeAdapterModule = Path.join(import.meta.dirname, 'ClockNativeAdapter.ts');

// Runs a child that schedules work a minute off on the clock named, and answers what it wrote before it ended, or how
// it failed. The run's own bound stops a child that waits the minute out.
function scheduleInChild(
    clock: 'ClockNativeAdapter' | 'ClockNativeUnheldAdapter',
    delayInMilliseconds: number,
): string {
    const script =
        `import { ${clock} } from ${encodeJson(clockNativeAdapterModule)};\n` +
        "process.on('exit', () => process.stdout.write('ended'));\n" +
        `${clock}.schedule(() => process.stdout.write('ran '), ${String(delayInMilliseconds)});\n`;
    const result = Program.run(Process.runtimePath(), ['--import', 'tsx', '--input-type=module', '--eval', script], {
        timeoutInMilliseconds: 30_000,
    });
    Assert.succeeded(result);
    return result.standardOutput;
}

// Waits on the machine's own clock, which is the one under test.
function realDelay(milliseconds: number): Promise<void> {
    return new Promise(function(resolve) {
        ClockNativeAdapter.schedule(resolve, milliseconds);
    });
}

Test.group('ClockNativeAdapter', function() {
    Test.case('runs work once its delay has passed', async function() {
        let ran = false;
        ClockNativeAdapter.schedule(function() {
            ran = true;
        }, 5);
        await realDelay(40);
        Assert.true(ran);
    });

    Test.case(
        'holds work whose delay is past the longest one timer holds, rather than running it at once',
        async function() {
            let ran = false;
            const timer = ClockNativeAdapter.schedule(function() {
                ran = true;
            }, 2_147_483_647 + 1000);
            await realDelay(40);
            timer.cancel();
            Assert.false(ran);
        },
    );

    Test.case('runs nothing it was told to cancel', async function() {
        let ran = false;
        ClockNativeAdapter.schedule(function() {
            ran = true;
        }, 5).cancel();
        await realDelay(40);
        Assert.false(ran);
    });

    Test.case('reads the time as Date.now does', function() {
        Assert.near(ClockNativeAdapter.nowInMilliseconds(), Date.now(), 1000);
    });

    Test.case('reads elapsed time as performance.now does, never backward', function() {
        const firstInMilliseconds = ClockNativeAdapter.elapsedInMilliseconds();
        Assert.near(firstInMilliseconds, performance.now(), 1000);
        Assert.true(ClockNativeUnheldAdapter.elapsedInMilliseconds() >= firstInMilliseconds);
    });
});

Test.group('ClockNativeUnheldAdapter', function() {
    Test.case('lets the process end before its work runs', function() {
        // A delay past the longest one timer holds is chained, and the chain holds nothing either.
        Assert.equal(scheduleInChild('ClockNativeUnheldAdapter', 60_000), 'ended');
        Assert.equal(scheduleInChild('ClockNativeUnheldAdapter', 2_147_483_647 + 1000), 'ended');
    });

    Test.case('runs work when something else holds the process past its delay', function() {
        // ClockNativeAdapter's later work holds the process, so the unheld work, due first, still runs.
        const script =
            `import { ClockNativeAdapter, ClockNativeUnheldAdapter } from ${encodeJson(clockNativeAdapterModule)};\n` +
            "ClockNativeUnheldAdapter.schedule(() => process.stdout.write('unheld '), 5);\n" +
            "ClockNativeAdapter.schedule(() => process.stdout.write('held'), 100);\n";
        const result = Program.run(
            Process.runtimePath(),
            ['--import', 'tsx', '--input-type=module', '--eval', script],
            {
                timeoutInMilliseconds: 30_000,
            },
        );

        Assert.succeeded(result);
        Assert.equal(result.standardOutput, 'unheld held');
    });

    Test.case('runs nothing it was told to cancel', async function() {
        let ran = false;
        ClockNativeUnheldAdapter.schedule(function() {
            ran = true;
        }, 5).cancel();
        await realDelay(40);
        Assert.false(ran);
    });
});

Test.group('ClockNativeAdapter holding the process', function() {
    Test.case('holds the process until its work runs', function() {
        Assert.equal(scheduleInChild('ClockNativeAdapter', 50), 'ran ended');
    });
});
