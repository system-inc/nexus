// Holds reportIfBug to writing a bug, naming where and with its stack, to the log's error level or the writer it is
// handed, and to writing nothing for a failure, which comes back for the catch to report.

// Dependencies - Node
import * as NodeVirtualMachine from 'node:vm';

// Dependencies - Nexus
import { Assert, AssertionError } from '@nexus/source/errors/Assert';
import { BugError } from '@nexus/source/errors/Bug';
import { reportIfBug } from '@nexus/source/errors/BugReport';
import { Log, type LogLevelType, runWithLog } from '@nexus/source/log/Log';
import { logCloudflareWorkerEnvelope } from '@nexus/source/log/LogCloudflareWorkerAdapter';
import { logRecordingAdapter } from '@nexus/source/log/LogRecordingAdapter';
import { Test } from '@nexus/source/testing/Test';

// A thrown value, named by what it is.
interface ThrownRowInterface {
    readonly name: string;
    readonly value: unknown;
}

const bugRows: readonly ThrownRowInterface[] = [
    { name: 'a failed assertion', value: new AssertionError('broken') },
    { name: 'a type error', value: new TypeError('not a function') },
    { name: 'a bug error', value: new BugError('our bug') },
    {
        name: 'a type error made in another realm',
        value: NodeVirtualMachine.runInNewContext('new TypeError("elsewhere")'),
    },
];

const failureRows: readonly ThrownRowInterface[] = [
    { name: 'a plain error', value: new Error('expected') },
    { name: 'a system error with a code', value: Object.assign(new Error('no such file'), { code: 'ENOENT' }) },
    { name: 'a string', value: 'expected' },
    { name: 'undefined', value: undefined },
];

// A line said to the log: its level and its values.
interface SaidInterface {
    readonly level: LogLevelType;
    readonly values: readonly unknown[];
}

Test.group('reportIfBug', function() {
    Test.table('writes a bug, naming where, with its stack, and answers true', bugRows, function(testContext, row) {
        const written: string[] = [];
        Assert.true(
            reportIfBug(row.value, 'the claim sweep', function(text) {
                written.push(text);
            }),
        );
        Assert.equal(written.length, 1);
        Assert.matches(written[0] ?? '', /^bug in the claim sweep: /);
    });

    Test.case("writes a bug's stack, which says where the code went wrong", function() {
        const error = new TypeError('not a function');
        const written: string[] = [];
        reportIfBug(error, 'the claim sweep', function(text) {
            written.push(text);
        });
        Assert.equal(written, [`bug in the claim sweep: ${error.stack ?? ''}`]);
    });

    Test.case("writes the stack of a bug made in another realm, which instanceof wouldn't know", function() {
        const error: unknown = NodeVirtualMachine.runInNewContext('new TypeError("elsewhere")');
        const written: string[] = [];
        reportIfBug(error, 'the claim sweep', function(text) {
            written.push(text);
        });
        Assert.matches(written[0] ?? '', /^bug in the claim sweep: TypeError: elsewhere\n\s+at /);
    });

    Test.table('writes nothing for a failure and answers false', failureRows, function(testContext, row) {
        const written: string[] = [];
        Assert.false(
            reportIfBug(row.value, 'the claim sweep', function(text) {
                written.push(text);
            }),
        );
        Assert.empty(written);
    });

    Test.case('writes a bug to the log in effect at its error level when handed no writer', function() {
        const error = new TypeError('not a function');
        const said: SaidInterface[] = [];
        const log = logRecordingAdapter(function(level, values) {
            said.push({ level, values });
        });
        Assert.true(
            runWithLog(log, function() {
                return reportIfBug(error, 'the claim sweep');
            }),
        );
        Assert.equal(said, [{ level: 'Error', values: ['Bug', { where: 'the claim sweep' }, error] }]);
    });

    Test.case('writes a bug to the Log it is handed, with the facts that Log carries', function() {
        const error = new TypeError('not a function');
        const facts: unknown[] = [];
        const log = logRecordingAdapter(function(level, values, context) {
            facts.push({ level, values, context });
        });
        runWithLog(log, function() {
            reportIfBug(error, 'the tax lookup', Log.with({ requestId: 'r_7f3a', source: 'CommerceModule' }));
        });
        Assert.equal(facts, [
            {
                level: 'Error',
                values: ['Bug', { where: 'the tax lookup' }, error],
                context: { requestId: 'r_7f3a', source: 'CommerceModule' },
            },
        ]);
    });

    Test.case('gives a Worker log the event Bug, so where it was never splits one bug into many issues', function() {
        const error = new TypeError('not a function');
        const said: SaidInterface[] = [];
        const log = logRecordingAdapter(function(level, values) {
            said.push({ level, values });
        });
        runWithLog(log, function() {
            reportIfBug(error, 'answering GET /orders/481 at 127.0.0.1:54123');
        });
        Assert.has(logCloudflareWorkerEnvelope('Error', said[0]?.values ?? [], {}, '2026-12-12T03:00:00.000Z'), {
            identifier: 'Bug',
            data: { where: 'answering GET /orders/481 at 127.0.0.1:54123' },
            message: 'not a function',
            stack: error.stack ?? '',
        });
    });

    Test.case('says nothing to the log for a failure when handed no writer', function() {
        const said: SaidInterface[] = [];
        const log = logRecordingAdapter(function(level, values) {
            said.push({ level, values });
        });
        Assert.false(
            runWithLog(log, function() {
                return reportIfBug(new Error('expected'), 'the claim sweep');
            }),
        );
        Assert.empty(said);
    });
});
