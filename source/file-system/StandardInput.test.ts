// Holds StandardInput to what it reads, run in a child given its input through Program, since this process's own
// standard input is the test runner's.

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Program, type ProgramInputType } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';

// The module under test, by its path, for the child to import.
const standardInputModule = NodePath.join(import.meta.dirname, 'StandardInput.ts');

// Runs a child that reads its standard input through StandardInput and prints what it answered, as JSON.
function readInChild(read: 'readText' | 'readBytes' | 'isTerminal', input: ProgramInputType | undefined): string {
    const script =
        `import { StandardInput } from ${JSON.stringify(standardInputModule)};\n` +
        `const answer = StandardInput.${read}();\n` +
        "process.stdout.write(JSON.stringify(typeof answer === 'boolean' ? answer : " +
        "answer.outcome === 'Success' && 'bytes' in answer ? [...answer.bytes] : answer));\n";
    const result = Program.run(
        process.execPath,
        ['--import', 'tsx', '--input-type=module', '--eval', script],
        input === undefined ? {} : { input },
    );
    Assert.succeeded(result);
    return result.standardOutput;
}

Test.group('StandardInput', function() {
    Test.case('reads everything on standard input as text', function() {
        Assert.equal(
            readInChild('readText', { text: 'first line\nsecond ✓\n' }),
            JSON.stringify({ outcome: 'Success', text: 'first line\nsecond ✓\n' }),
        );
    });

    Test.case('reads everything on standard input as bytes', function() {
        Assert.equal(readInChild('readBytes', { bytes: new Uint8Array([0, 255, 10]) }), JSON.stringify([0, 255, 10]));
    });

    Test.case('reads empty text when the input ends at once', function() {
        Assert.equal(readInChild('readText', undefined), JSON.stringify({ outcome: 'Success', text: '' }));
    });

    Test.case('answers that a pipe is not a terminal', function() {
        Assert.equal(readInChild('isTerminal', { text: '' }), 'false');
    });
});
