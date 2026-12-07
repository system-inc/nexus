// Holds Program.run and Program.runAsync to the answer each gives for every way a program can end, with real children
// of this node started by its own path.

// Dependencies - Node
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Program, type ProgramResultType, type ProgramRunAsyncOptionsInterface } from '@nexus/source/system/Program';
import { Test } from '@nexus/source/testing/Test';

// A run of node evaluating the script, by either of Program's two calls, so each case holds both to one answer.
type RunScriptType = (script: string, options?: ProgramRunAsyncOptionsInterface) => Promise<ProgramResultType>;

const runners: readonly { readonly name: string; readonly runScript: RunScriptType }[] = [
    {
        name: 'Program.run',
        runScript: async function(script, options) {
            return Program.run(process.execPath, ['--eval', script], options);
        },
    },
    {
        name: 'Program.runAsync',
        runScript: async function(script, options) {
            return Program.runAsync(process.execPath, ['--eval', script], options);
        },
    },
];

Test.group('Program.run and Program.runAsync', function() {
    Test.table(
        'answers Success with what the program wrote to each stream',
        runners,
        async function(testContext, runner) {
            const result = await runner.runScript(
                "process.stdout.write('out \\u2713\\n'); process.stderr.write('err\\n');",
            );
            Assert.equal(result, { outcome: 'Success', standardOutput: 'out ✓\n', standardError: 'err\n' });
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
            Assert.equal(result, { outcome: 'Success', standardOutput: 'READ ME', standardError: '' });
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
        Assert.equal(result, { outcome: 'Success', standardOutput: 'kept', standardError: '' });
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
        Assert.equal(await Program.runAsync(missing, []), expected);
    });

    Test.case('answers NotPermitted for a file that is not executable, from both calls', async function(testContext) {
        const script = NodePath.join(testContext.temporaryDirectory(), 'not-executable');
        Assert.succeeded(File.write(script, '#!/bin/sh\necho no\n', { permissions: 0o644 }));
        const result = Program.run(script, []);
        Assert.failed(result, { message: `cannot run ${script}: permission denied` });
        Assert.equal(result.failure, 'NotPermitted');
        Assert.equal(result.code, 'EACCES');
        Assert.equal(await Program.runAsync(script, []), result);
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

Test.group('Program.runAsync, stopping', function() {
    Test.case('answers EndedBySignal when the caller stops it', async function() {
        const stop = new AbortController();
        const running = Program.runAsync(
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
