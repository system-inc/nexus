/*
 * Holds requireSuccessOutcome to the success it answers and the failure it throws, with a real call and literals, and
 * bestEffort to letting an outcome go, a rejected promise of one reaching the bug report through a recording log.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { isBug } from '@nexus/source/errors/Bug';
import { bestEffort, OutcomeFailureError, requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { type LogLevelType, runWithLog } from '@nexus/source/log/Log';
import { logRecordingAdapter } from '@nexus/source/log/LogRecordingAdapter';
import { nextEventLoopTurn } from '@nexus/source/testing/NextEventLoopTurn';
import { Test } from '@nexus/source/testing/Test';
import { formatAsConsoleDoes } from '@nexus/source/text/ConsoleFormat';

Test.group('requireSuccessOutcome', function() {
    Test.case('answers the very success it was given, its fields typed', function(testContext) {
        const path = Path.join(testContext.temporaryDirectory(), 'Present.txt');
        Assert.succeeded(File.write(path, 'here'));

        const read = File.readText(path);
        const success = requireSuccessOutcome(read);
        Assert.true(Object.is(success, read));
        Assert.equal(success.text, 'here');
    });

    Test.case(
        "throws an OutcomeFailureError with the failure's message, carrying the failure itself",
        function(testContext) {
            const path = Path.join(testContext.temporaryDirectory(), 'Absent.txt');
            const read = File.readText(path);

            const thrown = Assert.throws(
                function() {
                    requireSuccessOutcome(read);
                },
                { name: 'OutcomeFailureError', message: `cannot read ${path}: no such file` },
            );
            Assert.instanceOf(thrown, OutcomeFailureError);
            Assert.true(Object.is(thrown.failure, read));
        },
    );

    Test.case('throws a failure that is no bug, for a boundary to handle as any failure', function() {
        const thrown = Assert.throws(function() {
            requireSuccessOutcome({ outcome: 'Failure', message: 'the server said no' });
        });
        Assert.false(isBug(thrown));
    });
});

// What a recording log heard while work ran, each call as its level and its text, once the work's promises settled.
async function heardWhile(work: () => void): Promise<readonly string[]> {
    const heard: string[] = [];
    const log = logRecordingAdapter(function(level: LogLevelType, values) {
        heard.push(`${level}: ${formatAsConsoleDoes(...values)}`);
    });
    await runWithLog(log, async function() {
        work();
        await nextEventLoopTurn();
    });
    return heard;
}

Test.group('bestEffort', function() {
    Test.case('lets a success go, saying nothing', async function() {
        Assert.equal(
            await heardWhile(function() {
                bestEffort({ outcome: 'Success' }, 'a success needs no word');
                bestEffort(Promise.resolve({ outcome: 'Success' }), 'a success needs no word');
            }),
            [],
        );
    });

    Test.case('lets a failure go, saying nothing, as a call made in best effort is meant to', async function() {
        Assert.equal(
            await heardWhile(function() {
                bestEffort({ outcome: 'Failure', message: 'the reader has gone' }, 'no caller could act on it');
                bestEffort(
                    Promise.resolve({ outcome: 'Failure', message: 'the reader has gone' }),
                    'no caller could act on it',
                );
            }),
            [],
        );
    });

    Test.case('reports a promise that rejects as a bug, named by the reason, never left unhandled', async function() {
        const heard = await heardWhile(function() {
            bestEffort(Promise.reject(new TypeError('end of undefined')), 'the child has exited');
        });
        Assert.equal(heard.length, 1);
        Assert.matches(
            heard[0] ?? '',
            /^Error: Bug \{ where: 'a call made in best effort \(the child has exited\)' \} TypeError: end of undefined/u,
        );
    });

    Test.case('reports a rejection of a kind that is no bug as one, since an outcome never rejects', async function() {
        const heard = await heardWhile(function() {
            bestEffort(Promise.reject(new Error('the disk is full')), 'the file is let go');
        });
        Assert.equal(heard.length, 1);
        Assert.matches(
            heard[0] ?? '',
            /^Error: Bug \{ where: 'a call made in best effort \(the file is let go\)' \} BugError: /u,
        );
        Assert.matches(
            heard[0] ?? '',
            /an outcome's promise rejected, which an outcome never does: Error: the disk is full/u,
        );
    });

    Test.case('takes only an outcome, or a promise of one', function() {
        // @ts-expect-error a value with no outcome is refused
        bestEffort({ written: true }, 'no outcome to let go');
        // @ts-expect-error a promise of no outcome is refused
        bestEffort(Promise.resolve(), 'no outcome to let go');
        // @ts-expect-error a reason is required
        bestEffort({ outcome: 'Success' });
    });
});
