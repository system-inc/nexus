// Holds StandardInput to what it reads, run in a child given its input through Program, since this process's own
// standard input is the test runner's.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { Json } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import type { ProgramInputType } from '@nexus/source/system/ProgramTypes';
import { Test } from '@nexus/source/testing/Test';

// The module under test, by its path, for the child to import.
const standardInputModule = Path.join(import.meta.dirname, 'StandardInput.ts');

// The module each child's script imports first, to enter Node's environment as every program does as it starts.
const enterNodeEnvironment = Path.join(import.meta.dirname, '..', 'environment', 'EnterNodeEnvironment.ts');

// Runs a child that reads its standard input through StandardInput and prints what it answered, as JSON.
function readInChild(
    read: 'readText' | 'readBytes' | 'isTerminal' | 'kind',
    input: ProgramInputType | undefined,
): string {
    const script =
        `import ${Json.encode(enterNodeEnvironment)};\n` +
        `import { StandardInput } from ${Json.encode(standardInputModule)};\n` +
        `const answer = StandardInput.${read}();\n` +
        "process.stdout.write(JSON.stringify(typeof answer === 'boolean' ? answer : " +
        "answer.outcome === 'Success' && 'bytes' in answer ? [...answer.bytes] : answer));\n";
    const result = Program.run(
        Process.runtimePath(),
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
            Json.encode({ outcome: 'Success', text: 'first line\nsecond ✓\n' }),
        );
    });

    Test.case('reads everything on standard input as bytes', function() {
        Assert.equal(readInChild('readBytes', { bytes: new Uint8Array([0, 255, 10]) }), Json.encode([0, 255, 10]));
    });

    Test.case('reads empty text when the input ends at once', function() {
        Assert.equal(readInChild('readText', undefined), Json.encode({ outcome: 'Success', text: '' }));
    });

    Test.case('reads standard input a line at a time, as it arrives', function() {
        const script =
            `import ${Json.encode(enterNodeEnvironment)};\n` +
            `import { StandardInput } from ${Json.encode(standardInputModule)};\n` +
            'const reads = [];\n' +
            'for await(const read of StandardInput.readLines()) reads.push(read);\n' +
            'process.stdout.write(JSON.stringify(reads));\n';
        const result = Program.run(
            Process.runtimePath(),
            ['--import', 'tsx', '--input-type=module', '--eval', script],
            {
                input: { text: 'first\nsecond ✓\r\n\nlast' },
            },
        );

        Assert.succeeded(result);
        Assert.equal(
            result.standardOutput,
            Json.encode(
                ['first', 'second ✓', '', 'last'].map(function(line) {
                    return { outcome: 'Success', line };
                }),
            ),
        );
    });

    Test.case('answers that a pipe is not a terminal', function() {
        Assert.equal(readInChild('isTerminal', { text: '' }), 'false');
    });

    Test.case(
        'says a pipe from a shell is a named pipe, a redirected file a file, and a socket a socket',
        function(testContext) {
            const file = Path.join(testContext.temporaryDirectory(), 'input.txt');
            Assert.succeeded(File.write(file, 'from a file\n'));
            const script =
                `import ${Json.encode(enterNodeEnvironment)};\n` +
                `import { StandardInput } from ${Json.encode(standardInputModule)};\n` +
                'process.stdout.write(JSON.stringify(StandardInput.kind()));\n';
            const child = `${Json.encode(Process.runtimePath())} --import tsx --input-type=module --eval "$1"`;
            const inShell = function(line: string): string {
                const result = Program.run('/bin/sh', ['-c', line, 'sh', script]);
                Assert.succeeded(result);
                return result.standardOutput;
            };

            Assert.equal(inShell(`printf x | ${child}`), Json.encode({ outcome: 'Success', kind: 'NamedPipe' }));
            Assert.equal(inShell(`${child} < ${Json.encode(file)}`), Json.encode({ outcome: 'Success', kind: 'File' }));
            Assert.equal(readInChild('kind', { text: '' }), Json.encode({ outcome: 'Success', kind: 'Socket' }));
        },
    );
});
