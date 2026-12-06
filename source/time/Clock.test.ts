// Holds the machine's clock to running work after its delay, a delay past the longest one timer holds included.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { SystemClock } from '@nexus/source/time/Clock';

function realDelay(milliseconds: number): Promise<void> {
    return new Promise(function(resolve) {
        setTimeout(resolve, milliseconds);
    });
}

Test.group('SystemClock', function() {
    Test.case('runs work once its delay has passed', async function() {
        let ran = false;
        SystemClock.schedule(function() {
            ran = true;
        }, 5);
        await realDelay(40);
        Assert.true(ran);
    });

    Test.case(
        'holds work whose delay is past the longest one timer holds, rather than running it at once',
        async function() {
            let ran = false;
            const timer = SystemClock.schedule(function() {
                ran = true;
            }, 2_147_483_647 + 1000);
            await realDelay(40);
            timer.cancel();
            Assert.false(ran);
        },
    );

    Test.case('runs nothing it was told to cancel', async function() {
        let ran = false;
        SystemClock.schedule(function() {
            ran = true;
        }, 5).cancel();
        await realDelay(40);
        Assert.false(ran);
    });

    Test.case('reads the time as Date.now does', function() {
        Assert.near(SystemClock.now(), Date.now(), 1000);
    });
});
