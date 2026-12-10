// Holds the recording log to each call's level and values, through runWithLog and the awaits inside it.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { currentLog, Log, type LogLevelType, runWithLog } from '@nexus/source/log/Log';
import { LogNodeAdapter } from '@nexus/source/log/LogNodeAdapter';
import { logRecordingAdapter } from '@nexus/source/log/LogRecordingAdapter';
import { Test } from '@nexus/source/testing/Test';

interface RecordedCallInterface {
    readonly level: LogLevelType;
    readonly values: readonly unknown[];
}

Test.group('logRecordingAdapter', function() {
    Test.case('records each level and its values as they are', function() {
        const calls: RecordedCallInterface[] = [];
        const log = logRecordingAdapter(function(level, values) {
            calls.push({ level, values });
        });
        const detail = { attempt: 2 };

        log.error('failed', detail);
        log.warning('declined');
        log.information('%d done', 3);
        log.debug();

        Assert.equal(calls, [
            { level: 'Error', values: ['failed', detail] },
            { level: 'Warning', values: ['declined'] },
            { level: 'Information', values: ['%d done', 3] },
            { level: 'Debug', values: [] },
        ]);
        Assert.same(calls[0]?.values[1], detail);
    });

    Test.case(
        'hears what work says through runWithLog after an await, and the environment its log after',
        async function() {
            const calls: RecordedCallInterface[] = [];
            const recording = logRecordingAdapter(function(level, values) {
                calls.push({ level, values });
            });

            const answer = await runWithLog(recording, async function() {
                await Promise.resolve();
                Log.warning('slow', 1200);
                Log.information('done');
                return currentLog() === recording;
            });

            Assert.true(answer);
            Assert.equal(calls, [
                { level: 'Warning', values: ['slow', 1200] },
                { level: 'Information', values: ['done'] },
            ]);
            Assert.same(currentLog(), LogNodeAdapter);
        },
    );
});
