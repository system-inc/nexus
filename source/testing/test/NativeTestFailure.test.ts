// A failure recorded by name, as a runner records a test file that couldn't load.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';

const failureModule = Path.join(import.meta.dirname, 'NativeTestFailure.ts');

Test.case('fails a test by the name given, counted and reported with the rest', function() {
    // A process of its own, outside `--test`, as a runner's shard is, so its failure is its own and not this file's.
    const script = [
        `import { recordTestFailure } from ${encodeJson(failureModule)};`,
        "recordTestFailure('/tree/broken.test.ts', new SyntaxError('Unexpected token'));",
    ].join('\n');
    const run = Program.run(
        Process.runtimePath(),
        ['--import', 'tsx', '--test-reporter=spec', '--input-type=module', '--eval', script],
        { environmentChanges: { NODE_TEST_CONTEXT: undefined }, timeoutInMilliseconds: 30_000 },
    );
    Assert.failed(run);
    Assert.equal(run.exitCode, 1);
    Assert.matches(run.standardOutput, /^✖ \/tree\/broken\.test\.ts \(/mu);
    Assert.matches(run.standardOutput, /Unexpected token/u);
    Assert.matches(run.standardOutput, /^ℹ tests 1$/mu);
    Assert.matches(run.standardOutput, /^ℹ fail 1$/mu);
});
