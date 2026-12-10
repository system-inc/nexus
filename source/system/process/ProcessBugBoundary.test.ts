/*
 * Checks the bug boundary: a bug reported with its stack and ended with BugExitCode, a failure in its own words and
 * ended with FailureExitCode, a refusal ended with its own code and printed no more, only the first uncaught value
 * ending the process, the boundary let go leaving nothing listening, and its installation installing once and never
 * in the test environment. Every case hands its own events, writer and ending, so none listens on or ends this process.
 */

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { BugError } from '@nexus/source/errors/Bug';
import type { ProcessBugBoundaryEventsInterface } from '@nexus/source/system/process/ProcessBugBoundary';
import {
    BugExitCode,
    FailureExitCode,
    installProcessBugBoundary,
    processBugBoundaryInstallation,
    unhandledReport,
} from '@nexus/source/system/process/ProcessBugBoundary';
import { ProcessRefusalError } from '@nexus/source/system/process/ProcessRefusal';
import { Test } from '@nexus/source/testing/Test';

// Events of a test's own, which it emits by hand.
function fakeEvents(): ProcessBugBoundaryEventsInterface & {
    readonly emit: (thrown: unknown) => void;
    listening: () => number;
} {
    // Each event's listeners, kept apart, as an emitter keeps them; one emit reaches the uncaught exception's.
    const listeners = {
        uncaughtException: new Set<(thrown: unknown) => void>(),
        unhandledRejection: new Set<(thrown: unknown) => void>(),
    };
    return {
        on: function(event, listener) {
            listeners[event].add(listener);
        },
        off: function(event, listener) {
            listeners[event].delete(listener);
        },
        emit: function(thrown) {
            for(const listener of listeners.uncaughtException) {
                listener(thrown);
            }
        },
        listening: function() {
            return listeners.uncaughtException.size + listeners.unhandledRejection.size;
        },
    };
}

Test.group('unhandledReport', function() {
    Test.case('reports a bug with its stack and the bug exit code', function() {
        const bug = new TypeError('cannot read the name of undefined');

        const report = unhandledReport(bug);

        Assert.equal(report.kind, 'Bug');
        Assert.equal(report.exitCode, BugExitCode);
        Assert.startsWith(report.text, 'bug: TypeError: cannot read the name of undefined\n    at ');
    });

    Test.case('reports an error of a BugError class as a bug', function() {
        class SchemaDriftError extends BugError {}

        Assert.equal(unhandledReport(new SchemaDriftError('the schema drifted')).kind, 'Bug');
    });

    Test.table(
        'reports a failure in its own words with the failure exit code',
        [
            { name: 'an error', thrown: new Error('the server did not answer'), text: 'the server did not answer' },
            { name: 'a string', thrown: 'no such file', text: 'no such file' },
        ],
        function(testContext, row) {
            Assert.equal(unhandledReport(row.thrown), { kind: 'Failure', text: row.text, exitCode: FailureExitCode });
        },
    );

    Test.case('reports a refusal with its own message and exit code', function() {
        Assert.equal(unhandledReport(new ProcessRefusalError('the flag --days takes a number', 2)), {
            kind: 'Refusal',
            text: 'the flag --days takes a number',
            exitCode: 2,
        });
    });
});

Test.group('installProcessBugBoundary', function() {
    Test.case(
        'writes what went uncaught and ends with its code, only the first ending the process',
        function(testContext) {
            const events = fakeEvents();
            const written: string[] = [];
            const endings: number[] = [];
            const release = installProcessBugBoundary({
                events,
                write: function(text) {
                    written.push(text);
                },
                end: async function(exitCode) {
                    endings.push(exitCode);
                },
            });
            testContext.afterTest(function() {
                release();
            });

            events.emit(new Error('the server did not answer'));
            events.emit(new RangeError('an index past the end'));

            Assert.equal(written[0], 'the server did not answer');
            Assert.startsWith(written[1] ?? '', 'bug: RangeError: an index past the end');
            Assert.equal(endings, [FailureExitCode]);
        },
    );

    Test.case(
        'ends a refusal with its own code, writing nothing, since its message is already written',
        function(testContext) {
            const events = fakeEvents();
            const written: string[] = [];
            const endings: number[] = [];
            const release = installProcessBugBoundary({
                events,
                write: function(text) {
                    written.push(text);
                },
                end: async function(exitCode) {
                    endings.push(exitCode);
                },
            });
            testContext.afterTest(function() {
                release();
            });

            events.emit(new ProcessRefusalError('the flag --days takes a number', 2));

            Assert.equal(written, []);
            Assert.equal(endings, [2]);
        },
    );

    Test.case('listens on nothing once it is let go', function() {
        const events = fakeEvents();

        const release = installProcessBugBoundary({
            events,
            write: function() {
                // Nothing is emitted, so nothing is written.
            },
            end: async function() {
                // Nothing is emitted, so nothing ends.
            },
        });
        Assert.equal(events.listening(), 2);
        release();

        Assert.equal(events.listening(), 0);
    });
});

Test.group('processBugBoundaryInstallation', function() {
    Test.case('installs once, however many times it is asked', function() {
        let installs = 0;
        const installation = processBugBoundaryInstallation({
            install: function() {
                installs += 1;
            },
            testRunnerOwnsUncaught: function() {
                return false;
            },
        });

        installation.installOnce();
        installation.installOnce();

        Assert.equal(installs, 1);
        Assert.true(installation.installed());
    });

    Test.case('installs nothing where the test runner owns what goes uncaught', function() {
        let installs = 0;
        const installation = processBugBoundaryInstallation({
            install: function() {
                installs += 1;
            },
        });

        installation.installOnce();

        Assert.equal(installs, 0);
        Assert.false(installation.installed());
    });
});
