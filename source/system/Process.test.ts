// Holds exitProcessWithError to what it prints and where, run in a child so its exit ends the child alone.

// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { isProcessRunning } from '@nexus/source/system/Process';
import { Test, type TestContext } from '@nexus/source/testing/Test';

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
    Assert.succeeded(
        File.write(
            script,
            `import { exitProcessWithError } from ${JSON.stringify(processModule)};\n` +
                "exitProcessWithError('the command was refused\\nUsage: refuse <name>');\n",
        ),
    );
    return script;
}

// Runs the refusing script with stdout and stderr joined to one file, as `2>&1` and an agent's shell join them.
function runJoined(testContext: TestContext): RefusalRunInterface {
    const directory = testContext.temporaryDirectory();
    const joinedPath = NodePath.join(directory, 'joined.txt');
    const script = refusingScript(directory);
    const opened = File.openForChild(joinedPath, function(descriptor) {
        return NodeChildProcess.spawnSync(process.execPath, ['--import', 'tsx', script], {
            stdio: ['ignore', descriptor, descriptor],
        });
    });
    Assert.succeeded(opened);
    const joined = File.readText(joinedPath);
    Assert.succeeded(joined);
    return { exitCode: opened.started.status, joined: joined.text, output: '', error: '' };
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

// Writes a module that prints whether it is the entry point, and a script that only imports it.
function entryPointScripts(directory: string): { readonly answer: string; readonly importer: string } {
    const answer = NodePath.join(directory, 'Answer.ts');
    const importer = NodePath.join(directory, 'Importer.ts');
    const processModule = NodePath.join(import.meta.dirname, 'Process.ts');
    Assert.succeeded(
        File.write(
            answer,
            `import { isProcessEntryPoint } from ${JSON.stringify(processModule)};\n` +
                "console.log('entry: ' + String(isProcessEntryPoint(import.meta.url)));\n",
        ),
    );
    Assert.succeeded(File.write(importer, "import './Answer.ts';\n"));
    return { answer, importer };
}

// Runs node with tsx and the given arguments, answering what it printed.
function runNode(nodeArguments: readonly string[]): string {
    const result = NodeChildProcess.spawnSync(process.execPath, ['--import', 'tsx', ...nodeArguments], {
        stdio: ['ignore', 'pipe', 'pipe'],
        encoding: 'utf8',
    });
    Assert.equal(result.stderr, '');
    Assert.equal(result.status, 0);
    return result.stdout;
}

Test.group('isProcessEntryPoint', function() {
    Test.case('answers true in the script node was started to run', function(testContext) {
        const scripts = entryPointScripts(testContext.temporaryDirectory());
        Assert.equal(runNode([scripts.answer]), 'entry: true\n');
    });

    Test.case('answers false in a module another script imported', function(testContext) {
        const scripts = entryPointScripts(testContext.temporaryDirectory());
        Assert.equal(runNode([scripts.importer]), 'entry: false\n');
    });

    Test.case('answers true when the script was given by a relative path', function(testContext) {
        const scripts = entryPointScripts(testContext.temporaryDirectory());
        Assert.equal(runNode([NodePath.relative(process.cwd(), scripts.answer)]), 'entry: true\n');
    });

    Test.case('answers true when the script was given through a symbolic link to it', function(testContext) {
        const directory = testContext.temporaryDirectory();
        const scripts = entryPointScripts(directory);
        const link = NodePath.join(directory, 'Linked.ts');
        Assert.succeeded(File.createSymbolicLink(scripts.answer, link));
        Assert.equal(runNode([link]), 'entry: true\n');
    });

    Test.case('answers false when node was given no script at all', function(testContext) {
        const scripts = entryPointScripts(testContext.temporaryDirectory());
        Assert.equal(
            runNode(['--input-type=module', '--eval', `await import(${JSON.stringify(scripts.answer)});`]),
            'entry: false\n',
        );
    });
});

Test.group('isProcessRunning', function() {
    Test.case('answers true for this process', function() {
        Assert.true(isProcessRunning(process.pid));
    });

    Test.case("answers true for a process that is running but isn't this user's", function() {
        // Process 1 is the system's own, so asking about it answers `EPERM` unless this runs as root, and true either way.
        Assert.true(isProcessRunning(1));
    });

    Test.case('answers false for a process that has exited', function() {
        const child = NodeChildProcess.spawnSync(process.execPath, ['--eval', '0']);
        Assert.equal(child.status, 0);
        Assert.false(isProcessRunning(child.pid));
    });

    Test.case(
        'answers false without asking for zero, a negative number, or a number that is no process id',
        function() {
            Assert.false(isProcessRunning(0));
            Assert.false(isProcessRunning(-1));
            Assert.false(isProcessRunning(1.5));
            Assert.false(isProcessRunning(Number.NaN));
            Assert.false(isProcessRunning(Number.MAX_SAFE_INTEGER + 1));
        },
    );
});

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
