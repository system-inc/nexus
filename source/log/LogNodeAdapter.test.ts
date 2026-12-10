// Holds Node's log to console's bytes and streams, run in a child whose streams Program captures, since this process's
// own streams are the test runner's.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';

// The module each child preloads to enter Node's environment as it starts, as every program does.
const enterNodeEnvironment = Path.join(import.meta.dirname, '..', 'environment', 'EnterNodeEnvironment.ts');

// Runs a child that imports Log and runs the statements given, answering what it wrote to each stream.
function writtenInChild(statements: string): { readonly output: string; readonly error: string } {
    const logModule = Path.join(import.meta.dirname, 'Log.ts');
    const script = `import { Log } from ${encodeJson(logModule)};\n${statements}\n`;
    const result = Program.run(Process.runtimePath(), [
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

// Values that exercise console's formatting: a directive, a number, an object, a map.
const values = "'%s has %d', 'nexus', 3, { capability: ['Clock', 'Random'] }, new Map([[1, 'one']])";

Test.group('LogNodeAdapter', function() {
    Test.case('says information and debug as console.log and console.debug do, byte for byte', function() {
        const said = writtenInChild(`Log.information(${values}); Log.debug(${values});`);
        const logged = writtenInChild(`console.log(${values}); console.debug(${values});`);

        Assert.equal(said, logged);
        Assert.equal(said.error, '');
    });

    Test.case('says warning and error as console.warn and console.error do, byte for byte', function() {
        const said = writtenInChild(`Log.warning(${values}); Log.error(${values});`);
        const logged = writtenInChild(`console.warn(${values}); console.error(${values});`);

        Assert.equal(said, logged);
        Assert.equal(said.output, '');
    });

    Test.case('keeps each level on its stream when they interleave', function() {
        const said = writtenInChild(
            "Log.information('one'); Log.warning('two'); Log.debug('three'); Log.error('four');",
        );

        Assert.equal(said, { output: 'one\nthree\n', error: 'two\nfour\n' });
    });
});
