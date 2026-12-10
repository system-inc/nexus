// Holds the recording standard error to the lines it records, the console's way.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { standardErrorRecordingAdapter } from '@nexus/source/system/standard-streams/StandardErrorRecordingAdapter';
import { Test } from '@nexus/source/testing/Test';

Test.group('standardErrorRecordingAdapter', function() {
    Test.case('records each write as one line, its trailing line feed left off, and is no terminal', function() {
        const lines: string[] = [];
        const standardError = standardErrorRecordingAdapter(function(line) {
            lines.push(line);
        });

        standardError.write('warned\n');
        standardError.writeLine('twice');
        standardError.writeValues('%d gaps', 2);

        Assert.equal(lines, ['warned', 'twice', '2 gaps']);
        Assert.false(standardError.isTerminal());
    });
});
