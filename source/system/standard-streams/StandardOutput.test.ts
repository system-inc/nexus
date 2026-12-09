// Holds StandardOutput and StandardError to what each writes and where, run in a child whose streams Program captures,
// since this process's own streams are the test runner's.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/structured-text/json/Json';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';

// The module each child preloads to enter Node's environment as it starts, as every program does.
const enterNodeEnvironment = Path.join(import.meta.dirname, '..', '..', 'environment', 'EnterNodeEnvironment.ts');

// Runs a child that imports both modules and runs the statements given, answering what it wrote to each stream.
function writtenInChild(statements: string): { readonly output: string; readonly error: string } {
    const outputModule = Path.join(import.meta.dirname, 'StandardOutput.ts');
    const errorModule = Path.join(import.meta.dirname, 'StandardError.ts');
    const script =
        `import { StandardOutput } from ${encodeJson(outputModule)};\n` +
        `import { StandardError } from ${encodeJson(errorModule)};\n` +
        `${statements}\n`;
    const result = Program.run(process.execPath, [
        '--import',
        'tsx',
        '--import',
        enterNodeEnvironment,
        '--input-type=module',
        '--eval',
        script,
    ]);
    Assert.succeeded(result);
    return { output: result.standardOutput, error: result.standardError };
}

Test.group('StandardOutput', function() {
    Test.case('writes text and bytes as they are, and a line with its line feed', function() {
        const written = writtenInChild(
            "StandardOutput.write('a \\u2713'); StandardOutput.write(new Uint8Array([98])); " +
                "StandardOutput.writeLine(' c'); StandardOutput.writeLine();",
        );
        Assert.equal(written, { output: 'a ✓b c\n\n', error: '' });
    });

    Test.case('writes now, answering the bytes it wrote', function() {
        const written = writtenInChild(
            "StandardError.write(JSON.stringify(StandardOutput.writeNow('grüße\\n'))); StandardOutput.write('after');",
        );
        Assert.equal(written, {
            output: 'grüße\nafter',
            error: encodeJson({ outcome: 'Success', writtenBytes: 8 }),
        });
    });

    Test.case('answers that a pipe is no terminal and has no window', function() {
        const written = writtenInChild(
            'StandardError.write(JSON.stringify([StandardOutput.isTerminal(), StandardOutput.window() ?? null]));',
        );
        Assert.equal(written.error, '[false,null]');
    });
});

Test.group('StandardError', function() {
    Test.case('writes to standard error and never to standard output', function() {
        const written = writtenInChild("StandardError.write('warned '); StandardError.writeLine('twice');");
        Assert.equal(written, { output: '', error: 'warned twice\n' });
    });

    Test.case('answers that a pipe is no terminal', function() {
        const written = writtenInChild('StandardOutput.write(JSON.stringify(StandardError.isTerminal()));');
        Assert.equal(written.output, 'false');
    });
});
