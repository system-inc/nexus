// Holds the recording standard output to the lines it records, the console's way, and to the work it is handed to.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { runWithStandardError, StandardError } from '@nexus/source/system/standard-streams/StandardError';
import { standardErrorRecordingAdapter } from '@nexus/source/system/standard-streams/StandardErrorRecordingAdapter';
import { runWithStandardOutput, StandardOutput } from '@nexus/source/system/standard-streams/StandardOutput';
import { standardOutputRecordingAdapter } from '@nexus/source/system/standard-streams/StandardOutputRecordingAdapter';
import { Test } from '@nexus/source/testing/Test';

Test.group('standardOutputRecordingAdapter', function() {
    Test.case(
        'records each write as one line, its trailing line feed left off and its bytes read as UTF-8',
        function() {
            const lines: string[] = [];
            const standardOutput = standardOutputRecordingAdapter(function(line) {
                lines.push(line);
            });

            standardOutput.write('written\n');
            standardOutput.write(new TextEncoder().encode('grüße'));
            runWithStandardOutput(standardOutput, function() {
                StandardOutput.writeLine('a line');
                StandardOutput.writeLine();
            });
            standardOutput.writeValues('%s has %d', 'nexus', 3, { capability: 'Clock' });

            Assert.equal(lines, ['written', 'grüße', 'a line', '', "nexus has 3 { capability: 'Clock' }"]);
        },
    );

    Test.case('writes now, recording the content and answering its bytes', function() {
        const lines: string[] = [];
        const standardOutput = standardOutputRecordingAdapter(function(line) {
            lines.push(line);
        });

        Assert.equal(standardOutput.writeNow('grüße\n'), { outcome: 'Success', writtenBytes: 8 });
        Assert.equal(standardOutput.writeNow(new Uint8Array([98, 10])), { outcome: 'Success', writtenBytes: 2 });
        Assert.equal(lines, ['grüße', 'b']);
    });

    Test.case('is no terminal and has no window', function() {
        const standardOutput = standardOutputRecordingAdapter(function() {
            // Nothing is written here.
        });

        Assert.equal([standardOutput.isTerminal(), standardOutput.window()], [false, undefined]);
    });

    Test.case('makes values into a line by the format given', function() {
        const lines: string[] = [];
        const standardOutput = standardOutputRecordingAdapter(
            function(line) {
                lines.push(line);
            },
            function(...values) {
                return values.map(String).join(' ');
            },
        );

        standardOutput.writeValues('%s', { capability: 'Clock' });

        Assert.equal(lines, ['%s [object Object]']);
    });
});

Test.case(
    'handed to runs, they record what the work prints through the capabilities, after it awaits too',
    async function() {
        const output: string[] = [];
        const errors: string[] = [];

        await runWithStandardOutput(
            standardOutputRecordingAdapter(function(line) {
                output.push(line);
            }),
            function() {
                return runWithStandardError(
                    standardErrorRecordingAdapter(function(line) {
                        errors.push(line);
                    }),
                    async function() {
                        StandardOutput.writeLine('answer');
                        await Promise.resolve();
                        StandardError.writeValues('warned', 2);
                        StandardOutput.writeValues({ count: 1 });
                    },
                );
            },
        );

        Assert.equal(output, ['answer', '{ count: 1 }']);
        Assert.equal(errors, ['warned 2']);
    },
);
