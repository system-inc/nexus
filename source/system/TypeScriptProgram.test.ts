// Holds typeScriptProgramArguments to starting a TypeScript program that is entered before its own code runs.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { typeScriptProgramArguments } from '@nexus/source/system/TypeScriptProgram';
import { Test } from '@nexus/source/testing/Test';

// The Clock capability, by its path, for a child's script to ask.
const clockModule = Path.join(import.meta.dirname, '..', 'time', 'Clock.ts');

Test.group('TypeScriptProgram', function() {
    Test.case('starts a program whose capabilities answer from its first line', function(testContext) {
        const script = Path.join(testContext.temporaryDirectory(), 'AsksTheClock.ts');
        Assert.succeeded(
            File.write(
                script,
                `import { currentClock } from ${encodeJson(clockModule)};\n` +
                    "process.stdout.write(typeof currentClock().nowInMilliseconds() + ' ' + process.argv.slice(2).join(' '));\n",
            ),
        );

        const result = Program.run(Process.runtimePath(), typeScriptProgramArguments(script, ['first', 'second']), {
            timeoutInMilliseconds: 30_000,
        });

        Assert.succeeded(result);
        Assert.equal(result.standardOutput, 'number first second');
    });

    Test.case('runs the preloads after the environment is entered, in order, before the script', function() {
        Assert.equal(typeScriptProgramArguments('Program.ts', ['run'], ['First.ts', 'Second.ts']).slice(4), [
            '--import',
            'First.ts',
            '--import',
            'Second.ts',
            'Program.ts',
            'run',
        ]);
    });
});
