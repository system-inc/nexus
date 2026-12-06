// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Test } from '@nexus/source/testing/Test';
import { StopWatch } from '@nexus/source/time/StopWatch';

Test.group('StopWatch', function() {
    Test.group('constructor', function() {
        Test.case('creates a StopWatch without start time', function() {
            const stopWatch = new StopWatch();
            Assert.notEqual(stopWatch, undefined);
            Assert.equal(stopWatch.getTotalElapsedTime(), 0);
        });

        Test.case('creates a StopWatch with provided start time', function() {
            const startTime = 1000;
            const stopWatch = new StopWatch(startTime);
            Assert.notEqual(stopWatch, undefined);
        });
    });

    Test.group('start', function() {
        Test.case('sets start time using performance.now() when no time provided', function() {
            const stopWatch = new StopWatch();
            stopWatch.start();
            const afterStart = performance.now();

            stopWatch.stop('test', afterStart + 100);
            const totalTime = stopWatch.getTotalElapsedTime();

            Assert.true(totalTime > 90);
            Assert.true(totalTime < 200);
        });

        Test.case('sets start time to provided value', function() {
            const stopWatch = new StopWatch();
            const customStartTime = 5000;
            stopWatch.start(customStartTime);
            stopWatch.stop('test', 6000);

            Assert.equal(stopWatch.getTotalElapsedTime(), 1000);
        });

        Test.case('overrides constructor start time', function() {
            const stopWatch = new StopWatch(1000);
            stopWatch.start(2000);
            stopWatch.stop('test', 3000);

            Assert.equal(stopWatch.getTotalElapsedTime(), 1000);
        });
    });

    Test.group('stop', function() {
        Test.case('sets stop time using performance.now() when no time provided', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);

            const beforeStop = performance.now();
            stopWatch.stop('end');
            const afterStop = performance.now();

            const totalTime = stopWatch.getTotalElapsedTime();
            Assert.true(totalTime > beforeStop - 1100);
            Assert.true(totalTime < afterStop - 900);
        });

        Test.case('sets stop time to provided value', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.stop('end', 2500);

            Assert.equal(stopWatch.getTotalElapsedTime(), 1500);
        });

        Test.case('sets last split name', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('checkpoint', 1500);
            stopWatch.stop('custom-end', 2000);

            const toStringOutput = stopWatch.toString();
            Assert.contains(toStringOutput, 'custom-end');
        });
    });

    Test.group('split', function() {
        Test.case('adds split with current performance.now() time', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);

            const beforeSplit = performance.now();
            stopWatch.split('checkpoint');
            const afterSplit = performance.now();

            const elapsedTime = stopWatch.getElapsedTimeToSplit('checkpoint');
            Assert.true(elapsedTime > beforeSplit - 1100);
            Assert.true(elapsedTime < afterSplit - 900);
        });

        Test.case('adds split with provided time', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('checkpoint', 1500);

            Assert.equal(stopWatch.getElapsedTimeToSplit('checkpoint'), 500);
        });

        Test.case('adds multiple splits', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('split1', 1200);
            stopWatch.split('split2', 1400);
            stopWatch.split('split3', 1600);

            Assert.equal(stopWatch.getElapsedTimeToSplit('split1'), 200);
            Assert.equal(stopWatch.getElapsedTimeToSplit('split2'), 400);
            Assert.equal(stopWatch.getElapsedTimeToSplit('split3'), 600);
        });
    });

    Test.group('getSplitDuration', function() {
        Test.case('returns duration from start time for first split', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('first', 1300);

            Assert.equal(stopWatch.getSplitDuration('first'), 300);
        });

        Test.case('returns duration for first split from start time', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('first', 1200);
            stopWatch.split('second', 1500);

            Assert.equal(stopWatch.getSplitDuration('first'), 200);
        });

        Test.case('measures each split from the immediately preceding one', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(0);
            stopWatch.split('parse', 100);
            stopWatch.split('validate', 150);
            stopWatch.split('persist', 400);

            // Measured from the previous split, not two splits back or the start
            Assert.equal(stopWatch.getSplitDuration('validate'), 50);
            Assert.equal(stopWatch.getSplitDuration('persist'), 250);
        });

        Test.case('throws for a non-existent split name', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('existing', 1200);

            Assert.throws(() => stopWatch.getSplitDuration('non-existent'));
        });
    });

    Test.group('getDurationBetweenSplits', function() {
        Test.case('returns duration between two splits', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('start', 1200);
            stopWatch.split('middle', 1500);
            stopWatch.split('end', 1800);

            Assert.equal(stopWatch.getDurationBetweenSplits('start', 'end'), 600);
            Assert.equal(stopWatch.getDurationBetweenSplits('start', 'middle'), 300);
            Assert.equal(stopWatch.getDurationBetweenSplits('middle', 'end'), 300);
        });

        Test.case('handles same split name for start and end', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('same', 1500);

            Assert.equal(stopWatch.getDurationBetweenSplits('same', 'same'), 0);
        });

        Test.case('handles non-existent split names', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('existing', 1200);

            Assert.equal(stopWatch.getDurationBetweenSplits('non-existent', 'existing'), 0);
            Assert.equal(stopWatch.getDurationBetweenSplits('existing', 'non-existent'), 0);
        });
    });

    Test.group('getElapsedTimeToSplit', function() {
        Test.case('returns elapsed time from start to split', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('checkpoint1', 1300);
            stopWatch.split('checkpoint2', 1700);

            Assert.equal(stopWatch.getElapsedTimeToSplit('checkpoint1'), 300);
            Assert.equal(stopWatch.getElapsedTimeToSplit('checkpoint2'), 700);
        });

        Test.case('returns 0 for non-existent split', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('existing', 1200);

            Assert.equal(stopWatch.getElapsedTimeToSplit('non-existent'), 0);
        });
    });

    Test.group('getTotalElapsedTime', function() {
        Test.case('returns total elapsed time from start to stop', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.stop('end', 2500);

            Assert.equal(stopWatch.getTotalElapsedTime(), 1500);
        });

        Test.case('works with constructor start time', function() {
            const stopWatch = new StopWatch(500);
            stopWatch.stop('end', 1200);

            Assert.equal(stopWatch.getTotalElapsedTime(), 700);
        });

        Test.case('returns 0 when not started or stopped', function() {
            const stopWatch = new StopWatch();
            Assert.equal(stopWatch.getTotalElapsedTime(), 0);
        });
    });

    Test.group('toString', function() {
        Test.case('returns formatted string with no splits', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('dummy', 1200);
            stopWatch.stop('end', 1500);

            const result = stopWatch.toString();
            Assert.contains(result, 'StopWatch {');
            Assert.contains(result, 'end:');
            Assert.contains(result, 'Total Duration: 500 ms');
        });

        Test.case('returns formatted string with single split', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('checkpoint', 1300);
            stopWatch.stop('end', 1600);

            const result = stopWatch.toString();
            Assert.contains(result, 'StopWatch {');
            Assert.contains(result, 'checkpoint: 300 ms');
            Assert.contains(result, 'end: 300 ms');
            Assert.contains(result, 'Total Duration: 600 ms');
        });

        Test.case('returns formatted string with multiple splits', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('split1', 1200);
            stopWatch.split('split2', 1500);
            stopWatch.split('split3', 1700);
            stopWatch.stop('final', 2000);

            const result = stopWatch.toString();
            Assert.contains(result, 'StopWatch {');
            Assert.contains(result, 'split1: 200 ms');
            Assert.contains(result, 'split2: 300 ms');
            Assert.contains(result, 'split3: 200 ms');
            Assert.contains(result, 'final: 300 ms');
            Assert.contains(result, 'Total Duration: 1000 ms');
        });

        Test.case('handles minimal splits', function() {
            const stopWatch = new StopWatch();
            stopWatch.start(1000);
            stopWatch.split('single', 1300);
            stopWatch.stop('end', 1500);

            const result = stopWatch.toString();
            Assert.contains(result, 'StopWatch {');
            Assert.contains(result, 'single: 300 ms');
            Assert.contains(result, 'Total Duration: 500 ms');
        });
    });

    Test.group('integration tests', function() {
        Test.case('handles complete workflow with multiple operations', function() {
            const stopWatch = new StopWatch();

            stopWatch.start(1000);
            stopWatch.split('phase1', 1200);
            stopWatch.split('phase2', 1600);
            stopWatch.split('phase3', 1800);
            stopWatch.stop('complete', 2200);

            Assert.equal(stopWatch.getSplitDuration('phase1'), 200);

            Assert.equal(stopWatch.getDurationBetweenSplits('phase1', 'phase3'), 600);
            Assert.equal(stopWatch.getElapsedTimeToSplit('phase2'), 600);
            Assert.equal(stopWatch.getTotalElapsedTime(), 1200);

            const stringOutput = stopWatch.toString();
            Assert.contains(stringOutput, 'phase1: 200 ms');
            Assert.contains(stringOutput, 'phase2: 400 ms');
            Assert.contains(stringOutput, 'phase3: 200 ms');
            Assert.contains(stringOutput, 'complete: 400 ms');
            Assert.contains(stringOutput, 'Total Duration: 1200 ms');
        });

        Test.case('works with constructor start time and custom times', function() {
            const stopWatch = new StopWatch(500);

            stopWatch.split('early', 800);
            stopWatch.split('middle', 1200);
            stopWatch.stop('done', 1500);

            Assert.equal(stopWatch.getElapsedTimeToSplit('early'), 300);
            Assert.equal(stopWatch.getElapsedTimeToSplit('middle'), 700);
            Assert.equal(stopWatch.getDurationBetweenSplits('early', 'middle'), 400);
            Assert.equal(stopWatch.getTotalElapsedTime(), 1000);
        });
    });
});
