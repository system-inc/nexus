// Holds Program's runs, its started children and its pipelines to the answer each gives for every way a program can
// end, with real children of this node started by its own path, and the system's yes and cat.

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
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
import { Test } from '@nexus/source/testing/Test';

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
            Assert.equal(result, {
                outcome: 'Success',
                exitCode: 0,
                standardOutput: 'out ✓\n',
                standardError: 'err\n',
            });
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
            Assert.equal(result, { outcome: 'Success', exitCode: 0, standardOutput: 'READ ME', standardError: '' });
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
        Assert.equal(result, { outcome: 'Success', exitCode: 0, standardOutput: 'kept', standardError: '' });
    });

    Test.table(
        'answers ExitedWithCode with its code, what it wrote, and its last line of error in the message',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript(
                "process.stdout.write('partial'); process.stderr.write('first\\nfatal: the last line\\n\\n');" +
                    ' process.exit(3);',
            );
            Assert.equal(result, {
                outcome: 'Failure',
                failure: 'ExitedWithCode',
                message: `${process.execPath} exited with code 3: fatal: the last line`,
                command: process.execPath,
                code: undefined,
                exitCode: 3,
                signal: undefined,
                standardOutput: 'partial',
                standardError: 'first\nfatal: the last line\n\n',
            });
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
            const result = await runner.runScript('setInterval(() => {}, 1000);', { timeoutInMilliseconds: 200 });
            Assert.failed(result, { message: `${process.execPath} ran past 200 ms and was stopped` });
            Assert.equal(result.failure, 'TimedOut');
            Assert.equal(result.signal, 'SIGTERM');
            Assert.atMost(Date.now() - started, 5_000);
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
            Assert.equal(result, { outcome: 'Success', exitCode: 1, standardOutput: 'differs', standardError: '' });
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

Test.group('Program.runAsynchronously, stopping', function() {
    Test.case('answers EndedBySignal when the caller stops it', async function() {
        const stop = new AbortController();
        const running = Program.runAsynchronously(
            process.execPath,
            ['--eval', "process.stdout.write('up'); setInterval(() => {}, 1000);"],
            {
                stop: stop.signal,
                standardOutput: 'Capture',
            },
        );
        setTimeout(function() {
            stop.abort();
        }, 200);
        const result = await running;
        Assert.failed(result);
        Assert.equal(result.failure, 'EndedBySignal');
        Assert.equal(result.signal, 'SIGTERM');
    });
});

// Bytes that are no UTF-8, which text would turn into replacement characters, and a script that writes them.
const writtenBytes = new Uint8Array([0xff, 0x00, 0x80, 0x0a, 0xfe]);
const bytesScript = `process.stdout.write(Uint8Array.from(${JSON.stringify([...writtenBytes])})); process.stderr.write('said');`;

Test.group('Program.runForBytes and Program.runForBytesAsynchronously', function() {
    Test.case('answers standard output as the bytes the program wrote, and standard error as text', async function() {
        const expected: ProgramResultType<Uint8Array> = {
            outcome: 'Success',
            exitCode: 0,
            standardOutput: writtenBytes,
            standardError: 'said',
        };
        Assert.equal(Program.runForBytes(process.execPath, ['--eval', bytesScript]), expected);
        Assert.equal(await Program.runForBytesAsynchronously(process.execPath, ['--eval', bytesScript]), expected);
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
        Assert.equal(result, { outcome: 'Success', exitCode: 0, standardOutput: new Uint8Array(), standardError: '' });
    });
});

// Options that are no such thing, each the caller's defect.
const refusedOptions: readonly { readonly name: string; readonly options: ProgramRunAsynchronousOptionsInterface }[] = [
    { name: 'a bound of zero bytes', options: { maximumOutputBytes: 0 } },
    { name: 'a bound in part bytes', options: { maximumOutputBytes: 1.5 } },
    { name: 'a time of zero', options: { timeoutInMilliseconds: 0 } },
    { name: 'a time that is no number', options: { timeoutInMilliseconds: Number.NaN } },
    { name: 'no accepted exit code at all', options: { acceptedExitCodes: [] } },
    { name: 'an exit code no program can exit with', options: { acceptedExitCodes: [0, 256] } },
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
});

// Starts node evaluating the script as a child this test holds, failing the case when it can't start.
async function startScript(script: string, options?: ProgramStartOptionsInterface): Promise<ProgramChildInterface> {
    const started = await Program.start(process.execPath, ['--eval', script], options);
    Assert.succeeded(started);
    return started.child;
}

// Every line a child writes, read to the end, failing the case on a read that failed.
async function readAllLines(child: ProgramChildInterface): Promise<string[]> {
    const lines: string[] = [];
    for await(const read of child.readLines()) {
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
    "const lines = require('node:readline').createInterface({ input: process.stdin });" +
    " lines.on('line', (line) => { process.stdout.write(line.toUpperCase() + '\\n'); });";

// A script that writes the given count of numbered lines, as `line 0`, `line 1` and on.
function numberedLinesScript(count: number): string {
    return `for(let line = 0; line < ${String(count)}; line++) { process.stdout.write('line ' + line + '\\n'); }`;
}

Test.group('Program.start', function() {
    Test.case('reads what the child writes a line at a time, the last line without its newline too', async function() {
        const child = await startScript(
            "process.stdout.write('one\\ntwo\\n'); process.stdout.write('thr'); process.stdout.write('ee');",
        );
        Assert.atLeast(child.processIdentifier, 1);
        Assert.equal(await readAllLines(child), ['one', 'two', 'three']);
        Assert.equal(await child.ended, { outcome: 'Success', exitCode: 0, standardOutput: '', standardError: '' });
    });

    Test.case('writes to the child as it runs, reads each answer, and ends its input', async function() {
        const child = await startScript(shoutingScript, { input: 'Written' });
        const lines = child.readLines();
        Assert.equal(await child.write('hello\n'), { outcome: 'Success' });
        Assert.equal(await nextLine(lines), 'HELLO');
        Assert.equal(await child.write(utf8ToBytes('world ✓\n')), { outcome: 'Success' });
        Assert.equal(await nextLine(lines), 'WORLD ✓');
        child.endInput();
        Assert.equal(await lines.next(), { done: true, value: undefined });
        Assert.succeeded(await child.ended);
    });

    Test.case('answers InputClosed for a write once the child has exited', async function() {
        const child = await startScript('process.exit(0);', { input: 'Written' });
        Assert.succeeded(await child.ended);
        const written = await child.write('too late\n');
        Assert.failed(written, { message: `cannot write to ${process.execPath}: its input is closed` });
        Assert.equal(written.failure, 'InputClosed');
    });

    Test.case('stops the child it started with SIGTERM, and answers EndedBySignal', async function() {
        const child = await startScript("process.stdout.write('up\\n'); setInterval(() => {}, 1000);");
        Assert.equal(await nextLine(child.readLines()), 'up');
        child.stop();
        const ended = await child.ended;
        Assert.failed(ended, { message: `${process.execPath} was ended by SIGTERM` });
        Assert.equal(ended.signal, 'SIGTERM');
        // Stopping a child that has ended sends nothing, so it is safe to call from any cleanup.
        child.stop();
    });

    Test.case('answers TimedOut when the child runs past its time, and stops it', async function() {
        const child = await startScript('setInterval(() => {}, 1000);', { timeoutInMilliseconds: 200 });
        const ended = await child.ended;
        Assert.failed(ended, { message: `${process.execPath} ran past 200 ms and was stopped` });
        Assert.equal(ended.failure, 'TimedOut');
    });

    Test.case('keeps the end of what the child says on standard error, and names its last line', async function() {
        const child = await startScript(
            "process.stderr.write('noise\\n'.repeat(20_000)); process.stderr.write('fatal: the last line\\n');" +
                ' process.exitCode = 3;',
        );
        const ended = await child.ended;
        Assert.failed(ended, { message: `${process.execPath} exited with code 3: fatal: the last line` });
        Assert.atMost(ended.standardError.length, 64 * 1024);
        Assert.startsWith(ended.standardError, 'noise\n');
        Assert.endsWith(ended.standardError, 'noise\nfatal: the last line\n');
    });

    Test.case('loses no line when its reader falls behind a child that writes many', async function() {
        const child = await startScript(numberedLinesScript(20_000));
        let count = 0;
        for await(const read of child.readLines()) {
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

    Test.case('lets a reader leave early without leaving the child waiting on it', async function() {
        const child = await startScript(numberedLinesScript(50_000));
        const lines = child.readLines();
        Assert.equal(await nextLine(lines), 'line 0');
        await lines.return();
        Assert.succeeded(await child.ended);
    });

    Test.case('refuses to read a stream it ignores, or to write input it was not given', async function() {
        const child = await startScript("process.stdout.write('dropped');", { standardOutput: 'Ignore' });
        Assert.throws(
            function() {
                return child.readLines();
            },
            { name: 'TypeError' },
        );
        await Assert.rejects(child.write('no input was asked for'), { name: 'TypeError' });
        Assert.succeeded(await child.ended);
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
    commandArguments: ['--eval', 'setInterval(() => {}, 1000);'],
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

    Test.case("stops every stage when the caller's stop is aborted", async function() {
        const stop = new AbortController();
        const running = Program.pipeline([waitingStage, waitingStage], { stop: stop.signal });
        await delay(200);
        stop.abort();
        const result = await running;
        Assert.failed(result, {
            message: `${process.execPath} was ended by SIGTERM; ${process.execPath} was ended by SIGTERM`,
        });
        Assert.equal(result.failure, 'EndedBySignal');
    });

    Test.case('throws a RangeError for a pipeline of no stages', async function() {
        await Assert.rejects(Program.pipeline([]), { name: 'RangeError' });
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
