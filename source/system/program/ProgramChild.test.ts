// Starting a child, communicating with it, and letting background children outlive their starter.

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { Json } from '@nexus/source/serialization/Json';
import type { StreamLineResultType } from '@nexus/source/streams/StreamLines';
import { waitForChildProcessOutputToClose } from '@nexus/source/system/ChildProcessOutput';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import type { ProgramChildInterface, ProgramStartOptionsInterface } from '@nexus/source/system/ProgramTypes';
import {
    BoundedScript,
    BytesScript,
    fileText,
    ShoutingScript,
    unyieldingScript,
    WaitingScript,
    waitUntil,
    WrittenBytes,
} from '@nexus/source/system/tests/ProgramTestFixtures';
import { Test, type TestContext } from '@nexus/source/testing/Test';

// The module a starter's script imports first, to enter Node's environment as every program does as it starts.
const enterNodeEnvironment = Path.join(import.meta.dirname, '..', '..', 'environment', 'EnterNodeEnvironment.ts');

/*
 * Starts node evaluating the script as a child the case holds, failing the case when it can't start. When the case
 * ends, pass or fail, the child is stopped by its own handle: asked first, then sent `SIGKILL` when it hasn't exited a
 * second later, so not even a child that hears `SIGTERM` and carries on outlives its case. A child that has exited is
 * sent nothing.
 */
async function startScript(
    testContext: TestContext,
    script: string,
    options?: ProgramStartOptionsInterface,
): Promise<ProgramChildInterface> {
    const started = await Program.startChild(Process.runtimePath(), ['--eval', script], options);
    Assert.succeeded(started);
    testContext.afterTest(async function() {
        started.child.stop();
        const exited = new AbortController();
        void started.child.ended.then(function() {
            exited.abort();
        });
        await delay(1_000, { stop: exited.signal });
        started.child.stop('SIGKILL');
        await started.child.ended;
    });
    return started.child;
}

// Every line a child writes, read to the end, failing the case on a read that failed.
async function readAllLines(child: ProgramChildInterface): Promise<string[]> {
    const lines: string[] = [];
    for await(const read of child.standardOutput.lines()) {
        Assert.succeeded(read);
        lines.push(read.line);
    }
    return lines;
}

// The next line a child writes, failing the case when it ends or the read fails first.
async function nextLine(lines: AsyncGenerator<StreamLineResultType, void, undefined>): Promise<string> {
    const next = await lines.next();
    if(next.done === true) {
        return Assert.fail('the child ended before the line');
    }
    Assert.succeeded(next.value);
    return next.value.line;
}

// A script that writes the given count of numbered lines, as `line 0`, `line 1` and on.
function numberedLinesScript(count: number): string {
    return (
        `${BoundedScript} for(let line = 0; line < ${String(count)}; line++) {` +
        " process.stdout.write('line ' + line + '\\n'); }"
    );
}

Test.group('Program.startChild', function() {
    Test.case(
        'reads what the child writes a line at a time, the last line without its newline too',
        async function(testContext) {
            const child = await startScript(
                testContext,
                "process.stdout.write('one\\ntwo\\n'); process.stdout.write('thr'); process.stdout.write('ee');",
            );
            Assert.equal(await readAllLines(child), ['one', 'two', 'three']);
            Assert.equal(await child.ended, {
                outcome: 'Success',
                exitCode: 0,
                processIdentifier: child.processIdentifier,
                standardOutput: '',
                standardError: '',
            });
        },
    );

    Test.case('answers the process id its spawn returned, on the child and on its end', async function(testContext) {
        const child = await startScript(testContext, 'process.stdout.write(String(process.pid));');
        Assert.equal(await readAllLines(child), [String(child.processIdentifier)]);
        const ended = await child.ended;
        Assert.succeeded(ended);
        Assert.equal(ended.processIdentifier, child.processIdentifier);
    });

    Test.case('writes to the child as it runs, reads each answer, and ends its input', async function(testContext) {
        const child = await startScript(testContext, ShoutingScript, { input: 'Written' });
        const lines = child.standardOutput.lines();
        Assert.equal(await child.write('hello\n'), { outcome: 'Success' });
        Assert.equal(await nextLine(lines), 'HELLO');
        Assert.equal(await child.write(utf8ToBytes('world ✓\n')), { outcome: 'Success' });
        Assert.equal(await nextLine(lines), 'WORLD ✓');
        child.endInput();
        Assert.equal(await lines.next(), { done: true, value: undefined });
        Assert.succeeded(await child.ended);
    });

    Test.case('answers InputClosed for a write once the child has exited', async function(testContext) {
        const child = await startScript(testContext, 'process.exit(0);', { input: 'Written' });
        Assert.succeeded(await child.ended);
        const written = await child.write('too late\n');
        Assert.failed(written, { message: `cannot write to ${Process.runtimePath()}: its input is closed` });
        Assert.equal(written.failure, 'InputClosed');
    });

    Test.case('stops the child it started with SIGTERM, and answers Stopped', async function(testContext) {
        const child = await startScript(testContext, `process.stdout.write('up\\n'); ${WaitingScript}`);
        Assert.equal(await nextLine(child.standardOutput.lines()), 'up');
        child.stop();
        const ended = await child.ended;
        Assert.failed(ended, { message: `${Process.runtimePath()} was stopped` });
        Assert.equal(ended.failure, 'Stopped');
        Assert.equal(ended.signal, 'SIGTERM');
        // Stopping a child that has ended sends nothing, so it is safe to call from any cleanup.
        child.stop();
    });

    Test.case('stops the child with the signal stopping names, or the one stop is given', async function(testContext) {
        const named = await startScript(testContext, `process.stdout.write('up\\n'); ${WaitingScript}`, {
            stopping: { signal: 'SIGINT' },
        });
        Assert.equal(await nextLine(named.standardOutput.lines()), 'up');
        named.stop();
        const namedEnd = await named.ended;
        Assert.failed(namedEnd);
        Assert.equal(namedEnd.signal, 'SIGINT');

        const given = await startScript(testContext, `process.stdout.write('up\\n'); ${WaitingScript}`, {
            stopping: { signal: 'SIGINT' },
        });
        Assert.equal(await nextLine(given.standardOutput.lines()), 'up');
        given.stop('SIGHUP');
        const givenEnd = await given.ended;
        Assert.failed(givenEnd);
        Assert.equal(givenEnd.failure, 'Stopped');
        Assert.equal(givenEnd.signal, 'SIGHUP');
    });

    Test.case('leaves the end of a child that exited before its stop as its own', async function(testContext) {
        const child = await startScript(testContext, 'process.exitCode = 0;');
        Assert.succeeded(await child.ended);
        child.stop();
        Assert.succeeded(await child.ended);
    });

    Test.case(
        'insists with SIGKILL when the child is still running after insistAfterMilliseconds',
        async function(testContext) {
            const marker = Path.join(testContext.temporaryDirectory(), 'listening');
            const child = await startScript(testContext, unyieldingScript(marker), {
                stopping: { insistAfterMilliseconds: 200 },
            });
            Assert.equal(await nextLine(child.standardOutput.lines()), 'ready');
            child.stop();
            const ended = await child.ended;
            Assert.failed(ended, { message: `${Process.runtimePath()} was stopped` });
            Assert.equal(ended.signal, 'SIGKILL');
        },
    );

    Test.case('answers TimedOut when the child runs past its time, and stops it', async function(testContext) {
        const child = await startScript(testContext, WaitingScript, { timeoutInMilliseconds: 200 });
        const ended = await child.ended;
        Assert.failed(ended, { message: `${Process.runtimePath()} ran past 200 ms and was stopped` });
        Assert.equal(ended.failure, 'TimedOut');
    });

    Test.case('insists with SIGKILL on a child that runs past its time and hears SIGTERM', async function(testContext) {
        const marker = Path.join(testContext.temporaryDirectory(), 'listening');
        const child = await startScript(testContext, unyieldingScript(marker), {
            timeoutInMilliseconds: 1_000,
            stopping: { insistAfterMilliseconds: 200 },
        });
        const ended = await child.ended;
        Assert.failed(ended, { message: `${Process.runtimePath()} ran past 1000 ms and was stopped` });
        Assert.equal(ended.failure, 'TimedOut');
        Assert.equal(ended.signal, 'SIGKILL');
    });

    Test.case(
        'keeps the end of what the child says on standard error, and names its last line',
        async function(testContext) {
            const child = await startScript(
                testContext,
                "process.stderr.write('noise\\n'.repeat(20_000)); process.stderr.write('fatal: the last line\\n');" +
                    ' process.exitCode = 3;',
            );
            const ended = await child.ended;
            Assert.failed(ended, { message: `${Process.runtimePath()} exited with code 3: fatal: the last line` });
            Assert.atMost(ended.standardError.length, 64 * 1024);
            Assert.startsWith(ended.standardError, 'noise\n');
            Assert.endsWith(ended.standardError, 'noise\nfatal: the last line\n');
        },
    );

    Test.case('loses no line when its reader falls behind a child that writes many', async function(testContext) {
        const child = await startScript(testContext, numberedLinesScript(20_000));
        let count = 0;
        for await(const read of child.standardOutput.lines()) {
            Assert.succeeded(read);
            Assert.equal(read.line, `line ${String(count)}`);
            count++;
            if(count % 2_000 === 0) {
                // The reader takes its time, so the child's lines wait in its pipe rather than in this process.
                await delay(10);
            }
        }
        Assert.equal(count, 20_000);
        Assert.succeeded(await child.ended);
    });

    Test.case('lets a reader leave early without leaving the child waiting on it', async function(testContext) {
        const child = await startScript(testContext, numberedLinesScript(50_000));
        const lines = child.standardOutput.lines();
        Assert.equal(await nextLine(lines), 'line 0');
        await lines.return();
        Assert.succeeded(await child.ended);
    });

    Test.case(
        'refuses to read a stream not started as Stream, or to write input it was not given',
        async function(testContext) {
            const child = await startScript(testContext, "process.stdout.write('dropped');", {
                standardOutput: 'Ignore',
            });
            for(const read of [child.standardOutput.lines, child.standardOutput.bytes, child.standardError.lines]) {
                Assert.throws(read, { name: 'TypeError' });
            }
            await Assert.rejects(child.write('no input was asked for'), { name: 'TypeError' });
            Assert.succeeded(await child.ended);
        },
    );

    Test.case(
        'reads standard error as it arrives when it is a Stream, and leaves it out of the end',
        async function(testContext) {
            const child = await startScript(
                testContext,
                "process.stderr.write('warning: first\\n'); process.stderr.write('fatal: last\\n'); process.exitCode = 2;",
                { standardError: 'Stream' },
            );
            const lines: string[] = [];
            for await(const read of child.standardError.lines()) {
                Assert.succeeded(read);
                lines.push(read.line);
            }
            Assert.equal(lines, ['warning: first', 'fatal: last']);
            const ended = await child.ended;
            Assert.failed(ended, { message: `${Process.runtimePath()} exited with code 2` });
            Assert.equal(ended.standardError, '');
        },
    );

    Test.case('reads standard output as the bytes the child wrote, piece by piece', async function(testContext) {
        const child = await startScript(testContext, BytesScript, { standardError: 'Ignore' });
        const pieces: Uint8Array[] = [];
        for await(const piece of child.standardOutput.bytes()) {
            pieces.push(piece);
        }
        Assert.equal(concatenateBytes(pieces), WrittenBytes);
        Assert.succeeded(await child.ended);
    });

    Test.case('gives a stream to one reader, by lines or by bytes', async function(testContext) {
        const child = await startScript(testContext, "process.stdout.write('once\\n');");
        const lines = child.standardOutput.lines();
        Assert.throws(child.standardOutput.bytes, { name: 'TypeError' });
        Assert.throws(child.standardOutput.lines, { name: 'TypeError' });
        Assert.equal(await nextLine(lines), 'once');
        await lines.return();
        Assert.succeeded(await child.ended);
    });

    Test.case('writes the output of a started child to its file', async function(testContext) {
        const log = Path.join(testContext.temporaryDirectory(), 'child.log');
        const child = await startScript(testContext, "process.stdout.write('from the child\\n');", {
            standardOutput: { file: log },
        });
        Assert.succeeded(await child.ended);
        Assert.equal(fileText(log), 'from the child\n');
    });

    Test.case('answers NotFound and DirectoryNotFound with no child at all', async function(testContext) {
        const directory = testContext.temporaryDirectory();
        const missingProgram = Path.join(directory, 'no-such-program');
        const missing = await Program.startChild(missingProgram, []);
        Assert.failed(missing, { message: `cannot run ${missingProgram}: no such program` });
        Assert.equal(missing.failure, 'NotFound');
        const missingDirectory = Path.join(directory, 'no-such-directory');
        const elsewhere = await Program.startChild(Process.runtimePath(), ['--eval', '0'], {
            directory: missingDirectory,
        });
        Assert.failed(elsewhere, {
            message: `cannot run ${Process.runtimePath()} in ${missingDirectory}: no such directory`,
        });
    });
});

/*
 * A script for a program in the background: it counts what its input holds, writes that, and three seconds later writes
 * `done` and exits, so a case sees it still running for a while after its start and then sees it end by itself.
 */
const backgroundScript =
    "let size = 0; process.stdin.on('data', (data) => { size += data.length; });" +
    " process.stdin.on('end', () => { process.stdout.write('read ' + size + '\\n');" +
    " setTimeout(() => { process.stdout.write('done\\n'); }, 3_000); });";

// Waits for the file to hold the text, failing the case when it doesn't within ten seconds.
async function fileHolds(path: string, text: string): Promise<void> {
    await waitUntil(
        function() {
            const read = File.readText(path);
            return read.outcome === 'Success' && read.text === text;
        },
        `${path} holding ${Json.encode(text)}`,
    );
}

/*
 * ps starts on a developer's machine, and fails to start inside steward's commit sandbox, which refuses its binary. The
 * case that reads a process's group from ps says so as a skip there, rather than failing where nothing can be asked.
 */
const processGroupSkip =
    Program.run('ps', ['-o', 'pgid=', '-p', String(process.pid)]).outcome === 'Success'
        ? undefined
        : "this machine's processes can't be read here: ps can't start, as inside steward's commit sandbox";

Test.group('Program.startInBackground', function() {
    Test.case('starts the program with its input closed, and answers its process id', async function(testContext) {
        const log = Path.join(testContext.temporaryDirectory(), 'background.log');
        const started = await Program.startInBackground(Process.runtimePath(), ['--eval', backgroundScript], {
            standardOutput: { file: log },
        });
        Assert.succeeded(started);
        Assert.true(Number.isSafeInteger(started.processIdentifier) && started.processIdentifier > 1);
        await fileHolds(log, 'read 0\ndone\n');
    });

    Test.case('starts the program in its own session', { skip: processGroupSkip }, async function(testContext) {
        const log = Path.join(testContext.temporaryDirectory(), 'session.log');
        const started = await Program.startInBackground(Process.runtimePath(), ['--eval', backgroundScript], {
            standardOutput: { file: log },
        });
        Assert.succeeded(started);
        // Its own session makes it the leader of its own process group, whose id is its own process id.
        const group = Program.run('ps', ['-o', 'pgid=', '-p', String(started.processIdentifier)]);
        Assert.succeeded(group);
        Assert.equal(group.standardOutput.trim(), String(started.processIdentifier));
        await fileHolds(log, 'read 0\ndone\n');
    });

    Test.case('lets the process that started it end while it runs on', async function(testContext) {
        const log = Path.join(testContext.temporaryDirectory(), 'outlived.log');
        const programModule = Path.join(import.meta.dirname, '..', 'Program.ts');
        const starter =
            `import ${Json.encode(enterNodeEnvironment)};\n` +
            `import { Program } from ${Json.encode(programModule)};\n` +
            'const started = await Program.startInBackground(process.execPath, ' +
            `['--eval', ${Json.encode(backgroundScript)}], { standardOutput: { file: ${Json.encode(log)} } });\n` +
            'process.stdout.write(started.outcome);\n';
        const result = Program.run(
            Process.runtimePath(),
            ['--import', 'tsx', '--input-type=module', '--eval', starter],
            {
                timeoutInMilliseconds: 30_000,
            },
        );
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, 'Success');
        // The starter has ended, and the program it started hasn't yet written its last line.
        Assert.doesNotMatch(fileText(log), /done/u);
        await fileHolds(log, 'read 0\ndone\n');
    });

    Test.case('answers NotFound, with no process id, for a program that is not there', async function(testContext) {
        const missing = Path.join(testContext.temporaryDirectory(), 'no-such-program');
        const started = await Program.startInBackground(missing, []);
        Assert.failed(started, { message: `cannot run ${missing}: no such program` });
        Assert.equal(started.failure, 'NotFound');
        Assert.equal(started.processIdentifier, undefined);
    });

    Test.case('answers FileNotOpened, and starts nothing, when its file cannot be opened', async function(testContext) {
        const log = Path.join(testContext.temporaryDirectory(), 'no-such-directory', 'background.log');
        const started = await Program.startInBackground(Process.runtimePath(), ['--eval', backgroundScript], {
            standardError: { file: log, append: true },
        });
        Assert.failed(started, {
            message: `cannot run ${Process.runtimePath()}: cannot append to ${log}: no such file`,
        });
        Assert.equal(started.failure, 'FileNotOpened');
    });
});

/*
 * A child for a starter that doesn't wait on it: once it hears `SIGTERM` it writes `stopped` and exits, then it writes
 * `ready`, and three seconds later `done`, and exits by itself.
 */
const unheldChildScript =
    "process.on('SIGTERM', () => { process.stdout.write('stopped\\n'); process.exit(0); });" +
    " process.stdout.write('ready\\n'); setTimeout(() => { process.stdout.write('done\\n'); }, 3_000);";

// How a starter's unheld child ends: it runs on, the starter stops it at exit itself, or it ends with the program.
type UnheldEndingType = 'RunsOn' | 'StoppedAtExit' | 'EndsWithProgram';

/*
 * A starter run as its own process: it starts the unheld child with holdsProcess false, its output to the log, waits
 * until the child is ready, and then has nothing left to do, so the child is all that could hold it open. StoppedAtExit
 * stops the child through its handle as it exits, as a caller cleaning up at exit does; EndsWithProgram starts it with
 * endsWithProgram true, and leaves its stop to nexus.
 */
function unheldStarter(log: string, ending: UnheldEndingType): string {
    const programModule = Path.join(import.meta.dirname, '..', 'Program.ts');
    return [
        `import { readFileSync } from 'node:fs';`,
        `import ${Json.encode(enterNodeEnvironment)};`,
        `import { Program } from ${Json.encode(programModule)};`,
        `const started = await Program.startChild(process.execPath, ['--eval', ${Json.encode(unheldChildScript)}], ` +
            `{ standardOutput: { file: ${Json.encode(log)} }, standardError: 'Ignore', holdsProcess: false, ` +
            `endsWithProgram: ${String(ending === 'EndsWithProgram')} });`,
        "if(started.outcome === 'Failure') throw new Error(started.message);",
        `while(!readFileSync(${Json.encode(log)}, 'utf8').includes('ready')) {`,
        '    await new Promise((resolve) => { setTimeout(resolve, 20); });',
        '}',
        ending === 'StoppedAtExit' ? "process.on('exit', () => { started.child.stop(); });" : '',
        "process.stdout.write('ended');",
        '',
    ].join('\n');
}

// Runs the starter to its end, failing the case when it doesn't end by itself.
function runUnheldStarter(log: string, ending: UnheldEndingType): void {
    const result = Program.run(
        Process.runtimePath(),
        ['--import', 'tsx', '--input-type=module', '--eval', unheldStarter(log, ending)],
        { timeoutInMilliseconds: 30_000 },
    );
    Assert.succeeded(result);
    Assert.equal(result.standardOutput, 'ended');
}

Test.group('Program.startChild, not holding the process', function() {
    Test.case('lets the process that started the child end while the child runs on', async function(testContext) {
        const log = Path.join(testContext.temporaryDirectory(), 'unheld.log');
        runUnheldStarter(log, 'RunsOn');
        // The starter has ended, and the child it started hasn't yet written its last line.
        Assert.doesNotMatch(fileText(log), /done/u);
        await fileHolds(log, 'ready\ndone\n');
    });

    Test.case('stops the child through its handle as the process that started it ends', async function(testContext) {
        const log = Path.join(testContext.temporaryDirectory(), 'stopped.log');
        runUnheldStarter(log, 'StoppedAtExit');
        await fileHolds(log, 'ready\nstopped\n');
    });

    Test.case(
        'ends at once, and stops a child that ends with the program as the process exits',
        async function(testContext) {
            const log = Path.join(testContext.temporaryDirectory(), 'ends-with-program.log');
            runUnheldStarter(log, 'EndsWithProgram');
            await fileHolds(log, 'ready\nstopped\n');
        },
    );

    Test.case('still reads what the child writes', async function(testContext) {
        const child = await startScript(testContext, "process.stdout.write('read all the same\\n');", {
            holdsProcess: false,
        });
        Assert.equal(await readAllLines(child), ['read all the same']);
        Assert.succeeded(await child.ended);
    });
});

// Waits until a file exists, for at most a few seconds, so a test hears from a process it can't wait on directly.
async function waitForFile(path: string): Promise<string> {
    for(let attempt = 0; attempt < 200; attempt++) {
        const read = File.readText(path);
        if(read.outcome === 'Success') {
            return read.text;
        }
        await delay(25);
    }
    throw new Error(`${path} never appeared`);
}

/*
 * Every child and grandchild here ends on its own within a few seconds, even when a test fails
 * before it would have let it go, so a failing run never leaves a process behind and the test
 * never has to signal one it did not start.
 */
const lifetimeMilliseconds = 5000;

/*
 * A grandchild that holds its parent's standard output open, then writes `alive` to the answer file once the test
 * writes the go file, and exits. The answer is written beside the file and renamed into place, so the answer file
 * appears whole: waitForFile reads as soon as the file exists, and a file written in place exists empty for a moment
 * first, which a loaded machine catches.
 */
function grandchildSource(goPath: string, answerPath: string): string {
    return [
        `const NodeFileSystem = require('node:fs');`,
        `const timer = setInterval(function() {`,
        `    if(NodeFileSystem.existsSync(${Json.encode(goPath)})) {`,
        `        NodeFileSystem.writeFileSync(${Json.encode(`${answerPath}.writing`)}, 'alive');`,
        `        NodeFileSystem.renameSync(${Json.encode(`${answerPath}.writing`)}, ${Json.encode(answerPath)});`,
        `        process.exit(0);`,
        `    }`,
        `}, 20);`,
        `setTimeout(() => process.exit(0), ${lifetimeMilliseconds});`,
    ].join('\n');
}

// A child that starts the grandchild holding one of its own output streams, standard output unless told otherwise, says
// the grandchild started, then runs the rest.
function childStartingGrandchild(
    goPath: string,
    answerPath: string,
    rest: string,
    held: 'stdout' | 'stderr' = 'stdout',
): string {
    const stdio = held === 'stdout' ? ['ignore', 'inherit', 'ignore'] : ['ignore', 'ignore', 'inherit'];
    return [
        `const NodeChildProcess = require('node:child_process');`,
        `NodeChildProcess.spawn(process.execPath, ['-e', ${Json.encode(grandchildSource(goPath, answerPath))}], { stdio: ${Json.encode(stdio)} }).unref();`,
        `process.stdout.write('started\\n');`,
        rest,
    ].join('\n');
}

// A real output observer. Joining bytes first also preserves a UTF-8 character split between chunks.
function collectStream() {
    const chunks: Uint8Array[] = [];
    let closes = 0;
    return {
        sink: {
            write: function(bytes: Uint8Array): void {
                chunks.push(bytes);
            },
            closed: function(): void {
                closes++;
            },
        },
        bytes: () => concatenateBytes(chunks),
        text: () => bytesToUtf8(concatenateBytes(chunks)),
        closeCount: () => closes,
    };
}

Test.group('Program.startChild with output observers', function() {
    Test.case('the child sees exactly the variables supplied to it', async function(testContext) {
        testContext.setEnvironmentVariable('PROGRAM_PARENT_ONLY', 'parent');
        const output = collectStream();
        const child = await startScript(
            testContext,
            'process.stdout.write(process.env.GIVEN + "," + process.env.PROGRAM_PARENT_ONLY)',
            {
                environment: { GIVEN: 'given' },
                standardOutput: output.sink,
            },
        );
        Assert.equal(await child.exited, { exitCode: 0, signal: null });
        await child.outputClosed;
        Assert.equal(output.text(), 'given,undefined');
        Assert.equal(output.closeCount(), 1);
    });

    Test.case('delivers the supplied input bytes unchanged, then closes input', async function(testContext) {
        const output = collectStream();
        const input = new Uint8Array([0, 255, 10, 128, 0]);
        const child = await startScript(testContext, 'process.stdin.pipe(process.stdout)', {
            input: { bytes: input },
            standardOutput: output.sink,
        });
        Assert.succeeded(await child.ended);
        await child.outputClosed;
        Assert.equal(output.bytes(), input);
        Assert.equal(output.closeCount(), 1);
    });

    Test.case('ends empty input immediately for a reader waiting for EOF', async function(testContext) {
        const output = collectStream();
        const child = await startScript(
            testContext,
            `${BoundedScript} process.stdin.resume(); process.stdin.on("end", () => process.stdout.write("ended"));`,
            {
                input: { bytes: new Uint8Array(0) },
                standardOutput: output.sink,
            },
        );
        Assert.succeeded(await child.ended);
        await child.outputClosed;
        Assert.equal(output.text(), 'ended');
    });

    Test.case(
        'answers a failing exit with its code and delivers its diagnostic to the error observer',
        async function(testContext) {
            const errors = collectStream();
            const child = await startScript(testContext, 'process.stderr.write("broke"); process.exitCode = 3;', {
                directory: testContext.temporaryDirectory(),
                standardError: errors.sink,
            });
            const ended = await child.ended;
            Assert.failed(ended);
            Assert.equal(ended.failure, 'ExitedWithCode');
            Assert.equal(ended.exitCode, 3);
            Assert.equal(await child.exited, { exitCode: 3, signal: null });
            await child.outputClosed;
            Assert.equal(errors.text(), 'broke');
            Assert.equal(errors.closeCount(), 1);
        },
    );

    Test.case('answers NotFound when no program can start', async function(testContext) {
        const started = await Program.startChild(Path.join(testContext.temporaryDirectory(), 'absent'), [], {
            environment: {},
            input: { bytes: new Uint8Array(0) },
            standardOutput: collectStream().sink,
        });
        Assert.failed(started);
        Assert.equal(started.failure, 'NotFound');
        Assert.equal(started.code, 'ENOENT');
    });

    Test.case('an aborted start signal stops a child that traps the polite signal', async function(testContext) {
        const output = collectStream();
        const stop = new AbortController();
        const child = await startScript(
            testContext,
            'process.on("SIGTERM", () => {}); process.stdout.write("ready"); setTimeout(() => {}, 5000);',
            { stop: stop.signal, stopping: { signal: 'SIGKILL' }, standardOutput: output.sink },
        );
        await waitUntil(() => output.text() === 'ready', "the child's signal handler");
        stop.abort();
        Assert.equal(await child.exited, { exitCode: null, signal: 'SIGKILL' });
        Assert.equal((await child.ended).outcome, 'Failure');
        await child.outputClosed;
        Assert.equal(output.closeCount(), 1);
    });

    Test.case(
        'stopping a child leaves its grandchild alive and the inherited output open',
        async function(testContext) {
            const directory = testContext.temporaryDirectory();
            const go = Path.join(directory, 'go');
            const answer = Path.join(directory, 'answer');
            const stop = new AbortController();
            const output = collectStream();
            const child = await startScript(testContext, childStartingGrandchild(go, answer, WaitingScript), {
                stop: stop.signal,
                stopping: { signal: 'SIGKILL' },
                standardOutput: output.sink,
            });
            await waitUntil(() => output.text() === 'started\n', 'the grandchild starting');
            stop.abort();
            Assert.equal(await child.exited, { exitCode: null, signal: 'SIGKILL' });
            Assert.equal(output.closeCount(), 0);
            Assert.succeeded(File.write(go, 'go'));
            Assert.equal(await waitForFile(answer), 'alive');
            await child.outputClosed;
            Assert.equal(output.closeCount(), 1);
        },
    );

    Test.table(
        'releases a pipe a grandchild holds past the reading bound',
        [
            { name: 'standard output', stream: 'stdout' },
            { name: 'standard error', stream: 'stderr' },
        ] as const,
        async function(testContext, row) {
            const directory = testContext.temporaryDirectory();
            const go = Path.join(directory, 'go');
            const answer = Path.join(directory, 'answer');
            const output = collectStream();
            const errors = collectStream();
            const child = await startScript(testContext, childStartingGrandchild(go, answer, '', row.stream), {
                environment: {},
                standardOutput: output.sink,
                standardError: errors.sink,
            });
            Assert.equal(await child.exited, { exitCode: 0, signal: null });
            const held = await waitForChildProcessOutputToClose(child.outputClosed, child.stopReadingOutput, 300);
            Assert.true(held);
            Assert.equal(output.text(), 'started\n');
            Assert.equal(output.closeCount(), 1);
            Assert.equal(errors.closeCount(), 1);
            Assert.succeeded(File.write(go, 'go'));
            Assert.equal(await waitForFile(answer), 'alive');
        },
    );

    Test.case('drains a full stream without forcing it closed', async function(testContext) {
        const output = collectStream();
        const child = await startScript(testContext, 'process.stdout.write("a".repeat(1 << 20))', {
            standardOutput: output.sink,
        });
        Assert.equal(await child.exited, { exitCode: 0, signal: null });
        Assert.false(await waitForChildProcessOutputToClose(child.outputClosed, child.stopReadingOutput, 5000));
        Assert.equal(output.bytes().byteLength, 1 << 20);
        Assert.equal(output.closeCount(), 1);
    });
});

Test.case(
    'a throwing output observer stops its child and rejects outputClosed with the original error',
    async function(testContext) {
        const defect = new TypeError('observer refused');
        const child = await startScript(testContext, `process.stdout.write('ready'); ${WaitingScript}`, {
            standardOutput: {
                write: function() {
                    throw defect;
                },
            },
        });
        Assert.same(await Assert.rejects(child.outputClosed), defect);
        const outcome = await child.ended;
        Assert.failed(outcome);
        Assert.equal(outcome.failure, 'Stopped');
    },
);
