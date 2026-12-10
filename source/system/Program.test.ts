// Finding and running a program, including its input, output and failures.

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { Assert, Shape } from '@nexus/source/errors/Assert';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { FileDescriptor } from '@nexus/source/file-system/FileDescriptor';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Machine } from '@nexus/source/system/Machine';
import { Process } from '@nexus/source/system/Process';
import { currentProgram, Program, type ProgramAdapterInterface, runWithProgram } from '@nexus/source/system/Program';
import type { ProgramResultType, ProgramRunAsynchronousOptionsInterface } from '@nexus/source/system/ProgramTypes';
import { ProgramNativeAdapter } from '@nexus/source/system/program/ProgramNativeAdapter';
import {
    BytesScript,
    fileText,
    unyieldingScript,
    WaitingScript,
    waitUntil,
    WrittenBytes,
} from '@nexus/source/system/tests/ProgramTestFixtures';
import { scriptedBlockingRun } from '@nexus/source/testing/ProgramScript';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';
import { ClockNativeAdapter } from '@nexus/source/time/clock/ClockNativeAdapter';

// The process id of a program that ran, which no case can know before its spawn returns it.
const anyProcessIdentifier = Shape.any(Number);

// A run of node evaluating the script, by either of Program's two calls, so each case holds both to one answer.
type RunScriptType = (script: string, options?: ProgramRunAsynchronousOptionsInterface) => Promise<ProgramResultType>;

const runners: readonly { readonly name: string; readonly runScript: RunScriptType }[] = [
    {
        name: 'Program.run',
        runScript: async function(script, options) {
            return Program.run(Process.runtimePath(), ['--eval', script], options);
        },
    },
    {
        name: 'Program.runAsynchronously',
        runScript: async function(script, options) {
            return Program.runAsynchronously(Process.runtimePath(), ['--eval', script], options);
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
            Assert.equal(result.standardOutput, encodeJson([directory, 'given', null]));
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
                    message: `${Process.runtimePath()} exited with code 3: fatal: the last line`,
                    command: Process.runtimePath(),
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
            Assert.failed(result, { message: `${Process.runtimePath()} exited with code 1` });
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
            const started = Clock.elapsedInMilliseconds();
            const result = await runner.runScript(WaitingScript, { timeoutInMilliseconds: 200 });
            Assert.failed(result, { message: `${Process.runtimePath()} ran past 200 ms and was stopped` });
            Assert.equal(result.failure, 'TimedOut');
            Assert.equal(result.signal, 'SIGTERM');
            Assert.atMost(Clock.elapsedInMilliseconds() - started, 5_000);
        },
    );

    Test.table(
        'stops a program that runs past its time with the signal stopping names',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript(WaitingScript, {
                timeoutInMilliseconds: 200,
                stopping: { signal: 'SIGINT' },
            });
            Assert.failed(result, { message: `${Process.runtimePath()} ran past 200 ms and was stopped` });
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
            Assert.failed(result, { message: `${Process.runtimePath()} wrote more than 65536 bytes and was stopped` });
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
            Assert.failed(failed, { message: `${Process.runtimePath()} exited with code 2` });
            Assert.equal(failed.exitCode, 2);
            const zero = await runner.runScript('process.exit(0);', { acceptedExitCodes: [1] });
            Assert.failed(zero, { message: `${Process.runtimePath()} exited with code 0` });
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
            Assert.equal(result.standardOutput, encodeJson(['inherited', 'added', false]));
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
            Assert.equal(result.standardOutput, encodeJson(['given', 'added', null]));
        },
    );
});

Test.group('Program, starting', function() {
    Test.case('answers NotFound for a program that does not exist, from both calls', async function(testContext) {
        const missing = Path.join(testContext.temporaryDirectory(), 'no-such-program');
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

    Test.case('answers AccessDenied for a file that is not executable, from both calls', async function(testContext) {
        const script = Path.join(testContext.temporaryDirectory(), 'not-executable');
        Assert.succeeded(File.write(script, '#!/bin/sh\necho no\n', { permissions: 0o644 }));
        const result = Program.run(script, []);
        Assert.failed(result, { message: `cannot run ${script}: permission denied` });
        Assert.equal(result.failure, 'AccessDenied');
        Assert.equal(result.code, 'EACCES');
        Assert.equal(await Program.runAsynchronously(script, []), result);
    });

    Test.case(
        'answers DirectoryNotFound, not NotFound, when the directory to run in is not there, from both calls',
        async function(testContext) {
            const missing = Path.join(testContext.temporaryDirectory(), 'no-such-directory');
            const expected: ProgramResultType = {
                outcome: 'Failure',
                failure: 'DirectoryNotFound',
                message: `cannot run ${Process.runtimePath()} in ${missing}: no such directory`,
                command: Process.runtimePath(),
                code: 'ENOENT',
                exitCode: undefined,
                signal: undefined,
                processIdentifier: undefined,
                standardOutput: '',
                standardError: '',
            };
            Assert.equal(Program.run(Process.runtimePath(), ['--eval', '0'], { directory: missing }), expected);
            Assert.equal(
                await Program.runAsynchronously(Process.runtimePath(), ['--eval', '0'], { directory: missing }),
                expected,
            );
        },
    );

    Test.case('answers DirectoryNotFound when the directory to run in is a file', function(testContext) {
        const file = Path.join(testContext.temporaryDirectory(), 'a-file');
        Assert.succeeded(File.write(file, 'not a directory'));
        const result = Program.run(Process.runtimePath(), ['--eval', '0'], { directory: file });
        Assert.failed(result, { message: `cannot run ${Process.runtimePath()} in ${file}: no such directory` });
        Assert.equal(result.failure, 'DirectoryNotFound');
    });

    Test.case('passes each argument to the program as it is, never through a shell', function() {
        const result = Program.run(Process.runtimePath(), [
            '--eval',
            'process.stdout.write(JSON.stringify(process.argv.slice(1)));',
            '$HOME; echo no',
            "'quoted'",
        ]);
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, encodeJson(['$HOME; echo no', "'quoted'"]));
    });
});

Test.group('Program.runAsynchronously, stopping', function() {
    Test.case('answers Stopped when the caller stops it', async function(testContext) {
        const stop = new AbortController();
        const running = Program.runAsynchronously(
            Process.runtimePath(),
            ['--eval', `process.stdout.write('up'); ${WaitingScript}`],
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
        Clock.schedule(function() {
            stop.abort();
        }, 200);
        const result = await running;
        Assert.failed(result, { message: `${Process.runtimePath()} was stopped` });
        Assert.equal(result.failure, 'Stopped');
        Assert.equal(result.signal, 'SIGTERM');
    });

    Test.case(
        'insists with SIGKILL when the program is still running after insistAfterMilliseconds',
        async function(testContext) {
            const marker = Path.join(testContext.temporaryDirectory(), 'listening');
            const stop = new AbortController();
            const running = Program.runAsynchronously(Process.runtimePath(), ['--eval', unyieldingScript(marker)], {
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
            Assert.failed(result, { message: `${Process.runtimePath()} was stopped` });
            Assert.equal(result.failure, 'Stopped');
            Assert.equal(result.signal, 'SIGKILL');
        },
    );
});

Test.group('Program.runForBytes and Program.runForBytesAsynchronously', function() {
    Test.case('answers standard output as the bytes the program wrote, and standard error as text', async function() {
        const expected = Shape.exactly({
            outcome: 'Success',
            exitCode: 0,
            processIdentifier: anyProcessIdentifier,
            standardOutput: WrittenBytes,
            standardError: 'said',
        });
        Assert.has(Program.runForBytes(Process.runtimePath(), ['--eval', BytesScript]), expected);
        Assert.has(await Program.runForBytesAsynchronously(Process.runtimePath(), ['--eval', BytesScript]), expected);
    });

    Test.case('answers a failure with the bytes written before it', async function() {
        const failing = `${BytesScript} process.exit(4);`;
        for(const result of [
            Program.runForBytes(Process.runtimePath(), ['--eval', failing]),
            await Program.runForBytesAsynchronously(Process.runtimePath(), ['--eval', failing]),
        ]) {
            Assert.failed(result, { message: `${Process.runtimePath()} exited with code 4: said` });
            Assert.equal(result.standardOutput, WrittenBytes);
        }
    });

    Test.case('answers empty bytes for a stream it did not capture', function() {
        const result = Program.runForBytes(Process.runtimePath(), ['--eval', BytesScript], {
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

// A script that says what its standard input is: a regular file, a socket or a pipe.
const standardInputKindScript =
    "const status = process.getBuiltinModule('node:fs').fstatSync(0);" +
    " process.stdout.write(status.isFile() ? 'File' : status.isSocket() ? 'Socket' : status.isFIFO() ? 'Pipe' : 'Other');";

// The names this process gives the files run hands a large input through, which none should outlive.
function leftInputFiles(): string[] {
    const temporary = Machine.temporaryDirectory();
    Assert.succeeded(temporary);
    const listed = Directory.list(temporary.path);
    Assert.succeeded(listed);
    return listed.entries
        .map(function(entry) {
            return entry.name;
        })
        .filter(function(name) {
            return name.startsWith(`program-input-${String(process.pid)}-`);
        });
}

Test.group('Program.run, handing its input', function() {
    // Each run is bounded, so a program left waiting for the end of its input fails the case rather than holding it.
    Test.table(
        'hands an input of one socket buffer through a pipe, and a larger one as a file',
        [
            { name: '64 KiB', size: 64 * 1024, kinds: ['Socket', 'Pipe'] },
            { name: 'one byte past 64 KiB', size: 64 * 1024 + 1, kinds: ['File'] },
        ],
        function(testContext, row) {
            const result = Program.run(Process.runtimePath(), ['--eval', standardInputKindScript], {
                input: { text: 'x'.repeat(row.size) },
                timeoutInMilliseconds: 30_000,
            });
            Assert.succeeded(result);
            Assert.oneOf(result.standardOutput, row.kinds);
        },
    );

    Test.case('hands a large input to the program byte for byte, and leaves no file behind', function() {
        const input = new Uint8Array(2 * 1024 * 1024 + 3).map(function(_, index) {
            return index % 256;
        });
        const result = Program.runForBytes(Process.runtimePath(), ['--eval', 'process.stdin.pipe(process.stdout);'], {
            input: { bytes: input },
            maximumOutputBytes: Number.POSITIVE_INFINITY,
            timeoutInMilliseconds: 30_000,
        });
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, input);
        Assert.equal(leftInputFiles(), []);
    });

    Test.case(
        'answers FileNotOpened, and starts nothing, when the file for a large input cannot be written',
        function(testContext) {
            const missing = Path.join(testContext.temporaryDirectory(), 'missing');
            testContext.setEnvironmentVariable('TMPDIR', missing);
            const result = Program.run(Process.runtimePath(), ['--eval', "process.stdout.write('ran');"], {
                input: { text: 'x'.repeat(64 * 1024 + 1) },
                timeoutInMilliseconds: 30_000,
            });
            Assert.failed(result);
            Assert.equal(result.failure, 'FileNotOpened');
            Assert.equal(result.processIdentifier, undefined);
            Assert.equal(result.standardOutput, '');
            Assert.startsWith(result.message, `cannot run ${Process.runtimePath()}: `);
            Assert.contains(result.message, missing);
        },
    );
});

Test.group('Program, writing output to a file', function() {
    Test.table('writes a stream to its file, emptying the file first', runners, async function(testContext, runner) {
        const log = Path.join(testContext.temporaryDirectory(), 'out.log');
        Assert.succeeded(File.write(log, 'what was there before\n'));
        const result = await runner.runScript("process.stdout.write('written\\n');", { standardOutput: { file: log } });
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, '');
        Assert.equal(fileText(log), 'written\n');
    });

    Test.table('adds to the end of its file with append', runners, async function(testContext, runner) {
        const log = Path.join(testContext.temporaryDirectory(), 'error.log');
        Assert.succeeded(File.write(log, 'before\n'));
        const result = await runner.runScript("process.stderr.write('after\\n');", {
            standardError: { file: log, append: true },
        });
        Assert.succeeded(result);
        Assert.equal(fileText(log), 'before\nafter\n');
    });

    Test.table(
        'keeps borrowed descriptors open and writes to the opened file after a rename',
        runners,
        async function(testContext, runner) {
            const directory = testContext.temporaryDirectory();
            const input = Path.join(directory, 'input');
            const output = Path.join(directory, 'output');
            const moved = Path.join(directory, 'moved');
            Assert.succeeded(File.write(input, 'hello'));
            const source = FileDescriptor.open(input, { access: 'Read' });
            Assert.succeeded(source);
            try {
                const destination = FileDescriptor.open(output, { access: 'CreateExclusive' });
                Assert.succeeded(destination);
                try {
                    Assert.succeeded(File.move(output, moved));
                    Assert.succeeded(File.write(output, 'different file'));
                    const result = await runner.runScript(
                        "const fs = require('node:fs'); fs.writeSync(1, fs.readFileSync(0)); fs.writeSync(2, '!');",
                        {
                            input: { descriptor: source.descriptor },
                            standardOutput: { descriptor: destination.descriptor },
                            standardError: { descriptor: destination.descriptor },
                        },
                    );
                    Assert.succeeded(result);
                    Assert.succeeded(FileDescriptor.write(destination.descriptor, '?'));
                    Assert.equal(fileText(moved), 'hello!?');
                    Assert.equal(fileText(output), 'different file');
                }
                finally {
                    Assert.succeeded(FileDescriptor.close(destination.descriptor));
                }
            }
            finally {
                Assert.succeeded(FileDescriptor.close(source.descriptor));
            }
        },
    );

    Test.table(
        'writes both streams to one file through one opening, neither emptying the other',
        runners,
        async function(testContext, runner) {
            const log = Path.join(testContext.temporaryDirectory(), 'both.log');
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
            const log = Path.join(testContext.temporaryDirectory(), 'no-such-directory', 'out.log');
            const result = await runner.runScript("process.stdout.write('never');", { standardOutput: { file: log } });
            Assert.failed(result, {
                message: `cannot run ${Process.runtimePath()}: cannot write ${log}: no such file`,
            });
            Assert.equal(result.failure, 'FileNotOpened');
            Assert.equal(result.code, 'ENOENT');
            Assert.equal(result.processIdentifier, undefined);
        },
    );

    Test.case(
        'throws a TypeError for one file given to both streams, once to append and once to empty',
        function(testContext) {
            const log = Path.join(testContext.temporaryDirectory(), 'both.log');
            Assert.throws(
                function() {
                    return Program.run(Process.runtimePath(), ['--eval', '0'], {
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
                return Program.run(Process.runtimePath(), ['--eval', '0'], row.options);
            },
            { name: 'RangeError' },
        );
        await Assert.rejects(Program.runAsynchronously(Process.runtimePath(), ['--eval', '0'], row.options), {
            name: 'RangeError',
        });
    });

    Test.case('throws a TypeError for insistAfterMilliseconds given to a run that blocks', function() {
        for(const run of [Program.run, Program.runForBytes]) {
            Assert.throws(
                function() {
                    return run(Process.runtimePath(), ['--eval', '0'], { stopping: { insistAfterMilliseconds: 100 } });
                },
                { name: 'TypeError' },
            );
        }
    });
});

Test.case('an asynchronous run keeps output a grandchild writes after the child exits', async function() {
    const grandchild = 'setTimeout(() => process.stdout.write("late\\n"), 200)';
    const child = [
        `require('node:child_process').spawn(process.execPath, ['-e', ${encodeJson(grandchild)}], { stdio: ['ignore', 'inherit', 'ignore'] }).unref();`,
        'process.stdout.write("early\\n");',
    ].join('\n');
    const result = await Program.runAsynchronously(Process.runtimePath(), ['--eval', child], {
        outputCloseTimeoutInMilliseconds: 5000,
    });
    Assert.succeeded(result);
    Assert.equal(result.standardOutput, 'early\nlate\n');
});

Test.group('Program.findOnPath', function() {
    // Lays out two directories for a path, each with a program by the name and a file by the name that can't be run.
    function layPrograms(root: string): { readonly first: string; readonly second: string } {
        const first = Path.join(root, 'first');
        const second = Path.join(root, 'second');
        Assert.succeeded(File.write(Path.join(first, 'plain'), 'not a program\n', { createDirectories: true }));
        Assert.succeeded(
            File.write(Path.join(second, 'plain'), '#!/bin/sh\n', { createDirectories: true, permissions: 0o755 }),
        );
        Assert.succeeded(
            File.write(Path.join(first, 'tool'), '#!/bin/sh\n', { createDirectories: true, permissions: 0o755 }),
        );
        Assert.succeeded(
            File.write(Path.join(second, 'tool'), '#!/bin/sh\n', { createDirectories: true, permissions: 0o755 }),
        );
        return { first, second };
    }

    Test.case('answers the first directory on the path that holds a program by the name', function(testContext) {
        const laid = layPrograms(testContext.temporaryDirectory());

        Assert.equal(
            Program.findOnPath('tool', `${laid.first}${Path.listSeparator}${laid.second}`),
            Path.join(laid.first, 'tool'),
        );
    });

    Test.case('passes over a file by the name that this user may not run', function(testContext) {
        const laid = layPrograms(testContext.temporaryDirectory());

        Assert.equal(
            Program.findOnPath('plain', `${laid.first}${Path.listSeparator}${laid.second}`),
            Path.join(laid.second, 'plain'),
        );
    });

    Test.case('takes a name holding a separator as the path it is', function(testContext) {
        const laid = layPrograms(testContext.temporaryDirectory());

        Assert.equal(Program.findOnPath(Path.join(laid.second, 'tool'), ''), Path.join(laid.second, 'tool'));
        Assert.equal(Program.findOnPath(Path.join(laid.first, 'plain'), laid.second), undefined);
    });

    Test.case(
        'answers undefined for a name on no directory of the path, an empty path, or none',
        function(testContext) {
            const laid = layPrograms(testContext.temporaryDirectory());

            Assert.equal(Program.findOnPath('missing', `${laid.first}${Path.listSeparator}${laid.second}`), undefined);
            Assert.equal(Program.findOnPath('tool', ''), undefined);
            Assert.equal(Program.findOnPath('tool', undefined), undefined);
        },
    );

    Test.case('reads a relative directory of the path from the working directory', function(testContext) {
        const laid = layPrograms(testContext.temporaryDirectory());

        Assert.equal(
            Program.findOnPath('tool', Path.relative(laid.first, Process.workingDirectory())),
            Path.join(laid.first, 'tool'),
        );
    });
});

// Waits on the machine's own clock, whatever clock is in effect, until the condition holds, failing past ten seconds.
async function waitOnMachineClockUntil(condition: () => boolean, what: string): Promise<void> {
    for(let waited = 0; waited < 10_000; waited += 10) {
        if(condition()) {
            return;
        }
        await delay(10, ClockNativeAdapter);
    }
    Assert.fail(`${what} never came within ten seconds`);
}

Test.group('runWithProgram', function() {
    Test.case(
        '`Program` goes to the Program the work was handed, which records what it would run',
        async function(testContext) {
            const program = testContext.fakeOf<ProgramAdapterInterface>('Program', {
                runBlocking: function(specification) {
                    return scriptedBlockingRun({
                        processIdentifier: 7,
                        standardOutput: `${specification.command} ${specification.commandArguments.join(' ')}\n`,
                    });
                },
            });

            const ran = await runWithProgram(program, async function() {
                await Promise.resolve();
                return Program.run('git', ['status'], { directory: '/stand-in' });
            });

            Assert.equal(ran, {
                outcome: 'Success',
                exitCode: 0,
                processIdentifier: 7,
                standardOutput: 'git status\n',
                standardError: '',
            });
            Assert.has(program.calls.runBlocking, [
                [{ command: 'git', commandArguments: ['status'], directory: '/stand-in' }],
            ]);
            Assert.equal(currentProgram(), ProgramNativeAdapter);
        },
    );
});

Test.group('Program, timing its deadlines on the clock in effect', function() {
    Test.case(
        "runAsynchronously's deadline passes only as the case's clock moves",
        { manualClock: true },
        async function(testContext) {
            let settled = false;
            const running = Program.runAsynchronously(Process.runtimePath(), ['--eval', WaitingScript], {
                timeoutInMilliseconds: 50,
            });
            void running.then(function() {
                settled = true;
            });

            await waitOnMachineClockUntil(function() {
                return testContext.clock.pendingCount() > 0;
            }, 'the deadline');
            await delay(300, ClockNativeAdapter);
            Assert.false(settled);
            testContext.clock.advance(50);
            const result = await running;

            Assert.failed(result);
            Assert.equal(result.failure, 'TimedOut');
            Assert.equal(result.signal, 'SIGTERM');
        },
    );

    Test.case(
        "a started child's deadline passes only as the case's clock moves",
        { manualClock: true },
        async function(testContext) {
            const started = await Program.startChild(Process.runtimePath(), ['--eval', WaitingScript], {
                standardOutput: 'Ignore',
                timeoutInMilliseconds: 50,
            });
            Assert.succeeded(started);
            testContext.afterTest(function() {
                started.child.stop('SIGKILL');
            });

            await delay(300, ClockNativeAdapter);
            Assert.true(Process.isRunning(started.child.processIdentifier));
            testContext.clock.advance(50);
            const ended = await started.child.ended;

            Assert.failed(ended);
            Assert.equal(ended.failure, 'TimedOut');
        },
    );
});
