// Holds StandardOutput and StandardError to what each writes and where, run in a child whose streams Program captures,
// since this process's own streams are the test runner's.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Program } from '@nexus/source/system/Program';
import {
    currentStandardError,
    runWithStandardError,
    StandardError,
} from '@nexus/source/system/standard-streams/StandardError';
import { StandardErrorNativeAdapter } from '@nexus/source/system/standard-streams/StandardErrorNativeAdapter';
import {
    currentStandardOutput,
    runWithStandardOutput,
    StandardOutput,
} from '@nexus/source/system/standard-streams/StandardOutput';
import { StandardOutputNativeAdapter } from '@nexus/source/system/standard-streams/StandardOutputNativeAdapter';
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

Test.group('writeValues', function() {
    Test.case('writes values as console.log and console.error make them, byte for byte', function() {
        const values = "'%s has %d', 'nexus', 3, { capability: ['Clock', 'Random'] }, new Map([[1, 'one']])";
        const written = writtenInChild(`StandardOutput.writeValues(${values}); StandardError.writeValues(${values});`);
        const logged = writtenInChild(`console.log(${values}); console.error(${values});`);

        Assert.equal(written, logged);
    });
});

Test.group('runWithStandardOutput and runWithStandardError', function() {
    Test.case('hand the work streams of its own, and leave the process in effect outside it', async function() {
        const lines: string[] = [];
        const standIn = {
            write: function(content: string | Uint8Array) {
                lines.push(String(content));
            },
            writeLine: function(text = '') {
                lines.push(`${text}\n`);
            },
            writeValues: function(...values: unknown[]) {
                lines.push(`${values.map(String).join(' ')}\n`);
            },
            isTerminal: function() {
                return true;
            },
        };

        const terminal = await runWithStandardError(standIn, function() {
            return runWithStandardOutput(
                {
                    ...standIn,
                    writeNow: function(content: string | Uint8Array) {
                        standIn.write(content);
                        return { outcome: 'Success', writtenBytes: content.length } as const;
                    },
                    window: function() {
                        return { columns: 80, rows: 24 };
                    },
                },
                async function() {
                    await Promise.resolve();
                    StandardOutput.writeLine('answer');
                    StandardError.writeValues('warned', 2);
                    return StandardOutput.isTerminal() && StandardError.isTerminal();
                },
            );
        });

        Assert.equal(lines, ['answer\n', 'warned 2\n']);
        Assert.true(terminal);
        Assert.same(currentStandardOutput(), StandardOutputNativeAdapter);
        Assert.same(currentStandardError(), StandardErrorNativeAdapter);
    });
});

Test.group('a reader that leaves early', function() {
    Test.case('ends the writer as console.log would, rather than spinning on a closed pipe', function() {
        // Every line after the reader leaves fails with `EPIPE`; standard error is the same pipe, as `2>&1` makes it.
        const outputModule = Path.join(import.meta.dirname, 'StandardOutput.ts');
        const script =
            `import { StandardOutput } from ${encodeJson(outputModule)};\n` +
            "for(let index = 0; index < 100000; index++) StandardOutput.writeLine('line ' + String(index));\n";
        const child = [
            process.execPath,
            '--import',
            'tsx',
            '--import',
            enterNodeEnvironment,
            '--input-type=module',
            '--eval',
            script,
        ]
            .map(function(word) {
                return `'${word.replaceAll("'", "'\\''")}'`;
            })
            .join(' ');
        const result = Program.run('/bin/sh', ['-c', `${child} 2>&1 | head -1`], { timeoutInMilliseconds: 30_000 });

        Assert.succeeded(result);
        Assert.equal(result.standardOutput, 'line 0\n');
    });
});
