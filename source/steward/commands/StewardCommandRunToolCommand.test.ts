// Holds the real tool runner to what a step relies on: a tool runs with exactly the variables it is handed and the
// input it is given, a stop ends it with a kill it can't trap, and how it ended reads as a ToolExit. These run real
// Node children, each ending on its own within a few seconds, so a failing run leaves nothing behind.

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { EnvironmentVariables } from '@nexus/source/environment/EnvironmentVariables';
import { Assert } from '@nexus/source/errors/Assert';
import { awaitOutput, runToolCommand } from '@nexus/source/steward/commands/StewardCommandTools';
import { MemorySynchronousByteWriter } from '@nexus/source/streams/synchronous-byte-writer/MemorySynchronousByteWriter';
import { Process } from '@nexus/source/system/Process';
import { Test } from '@nexus/source/testing/Test';

// Runs node with a script as a tool would be run, and waits for its output to end.
async function runNode(
    script: string,
    variables: readonly string[],
    standardInput: Uint8Array,
    signal: AbortSignal = new AbortController().signal,
): Promise<{ code: number; standardOutput: string; standardError: string }> {
    const standardOutput = new MemorySynchronousByteWriter();
    const standardError = new MemorySynchronousByteWriter();
    const exit = await runToolCommand(signal, {
        path: Process.runtimePath(),
        arguments: ['-e', script],
        directory: Process.workingDirectory(),
        variables,
        standardInput,
        standardOutput,
        standardError,
    });
    Assert.equal(await awaitOutput(exit, 5000), false);
    return { code: exit.code, standardOutput: standardOutput.text(), standardError: standardError.text() };
}

Test.case("a tool sees exactly the variables it is handed, and none of the steward's own", async function() {
    EnvironmentVariables.set('STEWARD_TEST_PARENT_ONLY', 'parent');
    try {
        const ran = await runNode(
            'process.stdout.write(String(process.env.GIVEN) + "," + String(process.env.STEWARD_TEST_PARENT_ONLY))',
            ['GIVEN=a=b'],
            new Uint8Array(0),
        );
        Assert.equal(ran, { code: 0, standardOutput: 'a=b,undefined', standardError: '' });
    }
    finally {
        EnvironmentVariables.set('STEWARD_TEST_PARENT_ONLY', undefined);
    }
});

Test.case(
    'a tool reads the input it is given, and an exit code and standard error come back as they were',
    async function() {
        const ran = await runNode(
            'process.stdin.pipe(process.stdout); process.stdin.on("end", () => { process.stderr.write("done"); process.exitCode = 4; })',
            [],
            utf8ToBytes('given'),
        );
        Assert.equal(ran, { code: 4, standardOutput: 'given', standardError: 'done' });
    },
);

Test.case('a stop ends a tool that traps the polite signal, and the exit reads -1', async function() {
    const stop = new AbortController();
    const ran = runNode(
        'process.on("SIGTERM", () => {}); process.stdout.write("ready"); setTimeout(() => {}, 5000)',
        [],
        new Uint8Array(0),
        stop.signal,
    );
    await delay(300);
    stop.abort();
    Assert.equal((await ran).code, -1);
});

Test.case('a program that is not there rejects', async function() {
    await Assert.rejects(
        runToolCommand(new AbortController().signal, {
            path: '/no/such/steward/tool',
            arguments: [],
            directory: Process.workingDirectory(),
            variables: [],
            standardInput: new Uint8Array(0),
            standardOutput: new MemorySynchronousByteWriter(),
            standardError: new MemorySynchronousByteWriter(),
        }),
    );
});
