/*
 * Checks the stop signals: the hooks run when a signal comes and the program ends with the code a shell reports for
 * that signal, a hook past the deadline left behind, a failing hook written without keeping the others or the ending
 * from running, and a second signal ending the program at once. Every case hands its own signals, writer and ending,
 * on its manual clock, so none listens on or ends this process.
 *
 * Then what installs them: the first stop hook registered, once, never in the test environment, and in an armed
 * command line the first child it holds. Those cases hand their own installation, which counts its installs rather
 * than listening on this process, and their own held children.
 */

// Dependencies - Nexus
import { noOperation } from '@nexus/source/coordination/Function';
import { Assert } from '@nexus/source/errors/Assert';
import { heldChildren } from '@nexus/source/system/ProgramEnding';
import type {
    ProgramStopSignalEventsInterface,
    ProgramStopSignalsInstallationInterface,
    ProgramStopSignalType,
} from '@nexus/source/system/ProgramStopSignals';
import {
    armProgramStopSignalsForHeldChildren,
    installProgramStopSignals,
    onProgramStop,
    programStopping,
    programStopSignalExitCode,
    ProgramStopSignalsInstallation,
    programStopSignalsInstallation,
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

// An installation of a case's own and how many times it installed.
interface CountedInstallationInterface {
    readonly installation: ProgramStopSignalsInstallationInterface;
    readonly installs: () => number;
}

// An installation that counts its installs rather than listening on this process, outside the test environment unless
// the case says it is in it.
function countedInstallation(testRunnerOwnsSignals = false): CountedInstallationInterface {
    let installs = 0;
    return {
        installation: programStopSignalsInstallation({
            install: function() {
                installs += 1;
            },
            testRunnerOwnsSignals: function() {
                return testRunnerOwnsSignals;
            },
        }),
        installs: function() {
            return installs;
        },
    };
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

    Test.case(
        'answers the stop under way until it has ended the program, and forgets it once let go',
        { manualClock: true },
        async function(testContext) {
            hookedUntilTheEnd(testContext, noOperation);
            const signals = fakeSignals();
            const endings: number[] = [];
            const release = installProgramStopSignals({
                signals,
                end: async function(exitCode) {
                    endings.push(exitCode);
                },
            });
            testContext.afterTest(function() {
                release();
            });
            Assert.equal(programStopping(), undefined);

            signals.send('SIGTERM');
            const stopping = programStopping();
            Assert.notEqual(stopping, undefined);
            await testContext.clock.advanceAsynchronously(0);
            await stopping;

            Assert.equal(endings, [143]);
            release();
            Assert.equal(programStopping(), undefined);
        },
    );

    Test.case('ends at once on a second signal while the hooks run', { manualClock: true }, function(testContext) {
        hookedStuck(testContext);
        const record = installed(testContext);

        record.signals.send('SIGTERM');
        record.signals.send('SIGINT');

        Assert.equal(record.endings, [130]);
    });
});

Test.group('onProgramStop', function() {
    Test.case('installs the stop signals on the first registration, and only then', function(testContext) {
        const counted = countedInstallation();
        const ran: string[] = [];
        for(const name of ['closed the server', 'let the lease go']) {
            const takeBack = onProgramStop(function() {
                ran.push(name);
            }, counted.installation);
            testContext.afterTest(function() {
                takeBack();
            });
        }

        Assert.equal(counted.installs(), 1);
        Assert.equal(counted.installation.installed(), true);
        // Registering only installs; the hooks wait for a signal.
        Assert.equal(ran, []);
    });

    Test.case(
        'installs nothing in the test environment, where the test runner owns the signals',
        function(testContext) {
            let installs = 0;
            // The test environment's own answer to whether the test runner owns the signals, since this runs in it.
            const installation = programStopSignalsInstallation({
                install: function() {
                    installs += 1;
                },
            });
            hookedUntilTheEnd(testContext, noOperation);
            const takeBack = onProgramStop(noOperation, installation);
            testContext.afterTest(function() {
                takeBack();
            });

            Assert.equal(installs, 0);
            Assert.equal(installation.installed(), false);
            Assert.equal(ProgramStopSignalsInstallation.installed(), false);
        },
    );
});

Test.group('armProgramStopSignalsForHeldChildren', function() {
    Test.case('installs the stop signals once an armed program holds a child, and only once', function(testContext) {
        const children = heldChildren();
        const counted = countedInstallation();
        const disarm = armProgramStopSignalsForHeldChildren({ children, installation: counted.installation });
        testContext.afterTest(function() {
            disarm();
        });

        Assert.equal(counted.installs(), 0);
        children.hold(noOperation);
        children.hold(noOperation);

        Assert.equal(counted.installs(), 1);
    });

    Test.case('installs them at once when a child was held before the arming', function(testContext) {
        const children = heldChildren();
        children.hold(noOperation);
        const counted = countedInstallation();
        const disarm = armProgramStopSignalsForHeldChildren({ children, installation: counted.installation });
        testContext.afterTest(function() {
            disarm();
        });

        Assert.equal(counted.installs(), 1);
    });

    Test.case('installs nothing for a held child when the program is not armed, or was disarmed', function() {
        const children = heldChildren();
        const counted = countedInstallation();
        const release = children.hold(noOperation);
        release();
        Assert.equal(counted.installs(), 0);

        const disarm = armProgramStopSignalsForHeldChildren({ children, installation: counted.installation });
        disarm();
        children.hold(noOperation);

        Assert.equal(counted.installs(), 0);
    });

    Test.case('installs nothing for a held child in the test environment', function(testContext) {
        const children = heldChildren();
        const counted = countedInstallation(true);
        const disarm = armProgramStopSignalsForHeldChildren({ children, installation: counted.installation });
        testContext.afterTest(function() {
            disarm();
        });

        children.hold(noOperation);

        Assert.equal(counted.installs(), 0);
    });
});
