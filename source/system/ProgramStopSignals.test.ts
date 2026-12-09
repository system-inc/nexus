/*
 * Checks the stop signals: the hooks run when a signal comes and the program ends with the code a shell reports for
 * that signal, a hook past the deadline left behind, a failing hook written without keeping the others or the ending
 * from running, and a second signal ending the program at once. Every case hands its own signals, writer and ending,
 * on its manual clock, so none listens on or ends this process.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import type { ProgramStopSignalEventsInterface, ProgramStopSignalType } from '@nexus/source/system/ProgramStopSignals';
import {
    installProgramStopSignals,
    onProgramStop,
    programStopSignalExitCode,
} from '@nexus/source/system/ProgramStopSignals';
import type { TestContext } from '@nexus/source/testing/Test';
import { Test } from '@nexus/source/testing/Test';

// Signals of a test's own, which it sends by hand.
interface FakeSignalsInterface extends ProgramStopSignalEventsInterface {
    readonly send: (signal: ProgramStopSignalType) => void;
}

function fakeSignals(): FakeSignalsInterface {
    const listeners = new Map<ProgramStopSignalType, Set<(signal: ProgramStopSignalType) => void>>();
    return {
        on: function(signal, listener) {
            const forSignal = listeners.get(signal) ?? new Set();
            forSignal.add(listener);
            listeners.set(signal, forSignal);
        },
        off: function(signal, listener) {
            listeners.get(signal)?.delete(listener);
        },
        send: function(signal) {
            for(const listener of listeners.get(signal) ?? []) {
                listener(signal);
            }
        },
    };
}

// What a case's stopping did: what it wrote and the codes it ended with.
interface StoppingRecordInterface {
    readonly signals: FakeSignalsInterface;
    readonly written: string[];
    readonly endings: number[];
}

// Installs the stop signals over signals of the case's own, let go when the case ends.
function installed(testContext: TestContext, deadlineInMilliseconds = 1_000): StoppingRecordInterface {
    const record: StoppingRecordInterface = { signals: fakeSignals(), written: [], endings: [] };
    const release = installProgramStopSignals({
        signals: record.signals,
        deadlineInMilliseconds,
        write: function(text) {
            record.written.push(text);
        },
        end: async function(exitCode) {
            record.endings.push(exitCode);
        },
    });
    testContext.afterTest(function() {
        release();
    });
    return record;
}

// Registers a stop hook for the case alone, taken back when the case ends.
function hookedUntilTheEnd(testContext: TestContext, hook: () => void | Promise<void>): void {
    const takeBack = onProgramStop(hook);
    testContext.afterTest(function() {
        takeBack();
    });
}

// A hook that never settles until the case ends, as one stuck on a server that won't close.
function hookedStuck(testContext: TestContext): void {
    const stuck = Promise.withResolvers<void>();
    hookedUntilTheEnd(testContext, function() {
        return stuck.promise;
    });
    testContext.afterTest(function() {
        stuck.resolve();
    });
}

Test.group('installProgramStopSignals', function() {
    Test.table(
        'ends with the code a shell reports for the signal',
        { manualClock: true },
        [
            { name: 'an interrupt', signal: 'SIGINT', exitCode: 130 },
            { name: 'a termination', signal: 'SIGTERM', exitCode: 143 },
        ] satisfies readonly {
            readonly name: string;
            readonly signal: ProgramStopSignalType;
            readonly exitCode: number;
        }[],
        async function(testContext, row) {
            const record = installed(testContext);

            record.signals.send(row.signal);
            await testContext.clock.advanceAsynchronously(0);

            Assert.equal(programStopSignalExitCode(row.signal), row.exitCode);
            Assert.equal(record.endings, [row.exitCode]);
        },
    );

    Test.case(
        'runs every hook before it ends, a failing one written and the rest still run',
        {
            manualClock: true,
        },
        async function(testContext) {
            const ran: string[] = [];
            hookedUntilTheEnd(testContext, function() {
                ran.push('closed the server');
            });
            hookedUntilTheEnd(testContext, function() {
                throw new Error('the lease was already gone');
            });
            const record = installed(testContext);

            record.signals.send('SIGTERM');
            await testContext.clock.advanceAsynchronously(0);

            Assert.equal(ran, ['closed the server']);
            Assert.equal(record.written, ['a stop hook failed: the lease was already gone']);
            Assert.equal(record.endings, [143]);
        },
    );

    Test.case('ends without a hook that runs past the deadline', { manualClock: true }, async function(testContext) {
        hookedStuck(testContext);
        const record = installed(testContext, 1_000);

        record.signals.send('SIGINT');
        await testContext.clock.advanceAsynchronously(999);
        Assert.equal(record.endings, []);
        await testContext.clock.advanceAsynchronously(1);

        Assert.equal(record.written, ['the stop hooks ran past 1000 ms, so the program ends without them']);
        Assert.equal(record.endings, [130]);
    });

    Test.case('ends at once on a second signal while the hooks run', { manualClock: true }, function(testContext) {
        hookedStuck(testContext);
        const record = installed(testContext);

        record.signals.send('SIGTERM');
        record.signals.send('SIGINT');

        Assert.equal(record.endings, [130]);
    });
});
