// Holds the recording standard error to the lines it records, the console's way.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { runWithStandardError, StandardError } from '@nexus/source/system/StandardError';
import { standardErrorRecordingAdapter } from '@nexus/source/system/standard-error/StandardErrorRecordingAdapter';
import { Test } from '@nexus/source/testing/Test';

Test.group('standardErrorRecordingAdapter', function() {
    Test.case('records each write as one line, its trailing line feed left off, and is no terminal', function() {
        const lines: string[] = [];
        const standardError = standardErrorRecordingAdapter(function(line) {
            lines.push(line);
        });

        standardError.write('warned\n');
        runWithStandardError(standardError, function() {
            StandardError.writeLine('twice');
        });
        standardError.writeValues('%d gaps', 2);

        Assert.equal(lines, ['warned', 'twice', '2 gaps']);
        Assert.false(standardError.isTerminal());
    });
});
