// Holds Log to saying each line to the log in effect at its level, with the facts Log.with and logWithContext give it.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import {
    currentLog,
    Log,
    type LogContextInterface,
    type LogLevelType,
    logWithContext,
    runWithLog,
} from '@nexus/source/log/Log';
import { logRecordingAdapter } from '@nexus/source/log/LogRecordingAdapter';
import { Test } from '@nexus/source/testing/Test';

// One line a recording log was handed.
interface SaidInterface {
    readonly level: LogLevelType;
    readonly values: readonly unknown[];
    readonly context: LogContextInterface;
}

// What work said through Log, each line with its level, values and facts.
function saidWhile(work: () => void): SaidInterface[] {
    const said: SaidInterface[] = [];
    runWithLog(
        logRecordingAdapter(function(level, values, context) {
            said.push({ level, values, context });
        }),
        work,
    );
    return said;
}

Test.group('Log', function() {
    Test.case('says each level with no facts of its own', function() {
        const said = saidWhile(function() {
            Log.error('Failed', 1);
            Log.warning('Declined');
            Log.information('Done');
            Log.debug('Looked');
        });

        Assert.equal(said, [
            { level: 'Error', values: ['Failed', 1], context: {} },
            { level: 'Warning', values: ['Declined'], context: {} },
            { level: 'Information', values: ['Done'], context: {} },
            { level: 'Debug', values: ['Looked'], context: {} },
        ]);
    });

    Test.case(
        'with gives every line its facts, a nested with adding to them and winning where both name one',
        function() {
            const requestLog = Log.with({ worker: 'api', release: 'cc868363', requestId: 'r_7f3a', source: 'Worker' });

            const said = saidWhile(function() {
                requestLog.with({ source: 'CommerceModule' }).error('TaxLookupFailed', { orderId: 'ord_8f2k' });
                requestLog.information('Served');
            });

            Assert.equal(said, [
                {
                    level: 'Error',
                    values: ['TaxLookupFailed', { orderId: 'ord_8f2k' }],
                    context: { worker: 'api', release: 'cc868363', requestId: 'r_7f3a', source: 'CommerceModule' },
                },
                {
                    level: 'Information',
                    values: ['Served'],
                    context: { worker: 'api', release: 'cc868363', requestId: 'r_7f3a', source: 'Worker' },
                },
            ]);
        },
    );

    Test.case(
        'a Log made with facts says to the log in effect when each line is said, not when it was made',
        function() {
            const ordersLog = Log.with({ source: 'Orders' });

            const said = saidWhile(function() {
                ordersLog.warning('Late');
            });

            Assert.equal(said, [{ level: 'Warning', values: ['Late'], context: { source: 'Orders' } }]);
        },
    );

    Test.case('logWithContext holds facts for a scope, the facts of the call winning', function() {
        const said = saidWhile(function() {
            runWithLog(logWithContext(currentLog(), { requestId: 'r_1', source: 'Worker' }), function() {
                Log.error('Failed');
                Log.with({ source: 'Orders' }).error('Failed');
            });
        });

        Assert.equal(
            said.map(function(line) {
                return line.context;
            }),
            [
                { requestId: 'r_1', source: 'Worker' },
                { requestId: 'r_1', source: 'Orders' },
            ],
        );
    });
});
