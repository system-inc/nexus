/*
 * Checks the ending: held children stopped by their own stops, a released one left alone, one that doesn't hold the
 * process stopped as it exits, a listener told of each child entered, the streams flushed before the exit, and Program
 * holding a child it starts until that child exits, while a child started not to hold the process, or a program that
 * never started, is never held. The endings hand their own children, streams and exit,
 * so none stops another test's child or ends this process.
 */

// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { Program } from '@nexus/source/system/Program';
import { endProgram, heldChildren, ProgramHeldChildren } from '@nexus/source/system/ProgramEnding';
import { Test } from '@nexus/source/testing/Test';

// A child that waits until it is stopped.
const waitingScript = 'setInterval(function() {}, 1000);';

Test.group('heldChildren', function() {
    Test.case('stops each held child by its own stop, and leaves a released one alone', function() {
        const children = heldChildren();
        const stopped: string[] = [];
        children.hold(function() {
            stopped.push('first');
        });
        const releaseSecond = children.hold(function() {
            stopped.push('second');
        });
        releaseSecond();

        Assert.equal(children.stopAll(), 1);
        Assert.equal(stopped, ['first']);
        Assert.equal(children.count(), 0);
    });

    Test.case('stops each child that does not hold the process as the process exits, and no other', function() {
        const exitListeners: (() => void)[] = [];
        const children = heldChildren({
            exitEvents: {
                once: function(event, listener) {
                    exitListeners.push(listener);
                },
            },
        });
        const stopped: string[] = [];
        children.hold(function() {
            stopped.push('holds the process');
        });
        children.hold(function() {
            stopped.push('a proxy');
        }, false);
        const releaseEnded = children.hold(function() {
            stopped.push('a proxy that ended');
        }, false);
        releaseEnded();

        Assert.equal(exitListeners.length, 1);
        for(const listener of exitListeners) {
            listener();
        }

        Assert.equal(stopped, ['a proxy']);
        Assert.equal(children.count(), 1);
    });

    Test.case('tells each listener of every child entered, until it is taken back', function() {
        const children = heldChildren();
        let heard = 0;
        const takeBack = children.onHold(function() {
            heard += 1;
        });
        children.hold(noOperation);
        takeBack();
        children.hold(noOperation);

        Assert.equal(heard, 1);
    });
});

Test.group('endProgram', function() {
    Test.case('stops the held children, then flushes every stream, then exits with the code', async function() {
        const children = heldChildren();
        const happened: string[] = [];
        children.hold(function() {
            happened.push('stopped a child');
        });
        const stream = function(name: string): { readonly write: (chunk: string, callback: () => void) => void } {
            return {
                write: function(chunk, callback) {
                    happened.push(`flushed ${name}`);
                    callback();
                },
            };
        };

        await endProgram(70, {
            children,
            streams: [stream('standard output'), stream('standard error')],
            exit: function(exitCode) {
                happened.push(`exited ${String(exitCode)}`);
            },
        });

        Assert.equal(happened, ['stopped a child', 'flushed standard output', 'flushed standard error', 'exited 70']);
    });
});

Test.group('ProgramHeldChildren', function() {
    Test.case('holds a child Program starts until it exits', async function() {
        const before = ProgramHeldChildren.count();
        const started = await Program.startChild(process.execPath, ['--eval', waitingScript]);
        Assert.succeeded(started);

        Assert.equal(ProgramHeldChildren.count(), before + 1);
        started.child.stop();
        await started.child.ended;

        Assert.equal(ProgramHeldChildren.count(), before);
    });

    Test.case('never holds a program that could not start, run alone or in a pipeline', async function(testContext) {
        const missing = Path.join(testContext.temporaryDirectory(), 'no-such-program');
        const before = ProgramHeldChildren.count();

        const ran = await Program.runAsynchronously(missing, []);
        Assert.failed(ran);
        Assert.equal(ran.failure, 'NotFound');
        const piped = await Program.pipeline([{ command: missing, commandArguments: [] }]);
        Assert.failed(piped);
        Assert.equal(piped.failure, 'NotFound');

        Assert.equal(ProgramHeldChildren.count(), before);
    });

    Test.case('never holds a child started not to hold this process', async function() {
        const before = ProgramHeldChildren.count();
        const started = await Program.startChild(process.execPath, ['--eval', waitingScript], {
            holdsProcess: false,
        });
        Assert.succeeded(started);

        Assert.equal(ProgramHeldChildren.count(), before);
        started.child.stop();
        await started.child.ended;
    });
});
