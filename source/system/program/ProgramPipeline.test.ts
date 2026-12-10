// Piping output between processes and reporting each stage's exit.

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { Path } from '@nexus/source/file-system/Path';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import type { ProgramStageInterface } from '@nexus/source/system/ProgramTypes';
import { fileText, ShoutingScript, WaitingScript } from '@nexus/source/system/tests/ProgramTestFixtures';
import { Test } from '@nexus/source/testing/Test';

// A stage that reads lines and writes each back in capitals.
const shoutingStage: ProgramStageInterface = {
    command: Process.runtimePath(),
    commandArguments: ['--eval', ShoutingScript],
};

// A stage that runs until it is stopped.
const waitingStage: ProgramStageInterface = {
    command: Process.runtimePath(),
    commandArguments: ['--eval', WaitingScript],
};

Test.group('Program.pipeline', function() {
    Test.case("pipes each stage's output into the next, and answers the last one's", async function() {
        const result = await Program.pipeline([
            {
                command: Process.runtimePath(),
                commandArguments: ['--eval', "process.stdout.write('first\\nsecond\\n');"],
            },
            shoutingStage,
        ]);
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, 'FIRST\nSECOND\n');
        Assert.equal(result.stages.length, 2);
        for(const stage of result.stages) {
            Assert.succeeded(stage);
        }
    });

    Test.case('writes the input to the first stage', async function() {
        const result = await Program.pipeline([shoutingStage, shoutingStage], { input: { text: 'given\n' } });
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, 'GIVEN\n');
    });

    Test.case('names every stage that failed, the one that caused it first', async function() {
        const result = await Program.pipeline([
            { command: 'yes', commandArguments: [] },
            {
                command: Process.runtimePath(),
                commandArguments: [
                    '--eval',
                    "process.stdin.once('data', () => { process.stderr.write('fatal: read enough\\n'); process.exit(3); });",
                ],
            },
        ]);
        Assert.failed(result, {
            message: `${Process.runtimePath()} exited with code 3: fatal: read enough; yes was ended by SIGPIPE`,
        });
        Assert.equal(result.failure, 'ExitedWithCode');
        const first = Assert.exists(result.stages[0]);
        const second = Assert.exists(result.stages[1]);
        Assert.failed(first);
        Assert.equal(first.signal, 'SIGPIPE');
        Assert.failed(second);
        Assert.equal(second.exitCode, 3);
    });

    Test.case('answers Success for a stage whose exit code its stage accepts', async function() {
        const result = await Program.pipeline([
            { command: Process.runtimePath(), commandArguments: ['--eval', "process.stdout.write('anything\\n');"] },
            {
                command: Process.runtimePath(),
                commandArguments: [
                    '--eval',
                    "process.stdin.resume(); process.stdin.on('end', () => { process.exit(1); });",
                ],
                acceptedExitCodes: [0, 1],
            },
        ]);
        Assert.succeeded(result);
        const last = Assert.exists(result.stages[1]);
        Assert.succeeded(last);
        Assert.equal(last.exitCode, 1);
    });

    Test.case(
        'answers NotFound for a stage that is not there, and stops those started before it',
        async function(testContext) {
            const missing = Path.join(testContext.temporaryDirectory(), 'no-such-program');
            const result = await Program.pipeline([waitingStage, { command: missing, commandArguments: [] }]);
            Assert.failed(result, {
                message: `cannot run ${missing}: no such program; ${Process.runtimePath()} was ended by SIGTERM`,
            });
            Assert.equal(result.failure, 'NotFound');
            Assert.equal(result.stages.length, 2);
        },
    );

    Test.case('answers OutputTooLarge for the stage that wrote past the bound, and stops the rest', async function() {
        const result = await Program.pipeline(
            [
                { command: 'yes', commandArguments: [] },
                { command: 'cat', commandArguments: [] },
            ],
            { maximumOutputBytes: 1024 },
        );
        Assert.failed(result, {
            message: /^cat wrote more than 1024 bytes and was stopped; yes was ended by SIG(PIPE|TERM)$/u,
        });
        Assert.equal(result.failure, 'OutputTooLarge');
    });

    Test.case('stops every stage when the pipeline runs past its time', async function() {
        const result = await Program.pipeline([waitingStage, waitingStage], { timeoutInMilliseconds: 200 });
        Assert.failed(result);
        Assert.equal(result.failure, 'TimedOut');
        for(const stage of result.stages) {
            Assert.failed(stage);
            Assert.equal(stage.failure, 'TimedOut');
        }
    });

    Test.case("stops every stage when the caller's stop is aborted", async function(testContext) {
        const stop = new AbortController();
        const running = Program.pipeline([waitingStage, waitingStage], { stop: stop.signal });
        // Stopped when the case ends, pass or fail, so no stage outlives it.
        testContext.afterTest(async function() {
            stop.abort();
            await running;
        });
        await delay(200);
        stop.abort();
        const result = await running;
        Assert.failed(result, {
            message: `${Process.runtimePath()} was stopped; ${Process.runtimePath()} was stopped`,
        });
        Assert.equal(result.failure, 'Stopped');
    });

    Test.case("writes the last stage's output to its file", async function(testContext) {
        const log = Path.join(testContext.temporaryDirectory(), 'pipeline.log');
        const result = await Program.pipeline([shoutingStage, shoutingStage], {
            input: { text: 'piped\n' },
            standardOutput: { file: log },
        });
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, '');
        Assert.equal(fileText(log), 'PIPED\n');
    });

    Test.case(
        'answers FileNotOpened, and starts no stage, when its file cannot be opened',
        async function(testContext) {
            const log = Path.join(testContext.temporaryDirectory(), 'no-such-directory', 'pipeline.log');
            const result = await Program.pipeline([shoutingStage], { standardError: { file: log } });
            Assert.failed(result, {
                message: `cannot run ${Process.runtimePath()}: cannot write ${log}: no such file`,
            });
            Assert.equal(result.failure, 'FileNotOpened');
            Assert.equal(result.stages, []);
        },
    );

    Test.case('throws a RangeError for a pipeline of no stages', async function() {
        await Assert.rejects(Program.pipeline([]), { name: 'RangeError' });
    });
});
