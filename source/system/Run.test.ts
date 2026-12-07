// Dependencies - Node
import * as NodeOperatingSystem from 'node:os';
import * as NodePath from 'node:path';

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Run } from '@nexus/source/system/Run';
import { Test } from '@nexus/source/testing/Test';

/*
 * These run real children, each a Node process started with `-e`, because what the layer promises
 * (which variables a child sees, what it reads, which process a stop reaches) is only true of a
 * real process. Nothing here reaches past this machine.
 */
const temporaryDirectory = requireSuccessOutcome(
    Directory.createTemporary(NodePath.join(NodeOperatingSystem.tmpdir(), 'run-')),
).path;

Test.afterAll(function() {
    Assert.succeeded(Directory.remove(temporaryDirectory));
});

// Collects what a child writes on its two streams.
function collectOutput(): {
    output: Run.ChildOutputInterface;
    standardOutput: () => string;
    standardError: () => string;
} {
    const standardOutputChunks: Uint8Array[] = [];
    const standardErrorChunks: Uint8Array[] = [];
    return {
        output: {
            standardOutput: function(bytes) {
                standardOutputChunks.push(bytes);
            },
            standardError: function(bytes) {
                standardErrorChunks.push(bytes);
            },
        },
        standardOutput: function() {
            return standardOutputChunks
                .map(function(chunk) {
                    return bytesToUtf8(chunk);
                })
                .join('');
        },
        standardError: function() {
            return standardErrorChunks
                .map(function(chunk) {
                    return bytesToUtf8(chunk);
                })
                .join('');
        },
    };
}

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
        `    if(NodeFileSystem.existsSync(${JSON.stringify(goPath)})) {`,
        `        NodeFileSystem.writeFileSync(${JSON.stringify(`${answerPath}.writing`)}, 'alive');`,
        `        NodeFileSystem.renameSync(${JSON.stringify(`${answerPath}.writing`)}, ${JSON.stringify(answerPath)});`,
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
    held: Run.OutputStreamType = 'stdout',
): string {
    const stdio = held === 'stdout' ? ['ignore', 'inherit', 'ignore'] : ['ignore', 'ignore', 'inherit'];
    return [
        `const NodeChildProcess = require('node:child_process');`,
        `NodeChildProcess.spawn(process.execPath, ['-e', ${JSON.stringify(grandchildSource(goPath, answerPath))}], { stdio: ${JSON.stringify(stdio)} }).unref();`,
        `process.stdout.write('started\\n');`,
        rest,
    ].join('\n');
}

Test.case("a child sees exactly the variables it is handed, and none of this process's own", async function() {
    process.env.RUN_TEST_PARENT_ONLY = 'parent';
    try {
        const collected = collectOutput();
        const end = await Run.runChild(
            process.execPath,
            [
                '-e',
                'process.stdout.write(String(process.env.RUN_TEST_GIVEN) + "," + String(process.env.RUN_TEST_PARENT_ONLY))',
            ],
            {
                environment: { RUN_TEST_GIVEN: 'given' },
                standardInput: new Uint8Array(0),
                output: collected.output,
                heldOutputBoundMilliseconds: 1000,
            },
        );
        Assert.equal(end.code, 0);
        Assert.equal(collected.standardOutput(), 'given,undefined');
    }
    finally {
        delete process.env.RUN_TEST_PARENT_ONLY;
    }
});

Test.case('a child reads the bytes it is handed, then the end of its input', async function() {
    const collected = collectOutput();
    const end = await Run.runChild(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], {
        environment: {},
        standardInput: utf8ToBytes('handed in\n'),
        output: collected.output,
        heldOutputBoundMilliseconds: 1000,
    });
    Assert.equal(end.code, 0);
    Assert.equal(collected.standardOutput(), 'handed in\n');
});

Test.case("empty input ends at once, so a child reading it never waits on this process's own", async function() {
    const collected = collectOutput();
    const end = await Run.runChild(
        process.execPath,
        ['-e', 'process.stdin.resume(); process.stdin.on("end", () => process.stdout.write("ended"))'],
        {
            environment: {},
            standardInput: new Uint8Array(0),
            output: collected.output,
            heldOutputBoundMilliseconds: 1000,
        },
    );
    Assert.equal(end.code, 0);
    Assert.equal(collected.standardOutput(), 'ended');
});

Test.case('a failing exit is answered with its code and its words, never thrown', async function() {
    const collected = collectOutput();
    const end = await Run.runChild(process.execPath, ['-e', 'process.stderr.write("broke"); process.exit(3)'], {
        environment: {},
        directory: temporaryDirectory,
        standardInput: new Uint8Array(0),
        output: collected.output,
        heldOutputBoundMilliseconds: 1000,
    });
    Assert.equal(end, { code: 3, signal: null, heldOutput: false });
    Assert.equal(collected.standardError(), 'broke');
});

Test.case('a program that cannot be started rejects', async function() {
    const error = await Assert.rejects(
        Run.runChild(NodePath.join(temporaryDirectory, 'no-such-program'), [], {
            environment: {},
            standardInput: new Uint8Array(0),
            output: collectOutput().output,
            heldOutputBoundMilliseconds: 1000,
        }),
    );
    Assert.true(isErrorNumberException(error));
    Assert.equal(error.code, 'ENOENT');
});

Test.case(
    'a stop sends its signal to the child, which a child trapping the polite one cannot ignore',
    async function() {
        const stop = new AbortController();
        const collected = collectOutput();
        const child = Run.startChild(
            process.execPath,
            [
                '-e',
                `process.on("SIGTERM", () => {}); process.stdout.write("ready\\n"); setTimeout(() => {}, ${lifetimeMilliseconds})`,
            ],
            {
                environment: {},
                standardInput: new Uint8Array(0),
                output: collected.output,
                stop: stop.signal,
                stopSignal: 'SIGKILL',
            },
        );
        while(!collected.standardOutput().includes('ready')) {
            await delay(10);
        }
        stop.abort();
        Assert.equal(await child.exited, { code: null, signal: 'SIGKILL' });
    },
);

Test.case('a stop reaches only the child its spawn returned, never the grandchild it started', async function() {
    const goPath = NodePath.join(temporaryDirectory, 'stop-go');
    const answerPath = NodePath.join(temporaryDirectory, 'stop-answer');
    const stop = new AbortController();
    const collected = collectOutput();
    const child = Run.startChild(
        process.execPath,
        ['-e', childStartingGrandchild(goPath, answerPath, `setTimeout(() => {}, ${lifetimeMilliseconds});`)],
        {
            environment: {},
            standardInput: new Uint8Array(0),
            output: collected.output,
            stop: stop.signal,
            stopSignal: 'SIGKILL',
        },
    );
    while(!collected.standardOutput().includes('started')) {
        await delay(10);
    }
    stop.abort();
    Assert.equal(await child.exited, { code: null, signal: 'SIGKILL' });

    // The grandchild still holds the output open, and answers once asked: the stop never reached it.
    Assert.succeeded(File.write(goPath, 'go'));
    Assert.equal(await waitForFile(answerPath), 'alive');
    await child.outputEnded;
});

Test.case('output a grandchild holds open past the bound is let go and said', async function() {
    const goPath = NodePath.join(temporaryDirectory, 'held-go');
    const answerPath = NodePath.join(temporaryDirectory, 'held-answer');
    const collected = collectOutput();
    const startedAt = Date.now();
    const end = await Run.runChild(process.execPath, ['-e', childStartingGrandchild(goPath, answerPath, '')], {
        environment: {},
        standardInput: new Uint8Array(0),
        output: collected.output,
        heldOutputBoundMilliseconds: 300,
    });
    Assert.equal(end, { code: 0, signal: null, heldOutput: true });
    Assert.equal(collected.standardOutput(), 'started\n');
    Assert.true(Date.now() - startedAt < 5000);

    // Let the grandchild end on its own.
    Assert.succeeded(File.write(goPath, 'go'));
    Assert.equal(await waitForFile(answerPath), 'alive');
});

Test.case('standard error a grandchild holds open past the bound is let go too', async function() {
    const goPath = NodePath.join(temporaryDirectory, 'held-error-go');
    const answerPath = NodePath.join(temporaryDirectory, 'held-error-answer');
    const collected = collectOutput();
    const startedAt = Date.now();
    const end = await Run.runChild(
        process.execPath,
        ['-e', childStartingGrandchild(goPath, answerPath, '', 'stderr')],
        {
            environment: {},
            standardInput: new Uint8Array(0),
            output: collected.output,
            heldOutputBoundMilliseconds: 300,
        },
    );
    Assert.equal(end, { code: 0, signal: null, heldOutput: true });
    Assert.equal(collected.standardOutput(), 'started\n');
    Assert.true(Date.now() - startedAt < 5000);

    // Let the grandchild end on its own.
    Assert.succeeded(File.write(goPath, 'go'));
    Assert.equal(await waitForFile(answerPath), 'alive');
});

Test.case('output that ends within the bound is all read, and nothing is said held', async function() {
    const collected = collectOutput();
    const end = await Run.runChild(process.execPath, ['-e', 'process.stdout.write("a".repeat(1 << 20))'], {
        environment: {},
        standardInput: new Uint8Array(0),
        output: collected.output,
        heldOutputBoundMilliseconds: 5000,
    });
    Assert.equal(end, { code: 0, signal: null, heldOutput: false });
    Assert.count(collected.standardOutput(), 1 << 20);
});

Test.case(
    'a run answers once its output ends, so words a grandchild writes after the child exits are kept',
    async function() {
        const collected = collectOutput();
        const grandchild = 'setTimeout(() => process.stdout.write("late\\n"), 200)';
        const child = [
            `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], { stdio: ['ignore', 'inherit', 'ignore'] }).unref();`,
            `process.stdout.write('early\\n');`,
        ].join('\n');
        const end = await Run.runChild(process.execPath, ['-e', child], {
            environment: {},
            standardInput: new Uint8Array(0),
            output: collected.output,
            heldOutputBoundMilliseconds: 5000,
        });
        Assert.equal(end, { code: 0, signal: null, heldOutput: false });
        Assert.equal(collected.standardOutput(), 'early\nlate\n');
    },
);

Test.case('program captures what a child says, lines and the last unended one included', async function() {
    const lines: string[] = [];
    const output = await Run.program(process.execPath, ['-e', 'process.stdout.write("one\\ntwo\\nthree")'], {
        captureOutput: true,
        silent: true,
        onOutputLine: function(line) {
            lines.push(line);
            return false;
        },
    });
    Assert.equal(output, 'one\ntwo\nthree');
    // Wait a turn for the stream's close, which can follow the exit.
    await delay(50);
    Assert.equal(lines, ['one', 'two', 'three']);
});

Test.case('program throws on a failing exit, carrying what was captured', async function() {
    const error = await Assert.rejects(
        Run.program(process.execPath, ['-e', 'process.stdout.write("said"); process.exit(2)'], {
            captureOutput: true,
            silent: true,
        }),
    );
    Assert.instanceOf(error, Run.ProgramError);
    Assert.equal(error.code, 2);
    Assert.equal(error.output, 'said');
});

Test.case("program hands the child this process's variables when it is given none", async function() {
    process.env.RUN_TEST_INHERITED = 'inherited';
    try {
        const output = await Run.program(
            process.execPath,
            ['-e', 'process.stdout.write(process.env.RUN_TEST_INHERITED ?? "")'],
            {
                captureOutput: true,
                silent: true,
            },
        );
        Assert.equal(output, 'inherited');
    }
    finally {
        delete process.env.RUN_TEST_INHERITED;
    }
});
