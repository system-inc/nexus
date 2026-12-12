// Dependencies - Nexus
import { DefaultRetryAttempts, retry } from '@nexus/source/coordination/Retry';
import { Assert } from '@nexus/source/errors/Assert';
import { BugError } from '@nexus/source/errors/Bug';
import { Path } from '@nexus/source/file-system/Path';
import { builtinImportsReachedFrom, builtinImportText } from '@nexus/source/file-system/tests/ModulesLoadedAtRuntime';
import { Test } from '@nexus/source/testing/Test';
import { runWithClock } from '@nexus/source/time/Clock';
import type { ClockManualAdapter } from '@nexus/source/time/clock/ClockManualAdapter';

// Nexus's root, the directory above source/, which `@nexus/*` names.
const nexusRoot = Path.besideModule(import.meta, '..', '..');

/*
 * The one module the waits reach that names a module built into Node, through the clock's asynchronous context. It asks
 * process.getBuiltinModule for node:async_hooks only on a host that has one, so it loads nothing where Node is not, as
 * environment/tests/EnvironmentNodeImports.json says.
 */
const hostAsynchronousLocalStorageModule = 'source/coordination/asynchronous-context/NativeAsynchronousLocalStorage.ts';

// What the call under test answers: a value, or a failure of a kind retry may be told to try again or not.
type AnswerType =
    | { readonly outcome: 'Success'; readonly value: string }
    | { readonly outcome: 'Failure'; readonly failure: 'Unreachable' | 'Refused'; readonly message: string };

const unreachable: AnswerType = { outcome: 'Failure', failure: 'Unreachable', message: 'the server did not answer' };
const refused: AnswerType = { outcome: 'Failure', failure: 'Refused', message: 'the server said no' };
const answered: AnswerType = { outcome: 'Success', value: 'the answer' };

// A call that answers the given answers in turn, keeping the try it was told and the clock's time at each, so a test
// reads how many times it was tried, and when.
function callAnsweringInTurn(
    clock: ClockManualAdapter,
    answers: readonly AnswerType[],
): {
    readonly operation: (attempt: number) => Promise<AnswerType>;
    readonly attempts: number[];
    readonly timesInMilliseconds: number[];
} {
    const attempts: number[] = [];
    const timesInMilliseconds: number[] = [];
    return {
        operation: function(attempt) {
            attempts.push(attempt);
            timesInMilliseconds.push(clock.elapsedInMilliseconds());
            const answer = answers[attempts.length - 1];
            if(answer === undefined) {
                throw new Error(`the call was tried ${attempts.length} times, more than its ${answers.length} answers`);
            }
            return Promise.resolve(answer);
        },
        attempts,
        timesInMilliseconds,
    };
}

Test.group('retry', function() {
    Test.case('answers the first success without waiting', async function(testContext) {
        const call = callAnsweringInTurn(testContext.clock, [answered]);

        Assert.equal(await retry(call.operation, { clock: testContext.clock }), answered);
        Assert.equal(call.attempts, [1]);
        Assert.equal(testContext.clock.pendingCount(), 0);
    });

    Test.case('tries again after a failure, each wait twice the last, until it succeeds', async function(testContext) {
        const clock = testContext.clock;
        const call = callAnsweringInTurn(clock, [unreachable, unreachable, answered]);
        const retrying = retry(call.operation, { clock, minimumInMilliseconds: 100, jitter: false });

        await clock.advanceAsynchronously(1_000);

        Assert.equal(await retrying, answered);
        Assert.equal(call.attempts, [1, 2, 3]);
        Assert.equal(call.timesInMilliseconds, [0, 100, 300]);
    });

    Test.case(
        'answers the last failure once its attempts run out, having tried that many times',
        async function(testContext) {
            const clock = testContext.clock;
            const call = callAnsweringInTurn(clock, [unreachable, unreachable, unreachable, unreachable]);
            const retrying = retry(call.operation, { clock, attempts: 4, minimumInMilliseconds: 10, jitter: false });

            await clock.advanceAsynchronously(1_000);

            Assert.equal(await retrying, unreachable);
            Assert.equal(call.attempts, [1, 2, 3, 4]);
            Assert.equal(clock.pendingCount(), 0);
        },
    );

    Test.case('tries three times when told no number of attempts', async function(testContext) {
        const clock = testContext.clock;
        const call = callAnsweringInTurn(clock, [unreachable, unreachable, unreachable]);
        const retrying = retry(call.operation, { clock, minimumInMilliseconds: 10, jitter: false });

        await clock.advanceAsynchronously(1_000);

        Assert.equal(await retrying, unreachable);
        Assert.equal(call.attempts.length, DefaultRetryAttempts);
        Assert.equal(DefaultRetryAttempts, 3);
    });

    Test.case('answers a failure isRetryable refuses at once, without waiting', async function(testContext) {
        const clock = testContext.clock;
        const call = callAnsweringInTurn(clock, [unreachable, refused]);
        const retrying = retry(call.operation, {
            clock,
            attempts: 5,
            minimumInMilliseconds: 100,
            jitter: false,
            isRetryable: function(failure) {
                return failure.failure === 'Unreachable';
            },
        });

        await clock.advanceAsynchronously(100);

        Assert.equal(await retrying, refused);
        Assert.equal(call.attempts, [1, 2]);
        Assert.equal(clock.pendingCount(), 0);
    });

    Test.case(
        'tells onRetry each failure it tries again, its try and the wait, but not the last',
        async function(testContext) {
            const clock = testContext.clock;
            const call = callAnsweringInTurn(clock, [unreachable, refused, unreachable]);
            const heard: { readonly message: string; readonly attempt: number; readonly waitInMilliseconds: number }[] =
                [];
            const retrying = retry(call.operation, {
                clock,
                minimumInMilliseconds: 100,
                jitter: false,
                onRetry: function(failure, attempt, waitInMilliseconds) {
                    heard.push({ message: failure.message, attempt, waitInMilliseconds });
                },
            });

            await clock.advanceAsynchronously(1_000);

            Assert.equal(await retrying, unreachable);
            Assert.equal(heard, [
                { message: unreachable.message, attempt: 1, waitInMilliseconds: 100 },
                { message: refused.message, attempt: 2, waitInMilliseconds: 200 },
            ]);
        },
    );

    Test.case('jitters each wait with the random it is given', async function(testContext) {
        const clock = testContext.clock;
        const call = callAnsweringInTurn(clock, [unreachable, unreachable, answered]);
        // A random of 0 halves each wait, held at the minimum: 100 stays 100, and 200 becomes 100.
        const retrying = retry(call.operation, {
            clock,
            minimumInMilliseconds: 100,
            random: function() {
                return 0;
            },
        });

        await clock.advanceAsynchronously(1_000);

        Assert.equal(await retrying, answered);
        Assert.equal(call.timesInMilliseconds, [0, 100, 200]);
    });

    Test.case('waits on the clock in effect when handed none', async function(testContext) {
        const clock = testContext.clock;
        const call = callAnsweringInTurn(clock, [unreachable, answered]);
        const retrying = runWithClock(clock, function() {
            return retry(call.operation, { minimumInMilliseconds: 100, jitter: false });
        });

        await clock.advanceAsynchronously(99);
        Assert.equal(call.attempts, [1]);
        await clock.advanceAsynchronously(1);

        Assert.equal(await retrying, answered);
        Assert.equal(call.timesInMilliseconds, [0, 100]);
    });

    Test.case('lets a bug the call throws go on up as itself, never trying again', async function(testContext) {
        const bug = new BugError('the request was built wrong');
        let tries = 0;
        const rejection = await Assert.rejects(
            retry(
                function(): Promise<AnswerType> {
                    tries++;
                    return Promise.reject(bug);
                },
                { clock: testContext.clock },
            ),
        );

        Assert.same(rejection, bug);
        Assert.equal(tries, 1);
        Assert.equal(testContext.clock.pendingCount(), 0);
    });

    Test.case(
        'lets any other error the call throws go on up as itself, never trying again',
        async function(testContext) {
            const thrown = new Error('a call that throws rather than answering its failure');
            let tries = 0;
            const rejection = await Assert.rejects(
                retry(
                    function(): AnswerType {
                        tries++;
                        throw thrown;
                    },
                    { clock: testContext.clock },
                ),
            );

            Assert.same(rejection, thrown);
            Assert.equal(tries, 1);
        },
    );

    Test.case('refuses a number of attempts that is not a whole number of at least 1', async function(testContext) {
        for(const attempts of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
            const call = callAnsweringInTurn(testContext.clock, [answered]);
            await Assert.rejects(retry(call.operation, { attempts, clock: testContext.clock }), {
                name: 'RangeError',
                message: /attempts must be a whole number of at least 1/u,
            });
            Assert.equal(call.attempts, [], 'the call is not tried with attempts it cannot count');
        }
    });

    Test.case('loads no module built into Node, so a Worker lacking Node compatibility loads it', function() {
        const unlisted = builtinImportsReachedFrom(nexusRoot, 'source/coordination/Retry.ts').filter(
            function(builtinImport) {
                return builtinImport.module !== hostAsynchronousLocalStorageModule;
            },
        );

        Assert.empty(
            unlisted.map(builtinImportText),
            'Retry.ts is for Workers as well as Node, so nothing it loads may load a module built into Node',
        );
    });
});
