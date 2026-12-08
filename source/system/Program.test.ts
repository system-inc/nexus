// Holds Program's runs, its started children and its pipelines to the answer each gives for every way a program can
// end, with real children of this node started by its own path, and the system's yes and cat.

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert, Shape } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import type { StreamLineResultType } from '@nexus/source/streams/StreamLines';
import {
    Program,
    type ProgramChildInterface,
    type ProgramResultType,
    type ProgramRunAsynchronousOptionsInterface,
    type ProgramStageInterface,
    type ProgramStartOptionsInterface,
} from '@nexus/source/system/Program';
import { Test, type TestContext } from '@nexus/source/testing/Test';

// The process id of a program that ran, which no case can know before its spawn returns it.
const anyProcessIdentifier = Shape.any(Number);

/*
 * The part of a script that keeps it running until it is stopped, or for twenty seconds, which no case waits for, so a
 * case that fails before its stop never leaves the program running after it.
 */
const waitingScript = 'setTimeout(() => {}, 20_000);';

/*
 * The part of a script that ends it after twenty seconds if it hasn't ended by then, without holding it open, for a
 * script that waits on its input or on a reader of its output, either of which a failing case may never give it.
 */
const boundedScript = 'setTimeout(() => { process.exit(); }, 20_000).unref();';

// A run of node evaluating the script, by either of Program's two calls, so each case holds both to one answer.
type RunScriptType = (script: string, options?: ProgramRunAsynchronousOptionsInterface) => Promise<ProgramResultType>;

const runners: readonly { readonly name: string; readonly runScript: RunScriptType }[] = [
    {
        name: 'Program.run',
        runScript: async function(script, options) {
            return Program.run(process.execPath, ['--eval', script], options);
        },
    },
    {
        name: 'Program.runAsynchronously',
        runScript: async function(script, options) {
            return Program.runAsynchronously(process.execPath, ['--eval', script], options);
        },
    },
];

Test.group('Program.run and Program.runAsynchronously', function() {
    Test.table(
        'answers Success with what the program wrote to each stream',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript(
                "process.stdout.write('out \\u2713\\n'); process.stderr.write('err\\n');",
            );
            Assert.has(
                result,
                Shape.exactly({
                    outcome: 'Success',
                    exitCode: 0,
                    processIdentifier: anyProcessIdentifier,
                    standardOutput: 'out ✓\n',
                    standardError: 'err\n',
                }),
            );
        },
    );

    Test.table(
        'answers the process id its spawn returned, the one the program ran as',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript('process.stdout.write(String(process.pid));');
            Assert.succeeded(result);
            Assert.equal(result.processIdentifier, Number(result.standardOutput));
        },
    );

    Test.table(
        'writes the input to the program, which then meets its end',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript(
                "let text = ''; process.stdin.on('data', (data) => { text += data; });" +
                    " process.stdin.on('end', () => { process.stdout.write(text.toUpperCase()); });",
                { input: { text: 'read me' } },
            );
            Assert.has(
                result,
                Shape.exactly({
                    outcome: 'Success',
                    exitCode: 0,
                    processIdentifier: anyProcessIdentifier,
                    standardOutput: 'READ ME',
                    standardError: '',
                }),
            );
        },
    );

    Test.table(
        'gives the program nothing to read when no input is given',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript(
                "let size = 0; process.stdin.on('data', (data) => { size += data.length; });" +
                    " process.stdin.on('end', () => { process.stdout.write(String(size)); });",
            );
            Assert.succeeded(result);
            Assert.equal(result.standardOutput, '0');
        },
    );

    Test.table(
        'runs the program with exactly the environment given, in the directory given',
        runners,
        async function(testContext, runner) {
            const resolved = File.realPath(testContext.temporaryDirectory());
            Assert.succeeded(resolved);
            const directory = resolved.realPath;
            const result = await runner.runScript(
                'process.stdout.write(JSON.stringify([process.cwd(), process.env.PROGRAM_TEST, process.env.HOME]));',
                { directory, environment: { PROGRAM_TEST: 'given' } },
            );
            Assert.succeeded(result);
            Assert.equal(result.standardOutput, JSON.stringify([directory, 'given', null]));
        },
    );

    Test.table('throws away a stream it is told to ignore', runners, async function(testContext, runner) {
        const result = await runner.runScript("process.stdout.write('kept'); process.stderr.write('dropped');", {
            standardError: 'Ignore',
        });
        Assert.has(
            result,
            Shape.exactly({
                outcome: 'Success',
                exitCode: 0,
                processIdentifier: anyProcessIdentifier,
                standardOutput: 'kept',
                standardError: '',
            }),
        );
    });

    Test.table(
        'answers ExitedWithCode with its code, what it wrote, and its last line of error in the message',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript(
                "process.stdout.write('partial'); process.stderr.write('first\\nfatal: the last line\\n\\n');" +
                    ' process.exit(3);',
            );
            Assert.has(
                result,
                Shape.exactly({
                    outcome: 'Failure',
                    failure: 'ExitedWithCode',
                    message: `${process.execPath} exited with code 3: fatal: the last line`,
                    command: process.execPath,
                    code: undefined,
                    exitCode: 3,
                    signal: undefined,
                    processIdentifier: anyProcessIdentifier,
                    standardOutput: 'partial',
                    standardError: 'first\nfatal: the last line\n\n',
                }),
            );
        },
    );

    Test.table(
        'answers ExitedWithCode with no detail when the program wrote no error',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript('process.exit(1);');
            Assert.failed(result, { message: `${process.execPath} exited with code 1` });
        },
    );

    Test.table(
        'answers EndedBySignal when a signal it was not sent by this call ends it',
        runners,
        async function(testContext, runner) {
            // The child ends itself by its own process id, which its runtime gives it. ahra-signal: own-child
            const result = await runner.runScript("process.kill(process.pid, 'SIGKILL');"); // ahra-signal: own-child
            Assert.failed(result);
            Assert.equal(result.failure, 'EndedBySignal');
            Assert.equal(result.signal, 'SIGKILL');
            Assert.equal(result.exitCode, undefined);
        },
    );

    Test.table(
        'answers TimedOut when the program runs past its time, and stops it',
        runners,
        async function(testContext, runner) {
            const started = Date.now();
            const result = await runner.runScript(waitingScript, { timeoutInMilliseconds: 200 });
            Assert.failed(result, { message: `${process.execPath} ran past 200 ms and was stopped` });
            Assert.equal(result.failure, 'TimedOut');
            Assert.equal(result.signal, 'SIGTERM');
            Assert.atMost(Date.now() - started, 5_000);
        },
    );

    Test.table(
        'stops a program that runs past its time with the signal stopping names',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript(waitingScript, {
                timeoutInMilliseconds: 200,
                stopping: { signal: 'SIGINT' },
            });
            Assert.failed(result, { message: `${process.execPath} ran past 200 ms and was stopped` });
            Assert.equal(result.failure, 'TimedOut');
            Assert.equal(result.signal, 'SIGINT');
        },
    );

    Test.table(
        'answers OutputTooLarge when a captured stream passes its bound, and stops it',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript(
                "const line = 'x'.repeat(1024); const write = () => { process.stdout.write(line, write); }; write();",
                { maximumOutputBytes: 64 * 1024 },
            );
            Assert.failed(result, { message: `${process.execPath} wrote more than 65536 bytes and was stopped` });
            Assert.equal(result.failure, 'OutputTooLarge');
        },
    );

    Test.table(
        'holds no bound on what a stream may hold when maximumOutputBytes is Infinity',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript("process.stdout.write('x'.repeat(3 * 1024 * 1024));", {
                maximumOutputBytes: Number.POSITIVE_INFINITY,
            });
            Assert.succeeded(result);
            Assert.equal(result.standardOutput.length, 3 * 1024 * 1024);
        },
    );

    Test.table(
        'answers Success for an exit code the caller accepts, with the code',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript("process.stdout.write('differs'); process.exit(1);", {
                acceptedExitCodes: [0, 1],
            });
            Assert.has(
                result,
                Shape.exactly({
                    outcome: 'Success',
                    exitCode: 1,
                    processIdentifier: anyProcessIdentifier,
                    standardOutput: 'differs',
                    standardError: '',
                }),
            );
        },
    );

    Test.table(
        'answers ExitedWithCode for a code the caller does not accept, zero included',
        runners,
        async function(testContext, runner) {
            const failed = await runner.runScript('process.exit(2);', { acceptedExitCodes: [0, 1] });
            Assert.failed(failed, { message: `${process.execPath} exited with code 2` });
            Assert.equal(failed.exitCode, 2);
            const zero = await runner.runScript('process.exit(0);', { acceptedExitCodes: [1] });
            Assert.failed(zero, { message: `${process.execPath} exited with code 0` });
        },
    );

    Test.table(
        "makes environmentChanges over this process's own environment when none is given",
        runners,
        async function(testContext, runner) {
            testContext.setEnvironmentVariable('PROGRAM_TEST_KEPT', 'inherited');
            testContext.setEnvironmentVariable('PROGRAM_TEST_REMOVED', 'inherited');
            const result = await runner.runScript(
                'process.stdout.write(JSON.stringify([process.env.PROGRAM_TEST_KEPT, process.env.PROGRAM_TEST_ADDED,' +
                    " 'PROGRAM_TEST_REMOVED' in process.env]));",
                { environmentChanges: { PROGRAM_TEST_ADDED: 'added', PROGRAM_TEST_REMOVED: undefined } },
            );
            Assert.succeeded(result);
            Assert.equal(result.standardOutput, JSON.stringify(['inherited', 'added', false]));
        },
    );

    Test.table(
        'makes environmentChanges over the environment given, and nothing of its own reaches the program',
        runners,
        async function(testContext, runner) {
            testContext.setEnvironmentVariable('PROGRAM_TEST_OWN', 'own');
            const result = await runner.runScript(
                'process.stdout.write(JSON.stringify([process.env.PROGRAM_TEST_GIVEN, process.env.PROGRAM_TEST_ADDED,' +
                    ' process.env.PROGRAM_TEST_OWN]));',
                { environment: { PROGRAM_TEST_GIVEN: 'given' }, environmentChanges: { PROGRAM_TEST_ADDED: 'added' } },
            );
            Assert.succeeded(result);
            Assert.equal(result.standardOutput, JSON.stringify(['given', 'added', null]));
        },
    );
});

Test.group('Program, starting', function() {
    Test.case('answers NotFound for a program that does not exist, from both calls', async function(testContext) {
        const missing = NodePath.join(testContext.temporaryDirectory(), 'no-such-program');
        const expected: ProgramResultType = {
            outcome: 'Failure',
            failure: 'NotFound',
            message: `cannot run ${missing}: no such program`,
            command: missing,
            code: 'ENOENT',
            exitCode: undefined,
            signal: undefined,
            processIdentifier: undefined,
            standardOutput: '',
            standardError: '',
        };
        Assert.equal(Program.run(missing, []), expected);
        Assert.equal(await Program.runAsynchronously(missing, []), expected);
    });

    Test.case('answers NotPermitted for a file that is not executable, from both calls', async function(testContext) {
        const script = NodePath.join(testContext.temporaryDirectory(), 'not-executable');
        Assert.succeeded(File.write(script, '#!/bin/sh\necho no\n', { permissions: 0o644 }));
        const result = Program.run(script, []);
        Assert.failed(result, { message: `cannot run ${script}: permission denied` });
        Assert.equal(result.failure, 'NotPermitted');
        Assert.equal(result.code, 'EACCES');
        Assert.equal(await Program.runAsynchronously(script, []), result);
    });

    Test.case(
        'answers DirectoryNotFound, not NotFound, when the directory to run in is not there, from both calls',
        async function(testContext) {
            const missing = NodePath.join(testContext.temporaryDirectory(), 'no-such-directory');
            const expected: ProgramResultType = {
                outcome: 'Failure',
                failure: 'DirectoryNotFound',
                message: `cannot run ${process.execPath} in ${missing}: no such directory`,
                command: process.execPath,
                code: 'ENOENT',
                exitCode: undefined,
                signal: undefined,
                processIdentifier: undefined,
                standardOutput: '',
                standardError: '',
            };
            Assert.equal(Program.run(process.execPath, ['--eval', '0'], { directory: missing }), expected);
            Assert.equal(
                await Program.runAsynchronously(process.execPath, ['--eval', '0'], { directory: missing }),
                expected,
            );
        },
    );

    Test.case('answers DirectoryNotFound when the directory to run in is a file', function(testContext) {
        const file = NodePath.join(testContext.temporaryDirectory(), 'a-file');
        Assert.succeeded(File.write(file, 'not a directory'));
        const result = Program.run(process.execPath, ['--eval', '0'], { directory: file });
        Assert.failed(result, { message: `cannot run ${process.execPath} in ${file}: no such directory` });
        Assert.equal(result.failure, 'DirectoryNotFound');
    });

    Test.case('passes each argument to the program as it is, never through a shell', function() {
        const result = Program.run(process.execPath, [
            '--eval',
            'process.stdout.write(JSON.stringify(process.argv.slice(1)));',
            '$HOME; echo no',
            "'quoted'",
        ]);
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, JSON.stringify(['$HOME; echo no', "'quoted'"]));
    });
});

/*
 * A script that hears `SIGTERM` and carries on, so only `SIGKILL` stops it. Once it is listening it writes the marker
 * file and the line `ready`, so a case stops it only after it would hear the stop.
 */
function unyieldingScript(markerPath: string): string {
    return (
        "process.on('SIGTERM', () => {});" +
        ` require('node:fs').writeFileSync(${JSON.stringify(markerPath)}, '');` +
        ` process.stdout.write('ready\\n'); ${waitingScript}`
    );
}

// Waits for the condition to hold, failing the case when it doesn't within ten seconds.
async function waitUntil(condition: () => boolean, what: string): Promise<void> {
    for(let waited = 0; waited < 10_000; waited += 20) {
        if(condition()) {
            return;
        }
        await delay(20);
    }
    Assert.fail(`${what} never came within ten seconds`);
}

Test.group('Program.runAsynchronously, stopping', function() {
    Test.case('answers Stopped when the caller stops it', async function(testContext) {
        const stop = new AbortController();
        const running = Program.runAsynchronously(
            process.execPath,
            ['--eval', `process.stdout.write('up'); ${waitingScript}`],
            {
                stop: stop.signal,
                standardOutput: 'Capture',
            },
        );
        // Stopped when the case ends, pass or fail, so the program never outlives it.
        testContext.afterTest(async function() {
            stop.abort();
            await running;
        });
        setTimeout(function() {
            stop.abort();
        }, 200);
        const result = await running;
        Assert.failed(result, { message: `${process.execPath} was stopped` });
        Assert.equal(result.failure, 'Stopped');
        Assert.equal(result.signal, 'SIGTERM');
    });

    Test.case(
        'insists with SIGKILL when the program is still running after insistAfterMilliseconds',
        async function(testContext) {
            const marker = NodePath.join(testContext.temporaryDirectory(), 'listening');
            const stop = new AbortController();
            const running = Program.runAsynchronously(process.execPath, ['--eval', unyieldingScript(marker)], {
                stop: stop.signal,
                stopping: { insistAfterMilliseconds: 200 },
            });
            // Stopped when the case ends, pass or fail, and its stop insists, so even this program never outlives it.
            testContext.afterTest(async function() {
                stop.abort();
                await running;
            });
            await waitUntil(function() {
                return File.exists(marker);
            }, 'the marker file');
            stop.abort();
            const result = await running;
            Assert.failed(result, { message: `${process.execPath} was stopped` });
            Assert.equal(result.failure, 'Stopped');
            Assert.equal(result.signal, 'SIGKILL');
        },
    );
});

// Bytes that are no UTF-8, which text would turn into replacement characters, and a script that writes them.
const writtenBytes = new Uint8Array([0xff, 0x00, 0x80, 0x0a, 0xfe]);
const bytesScript = `process.stdout.write(Uint8Array.from(${JSON.stringify([...writtenBytes])})); process.stderr.write('said');`;

Test.group('Program.runForBytes and Program.runForBytesAsynchronously', function() {
    Test.case('answers standard output as the bytes the program wrote, and standard error as text', async function() {
        const expected = Shape.exactly({
            outcome: 'Success',
            exitCode: 0,
            processIdentifier: anyProcessIdentifier,
            standardOutput: writtenBytes,
            standardError: 'said',
        });
        Assert.has(Program.runForBytes(process.execPath, ['--eval', bytesScript]), expected);
        Assert.has(await Program.runForBytesAsynchronously(process.execPath, ['--eval', bytesScript]), expected);
    });

    Test.case('answers a failure with the bytes written before it', async function() {
        const failing = `${bytesScript} process.exit(4);`;
        for(const result of [
            Program.runForBytes(process.execPath, ['--eval', failing]),
            await Program.runForBytesAsynchronously(process.execPath, ['--eval', failing]),
        ]) {
            Assert.failed(result, { message: `${process.execPath} exited with code 4: said` });
            Assert.equal(result.standardOutput, writtenBytes);
        }
    });

    Test.case('answers empty bytes for a stream it did not capture', function() {
        const result = Program.runForBytes(process.execPath, ['--eval', bytesScript], {
            standardOutput: 'Ignore',
            standardError: 'Ignore',
        });
        Assert.has(
            result,
            Shape.exactly({
                outcome: 'Success',
                exitCode: 0,
                processIdentifier: anyProcessIdentifier,
                standardOutput: new Uint8Array(),
                standardError: '',
            }),
        );
    });
});

// The text of a file a case's program wrote, failing the case when it can't be read.
function fileText(path: string): string {
    const read = File.readText(path);
    Assert.succeeded(read);
    return read.text;
}

Test.group('Program, writing output to a file', function() {
    Test.table('writes a stream to its file, emptying the file first', runners, async function(testContext, runner) {
        const log = NodePath.join(testContext.temporaryDirectory(), 'out.log');
        Assert.succeeded(File.write(log, 'what was there before\n'));
        const result = await runner.runScript("process.stdout.write('written\\n');", { standardOutput: { file: log } });
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, '');
        Assert.equal(fileText(log), 'written\n');
    });

    Test.table('adds to the end of its file with append', runners, async function(testContext, runner) {
        const log = NodePath.join(testContext.temporaryDirectory(), 'error.log');
        Assert.succeeded(File.write(log, 'before\n'));
        const result = await runner.runScript("process.stderr.write('after\\n');", {
            standardError: { file: log, append: true },
        });
        Assert.succeeded(result);
        Assert.equal(fileText(log), 'before\nafter\n');
    });

    Test.table(
        'writes both streams to one file through one opening, neither emptying the other',
        runners,
        async function(testContext, runner) {
            const log = NodePath.join(testContext.temporaryDirectory(), 'both.log');
            const result = await runner.runScript(
                "process.stdout.write('out\\n'); process.stderr.write('error\\n'); process.stdout.write('out again\\n');",
                { standardOutput: { file: log }, standardError: { file: log } },
            );
            Assert.succeeded(result);
            Assert.equal(fileText(log), 'out\nerror\nout again\n');
        },
    );

    Test.table(
        'answers FileNotOpened, and starts nothing, when a file it writes to cannot be opened',
        runners,
        async function(testContext, runner) {
            const log = NodePath.join(testContext.temporaryDirectory(), 'no-such-directory', 'out.log');
            const result = await runner.runScript("process.stdout.write('never');", { standardOutput: { file: log } });
            Assert.failed(result, { message: `cannot run ${process.execPath}: cannot write ${log}: no such file` });
            Assert.equal(result.failure, 'FileNotOpened');
            Assert.equal(result.code, 'ENOENT');
            Assert.equal(result.processIdentifier, undefined);
        },
    );

    Test.case(
        'throws a TypeError for one file given to both streams, once to append and once to empty',
        function(testContext) {
            const log = NodePath.join(testContext.temporaryDirectory(), 'both.log');
            Assert.throws(
                function() {
                    return Program.run(process.execPath, ['--eval', '0'], {
                        standardOutput: { file: log, append: true },
                        standardError: { file: log },
                    });
                },
                { name: 'TypeError' },
            );
        },
    );
});

// Options that are no such thing, each the caller's defect.
const refusedOptions: readonly { readonly name: string; readonly options: ProgramRunAsynchronousOptionsInterface }[] = [
    { name: 'a bound of zero bytes', options: { maximumOutputBytes: 0 } },
    { name: 'a bound in part bytes', options: { maximumOutputBytes: 1.5 } },
    { name: 'a time of zero', options: { timeoutInMilliseconds: 0 } },
    { name: 'a time that is no number', options: { timeoutInMilliseconds: Number.NaN } },
    { name: 'no accepted exit code at all', options: { acceptedExitCodes: [] } },
    { name: 'an exit code no program can exit with', options: { acceptedExitCodes: [0, 256] } },
    { name: 'an insistence after no time at all', options: { stopping: { insistAfterMilliseconds: 0 } } },
];

Test.group('Program, refusing options that are no such thing', function() {
    Test.table('throws a RangeError for each, from both calls', refusedOptions, async function(testContext, row) {
        Assert.throws(
            function() {
                return Program.run(process.execPath, ['--eval', '0'], row.options);
            },
            { name: 'RangeError' },
        );
        await Assert.rejects(Program.runAsynchronously(process.execPath, ['--eval', '0'], row.options), {
            name: 'RangeError',
        });
    });

    Test.case('throws a TypeError for insistAfterMilliseconds given to a run that blocks', function() {
        for(const run of [Program.run, Program.runForBytes]) {
            Assert.throws(
                function() {
                    return run(process.execPath, ['--eval', '0'], { stopping: { insistAfterMilliseconds: 100 } });
                },
                { name: 'TypeError' },
            );
        }
    });
});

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
    const started = await Program.start(process.execPath, ['--eval', script], options);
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

// A script that answers each line it reads in capitals, and exits when its input ends.
const shoutingScript =
    `${boundedScript} const lines = require('node:readline').createInterface({ input: process.stdin });` +
    " lines.on('line', (line) => { process.stdout.write(line.toUpperCase() + '\\n'); });";

// A script that writes the given count of numbered lines, as `line 0`, `line 1` and on.
function numberedLinesScript(count: number): string {
    return (
        `${boundedScript} for(let line = 0; line < ${String(count)}; line++) {` +
        " process.stdout.write('line ' + line + '\\n'); }"
    );
}

Test.group('Program.start', function() {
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
        const child = await startScript(testContext, shoutingScript, { input: 'Written' });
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
        Assert.failed(written, { message: `cannot write to ${process.execPath}: its input is closed` });
        Assert.equal(written.failure, 'InputClosed');
    });

    Test.case('stops the child it started with SIGTERM, and answers Stopped', async function(testContext) {
        const child = await startScript(testContext, `process.stdout.write('up\\n'); ${waitingScript}`);
        Assert.equal(await nextLine(child.standardOutput.lines()), 'up');
        child.stop();
        const ended = await child.ended;
        Assert.failed(ended, { message: `${process.execPath} was stopped` });
        Assert.equal(ended.failure, 'Stopped');
        Assert.equal(ended.signal, 'SIGTERM');
        // Stopping a child that has ended sends nothing, so it is safe to call from any cleanup.
        child.stop();
    });

    Test.case('stops the child with the signal stopping names, or the one stop is given', async function(testContext) {
        const named = await startScript(testContext, `process.stdout.write('up\\n'); ${waitingScript}`, {
            stopping: { signal: 'SIGINT' },
        });
        Assert.equal(await nextLine(named.standardOutput.lines()), 'up');
        named.stop();
        const namedEnd = await named.ended;
        Assert.failed(namedEnd);
        Assert.equal(namedEnd.signal, 'SIGINT');

        const given = await startScript(testContext, `process.stdout.write('up\\n'); ${waitingScript}`, {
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
            const marker = NodePath.join(testContext.temporaryDirectory(), 'listening');
            const child = await startScript(testContext, unyieldingScript(marker), {
                stopping: { insistAfterMilliseconds: 200 },
            });
            Assert.equal(await nextLine(child.standardOutput.lines()), 'ready');
            child.stop();
            const ended = await child.ended;
            Assert.failed(ended, { message: `${process.execPath} was stopped` });
            Assert.equal(ended.signal, 'SIGKILL');
        },
    );

    Test.case('answers TimedOut when the child runs past its time, and stops it', async function(testContext) {
        const child = await startScript(testContext, waitingScript, { timeoutInMilliseconds: 200 });
        const ended = await child.ended;
        Assert.failed(ended, { message: `${process.execPath} ran past 200 ms and was stopped` });
        Assert.equal(ended.failure, 'TimedOut');
    });

    Test.case('insists with SIGKILL on a child that runs past its time and hears SIGTERM', async function(testContext) {
        const marker = NodePath.join(testContext.temporaryDirectory(), 'listening');
        const child = await startScript(testContext, unyieldingScript(marker), {
            timeoutInMilliseconds: 1_000,
            stopping: { insistAfterMilliseconds: 200 },
        });
        const ended = await child.ended;
        Assert.failed(ended, { message: `${process.execPath} ran past 1000 ms and was stopped` });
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
            Assert.failed(ended, { message: `${process.execPath} exited with code 3: fatal: the last line` });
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
            Assert.failed(ended, { message: `${process.execPath} exited with code 2` });
            Assert.equal(ended.standardError, '');
        },
    );

    Test.case('reads standard output as the bytes the child wrote, piece by piece', async function(testContext) {
        const child = await startScript(testContext, bytesScript, { standardError: 'Ignore' });
        const pieces: Uint8Array[] = [];
        for await(const piece of child.standardOutput.bytes()) {
            pieces.push(piece);
        }
        Assert.equal(concatenateBytes(pieces), writtenBytes);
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
        const log = NodePath.join(testContext.temporaryDirectory(), 'child.log');
        const child = await startScript(testContext, "process.stdout.write('from the child\\n');", {
            standardOutput: { file: log },
        });
        Assert.succeeded(await child.ended);
        Assert.equal(fileText(log), 'from the child\n');
    });

    Test.case('answers NotFound and DirectoryNotFound with no child at all', async function(testContext) {
        const directory = testContext.temporaryDirectory();
        const missingProgram = NodePath.join(directory, 'no-such-program');
        const missing = await Program.start(missingProgram, []);
        Assert.failed(missing, { message: `cannot run ${missingProgram}: no such program` });
        Assert.equal(missing.failure, 'NotFound');
        const missingDirectory = NodePath.join(directory, 'no-such-directory');
        const elsewhere = await Program.start(process.execPath, ['--eval', '0'], { directory: missingDirectory });
        Assert.failed(elsewhere, {
            message: `cannot run ${process.execPath} in ${missingDirectory}: no such directory`,
        });
    });
});

// A stage that reads lines and writes each back in capitals.
const shoutingStage: ProgramStageInterface = {
    command: process.execPath,
    commandArguments: ['--eval', shoutingScript],
};

// A stage that runs until it is stopped.
const waitingStage: ProgramStageInterface = {
    command: process.execPath,
    commandArguments: ['--eval', waitingScript],
};

Test.group('Program.pipeline', function() {
    Test.case("pipes each stage's output into the next, and answers the last one's", async function() {
        const result = await Program.pipeline([
            { command: process.execPath, commandArguments: ['--eval', "process.stdout.write('first\\nsecond\\n');"] },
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
                command: process.execPath,
                commandArguments: [
                    '--eval',
                    "process.stdin.once('data', () => { process.stderr.write('fatal: read enough\\n'); process.exit(3); });",
                ],
            },
        ]);
        Assert.failed(result, {
            message: `${process.execPath} exited with code 3: fatal: read enough; yes was ended by SIGPIPE`,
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
            { command: process.execPath, commandArguments: ['--eval', "process.stdout.write('anything\\n');"] },
            {
                command: process.execPath,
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
            const missing = NodePath.join(testContext.temporaryDirectory(), 'no-such-program');
            const result = await Program.pipeline([waitingStage, { command: missing, commandArguments: [] }]);
            Assert.failed(result, {
                message: `cannot run ${missing}: no such program; ${process.execPath} was ended by SIGTERM`,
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
        Assert.failed(result, { message: `${process.execPath} was stopped; ${process.execPath} was stopped` });
        Assert.equal(result.failure, 'Stopped');
    });

    Test.case("writes the last stage's output to its file", async function(testContext) {
        const log = NodePath.join(testContext.temporaryDirectory(), 'pipeline.log');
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
            const log = NodePath.join(testContext.temporaryDirectory(), 'no-such-directory', 'pipeline.log');
            const result = await Program.pipeline([shoutingStage], { standardError: { file: log } });
            Assert.failed(result, { message: `cannot run ${process.execPath}: cannot write ${log}: no such file` });
            Assert.equal(result.failure, 'FileNotOpened');
            Assert.equal(result.stages, []);
        },
    );

    Test.case('throws a RangeError for a pipeline of no stages', async function() {
        await Assert.rejects(Program.pipeline([]), { name: 'RangeError' });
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
        `${path} holding ${JSON.stringify(text)}`,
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
        const log = NodePath.join(testContext.temporaryDirectory(), 'background.log');
        const started = await Program.startInBackground(process.execPath, ['--eval', backgroundScript], {
            standardOutput: { file: log },
        });
        Assert.succeeded(started);
        Assert.true(Number.isSafeInteger(started.processIdentifier) && started.processIdentifier > 1);
        await fileHolds(log, 'read 0\ndone\n');
    });

    Test.case('starts the program in its own session', { skip: processGroupSkip }, async function(testContext) {
        const log = NodePath.join(testContext.temporaryDirectory(), 'session.log');
        const started = await Program.startInBackground(process.execPath, ['--eval', backgroundScript], {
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
        const log = NodePath.join(testContext.temporaryDirectory(), 'outlived.log');
        const programModule = NodePath.join(import.meta.dirname, 'Program.ts');
        const starter =
            `import { Program } from ${JSON.stringify(programModule)};\n` +
            'const started = await Program.startInBackground(process.execPath, ' +
            `['--eval', ${JSON.stringify(backgroundScript)}], { standardOutput: { file: ${JSON.stringify(log)} } });\n` +
            'process.stdout.write(started.outcome);\n';
        const result = Program.run(process.execPath, ['--import', 'tsx', '--input-type=module', '--eval', starter], {
            timeoutInMilliseconds: 30_000,
        });
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, 'Success');
        // The starter has ended, and the program it started hasn't yet written its last line.
        Assert.doesNotMatch(fileText(log), /done/u);
        await fileHolds(log, 'read 0\ndone\n');
    });

    Test.case('answers NotFound, with no process id, for a program that is not there', async function(testContext) {
        const missing = NodePath.join(testContext.temporaryDirectory(), 'no-such-program');
        const started = await Program.startInBackground(missing, []);
        Assert.failed(started, { message: `cannot run ${missing}: no such program` });
        Assert.equal(started.failure, 'NotFound');
        Assert.equal(started.processIdentifier, undefined);
    });

    Test.case('answers FileNotOpened, and starts nothing, when its file cannot be opened', async function(testContext) {
        const log = NodePath.join(testContext.temporaryDirectory(), 'no-such-directory', 'background.log');
        const started = await Program.startInBackground(process.execPath, ['--eval', backgroundScript], {
            standardError: { file: log, append: true },
        });
        Assert.failed(started, { message: `cannot run ${process.execPath}: cannot append to ${log}: no such file` });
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

/*
 * A starter run as its own process: it starts the unheld child with holdsProcess false, its output to the log, waits
 * until the child is ready, and then has nothing left to do, so the child is all that could hold it open. With
 * stopAtExit it stops the child through its handle as it exits, as a caller cleaning up at exit does.
 */
function unheldStarter(log: string, stopAtExit: boolean): string {
    const programModule = NodePath.join(import.meta.dirname, 'Program.ts');
    return [
        `import { readFileSync } from 'node:fs';`,
        `import { Program } from ${JSON.stringify(programModule)};`,
        `const started = await Program.start(process.execPath, ['--eval', ${JSON.stringify(unheldChildScript)}], ` +
            `{ standardOutput: { file: ${JSON.stringify(log)} }, standardError: 'Ignore', holdsProcess: false });`,
        "if(started.outcome === 'Failure') throw new Error(started.message);",
        `while(!readFileSync(${JSON.stringify(log)}, 'utf8').includes('ready')) {`,
        '    await new Promise((resolve) => { setTimeout(resolve, 20); });',
        '}',
        stopAtExit ? "process.on('exit', () => { started.child.stop(); });" : '',
        "process.stdout.write('ended');",
        '',
    ].join('\n');
}

// Runs the starter to its end, failing the case when it doesn't end by itself.
function runUnheldStarter(log: string, stopAtExit: boolean): void {
    const result = Program.run(
        process.execPath,
        ['--import', 'tsx', '--input-type=module', '--eval', unheldStarter(log, stopAtExit)],
        { timeoutInMilliseconds: 30_000 },
    );
    Assert.succeeded(result);
    Assert.equal(result.standardOutput, 'ended');
}

Test.group('Program.start, not holding the process', function() {
    Test.case('lets the process that started the child end while the child runs on', async function(testContext) {
        const log = NodePath.join(testContext.temporaryDirectory(), 'unheld.log');
        runUnheldStarter(log, false);
        // The starter has ended, and the child it started hasn't yet written its last line.
        Assert.doesNotMatch(fileText(log), /done/u);
        await fileHolds(log, 'ready\ndone\n');
    });

    Test.case('stops the child through its handle as the process that started it ends', async function(testContext) {
        const log = NodePath.join(testContext.temporaryDirectory(), 'stopped.log');
        runUnheldStarter(log, true);
        await fileHolds(log, 'ready\nstopped\n');
    });

    Test.case('still reads what the child writes', async function(testContext) {
        const child = await startScript(testContext, "process.stdout.write('read all the same\\n');", {
            holdsProcess: false,
        });
        Assert.equal(await readAllLines(child), ['read all the same']);
        Assert.succeeded(await child.ended);
    });
});

Test.group('Program.findOnPath', function() {
    // Lays out two directories for a path, each with a program by the name and a file by the name that can't be run.
    function layPrograms(root: string): { readonly first: string; readonly second: string } {
        const first = NodePath.join(root, 'first');
        const second = NodePath.join(root, 'second');
        Assert.succeeded(File.write(NodePath.join(first, 'plain'), 'not a program\n', { createDirectories: true }));
        Assert.succeeded(
            File.write(NodePath.join(second, 'plain'), '#!/bin/sh\n', { createDirectories: true, permissions: 0o755 }),
        );
        Assert.succeeded(
            File.write(NodePath.join(first, 'tool'), '#!/bin/sh\n', { createDirectories: true, permissions: 0o755 }),
        );
        Assert.succeeded(
            File.write(NodePath.join(second, 'tool'), '#!/bin/sh\n', { createDirectories: true, permissions: 0o755 }),
        );
        return { first, second };
    }

    Test.case('answers the first directory on the path that holds a program by the name', function(testContext) {
        const laid = layPrograms(testContext.temporaryDirectory());

        Assert.equal(
            Program.findOnPath('tool', `${laid.first}${NodePath.delimiter}${laid.second}`),
            NodePath.join(laid.first, 'tool'),
        );
    });

    Test.case('passes over a file by the name that this user may not run', function(testContext) {
        const laid = layPrograms(testContext.temporaryDirectory());

        Assert.equal(
            Program.findOnPath('plain', `${laid.first}${NodePath.delimiter}${laid.second}`),
            NodePath.join(laid.second, 'plain'),
        );
    });

    Test.case('takes a name holding a separator as the path it is', function(testContext) {
        const laid = layPrograms(testContext.temporaryDirectory());

        Assert.equal(Program.findOnPath(NodePath.join(laid.second, 'tool'), ''), NodePath.join(laid.second, 'tool'));
        Assert.equal(Program.findOnPath(NodePath.join(laid.first, 'plain'), laid.second), undefined);
    });

    Test.case(
        'answers undefined for a name on no directory of the path, an empty path, or none',
        function(testContext) {
            const laid = layPrograms(testContext.temporaryDirectory());

            Assert.equal(Program.findOnPath('missing', `${laid.first}${NodePath.delimiter}${laid.second}`), undefined);
            Assert.equal(Program.findOnPath('tool', ''), undefined);
            Assert.equal(Program.findOnPath('tool', undefined), undefined);
        },
    );

    Test.case('reads a relative directory of the path from the working directory', function(testContext) {
        const laid = layPrograms(testContext.temporaryDirectory());

        Assert.equal(
            Program.findOnPath('tool', NodePath.relative(process.cwd(), laid.first)),
            NodePath.join(laid.first, 'tool'),
        );
    });
});
