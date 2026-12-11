/*
 * Checks the ending: held children stopped by their own stops, a released one left alone, one that doesn't hold the
 * process stopped as it exits, a listener told of each child entered, the streams flushed before the exit, the exit
 * reaching the process in effect, and Program holding a child it starts until that child exits, while a child started
 * not to hold the process, or a program that never started, is never held. The endings hand their own children and
 * streams, and their own exit or a process of their own, so none stops another test's child or ends this process; the
 * one that ends a real process does it in a child, whose reader leaves before it ends.
 */

// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { currentProcess, Process, runWithProcess } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { heldChildren, ProcessHeldChildren } from '@nexus/source/system/process/ProcessEnding';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';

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

Test.group('Process.end', function() {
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

        await Process.end(70, {
            children,
            streams: [stream('standard output'), stream('standard error')],
            exit: function(exitCode) {
                happened.push(`exited ${String(exitCode)}`);
            },
        });

        Assert.equal(happened, ['stopped a child', 'flushed standard output', 'flushed standard error', 'exited 70']);
    });

    Test.case('exits through the process in effect when no exit is handed in', async function() {
        const happened: string[] = [];
        const standIn = {
            ...currentProcess(),
            exit: function(exitCode: number): never {
                happened.push(`the stand-in exited ${String(exitCode)}`);
                throw new Error('the stand-in has exited');
            },
        };

        await Assert.rejects(
            runWithProcess(standIn, function() {
                return Process.end(143, {
                    children: heldChildren(),
                    streams: [
                        {
                            write: function(chunk, callback) {
                                happened.push('flushed standard output');
                                callback();
                            },
                        },
                    ],
                });
            }),
            { message: 'the stand-in has exited' },
        );

        Assert.equal(happened, ['flushed standard output', 'the stand-in exited 143']);
    });

    Test.case('ends with its own code, and no crash, when its reader left before the flush', function() {
        /*
         * The child writes a byte at a time until a write answers `EPIPE`, so the reader, `head -c 1`, has surely gone,
         * then ends with 3. Its flush then writes to the closed pipe, and that error must be heard, not thrown.
         */
        const processModule = Path.join(import.meta.dirname, '..', 'Process.ts');
        const outputModule = Path.join(import.meta.dirname, '..', 'StandardOutput.ts');
        const enterNodeEnvironment = Path.join(
            import.meta.dirname,
            '..',
            '..',
            'environment',
            'EnterNodeEnvironment.ts',
        );
        const script =
            `import { Process } from ${encodeJson(processModule)};\n` +
            `import { StandardOutput } from ${encodeJson(outputModule)};\n` +
            'for(;;) {\n' +
            "    const written = StandardOutput.writeNow('x');\n" +
            "    if(written.outcome === 'Failure' && written.code === 'EPIPE') break;\n" +
            '}\n' +
            'await Process.end(3);\n';
        const child = [
            Process.runtimePath(),
            '--import',
            'tsx',
            '--import',
            enterNodeEnvironment,
            '--input-type=module',
            '--eval',
            script,
        ]
            .map(function(word) {
                return `'${word.replaceAll("'", "'\\''")}'`;
            })
            .join(' ');
        const result = Program.run('/bin/sh', ['-c', `{ ${child}; echo "ended $?" >&2; } | head -c 1`], {
            timeoutInMilliseconds: 30_000,
        });

        Assert.succeeded(result);
        Assert.equal(result.standardOutput, 'x');
        Assert.equal(result.standardError, 'ended 3\n');
    });
});

Test.group('ProcessHeldChildren', function() {
    Test.case('holds a child Program starts until it exits', async function() {
        const before = ProcessHeldChildren.count();
        const started = await Program.startChild(Process.runtimePath(), ['--eval', waitingScript]);
        Assert.succeeded(started);

        Assert.equal(ProcessHeldChildren.count(), before + 1);
        started.child.stop();
        await started.child.ended;

        Assert.equal(ProcessHeldChildren.count(), before);
    });

    Test.case('never holds a program that could not start, run alone or in a pipeline', async function(testContext) {
        const missing = Path.join(testContext.temporaryDirectory(), 'no-such-program');
        const before = ProcessHeldChildren.count();

        const ran = await Program.runAsynchronously(missing, []);
        Assert.failed(ran);
        Assert.equal(ran.failure, 'NotFound');
        const piped = await Program.pipeline([{ command: missing, commandArguments: [] }]);
        Assert.failed(piped);
        Assert.equal(piped.failure, 'NotFound');

        Assert.equal(ProcessHeldChildren.count(), before);
    });

    Test.case('never holds a child started not to hold this process', async function() {
        const before = ProcessHeldChildren.count();
        const started = await Program.startChild(Process.runtimePath(), ['--eval', waitingScript], {
            holdsProcess: false,
        });
        Assert.succeeded(started);

        Assert.equal(ProcessHeldChildren.count(), before);
        /*
         * The child doesn't hold this process, so the test holds it while it waits for the child's end. Without the
         * hold, a process with nothing else open, as a suite runner's shard is once its last file has loaded, ends
         * before the child's exit is heard, and the test is cancelled with its wait unsettled.
         */
        const holding = Clock.schedule(noOperation, 60_000);
        try {
            started.child.stop();
            await started.child.ended;
        }
        finally {
            holding.cancel();
        }
    });
});
