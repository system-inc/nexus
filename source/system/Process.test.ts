// Holds exitProcessWithError to what it prints and where, run in a child so its exit ends the child alone.

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodeFileSystem from 'node:fs';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { type TestContext, Test } from '@nexus/source/testing/Test';

// What a child that refuses wrote: its exit code, and each stream's text.
interface RefusalRunInterface {
    readonly exitCode: number | null;
    readonly joined: string;
    readonly output: string;
    readonly error: string;
}

// Writes a script that refuses with a two-line message, in the case's temporary directory.
function refusingScript(directory: string): string {
    const script = NodePath.join(directory, 'Refuse.ts');
    const processModule = NodePath.join(import.meta.dirname, 'Process.ts');
    NodeFileSystem.writeFileSync(
        script,
        `import { exitProcessWithError } from ${JSON.stringify(processModule)};\n` +
            "exitProcessWithError('the command was refused\\nUsage: refuse <name>');\n",
    );
    return script;
}

// Runs the refusing script with stdout and stderr joined to one file, as `2>&1` and an agent's shell join them.
function runJoined(testContext: TestContext): RefusalRunInterface {
    const directory = testContext.temporaryDirectory();
    const joinedPath = NodePath.join(directory, 'joined.txt');
    const descriptor = NodeFileSystem.openSync(joinedPath, 'w');
    try {
        const result = NodeChildProcess.spawnSync(process.execPath, ['--import', 'tsx', refusingScript(directory)], {
            stdio: ['ignore', descriptor, descriptor],
        });
        return {
            exitCode: result.status,
            joined: NodeFileSystem.readFileSync(joinedPath, 'utf8'),
            output: '',
            error: '',
        };
    }
    finally {
        NodeFileSystem.closeSync(descriptor);
    }
}

// Runs the refusing script with stdout and stderr to separate pipes, as `| tail` leaves stderr on the terminal.
function runSeparate(testContext: TestContext): RefusalRunInterface {
    const directory = testContext.temporaryDirectory();
    const result = NodeChildProcess.spawnSync(process.execPath, ['--import', 'tsx', refusingScript(directory)], {
        stdio: ['ignore', 'pipe', 'pipe'],
        encoding: 'utf8',
    });
    return { exitCode: result.status, joined: '', output: result.stdout, error: result.stderr };
}

Test.group('exitProcessWithError', function() {
    Test.case('prints the refusal once where stdout and stderr reach the same file', function(testContext) {
        const run = runJoined(testContext);
        Assert.equal(run.exitCode, 1);
        Assert.equal(run.joined, 'the command was refused\nUsage: refuse <name>\n');
    });

    Test.case('mirrors its first line to stdout when stdout is piped apart from stderr', function(testContext) {
        const run = runSeparate(testContext);
        Assert.equal(run.exitCode, 1);
        Assert.equal(run.error, 'the command was refused\nUsage: refuse <name>\n');
        Assert.equal(run.output, 'the command was refused\n');
    });
});
