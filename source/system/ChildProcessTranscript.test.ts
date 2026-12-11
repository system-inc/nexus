// Live child output, including terminal printing, merged bytes, and the snapshot at exit.

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { Program } from '@nexus/source/system/Program';
import { waitUntil } from '@nexus/source/system/tests/ProgramTestFixtures';
import { Test } from '@nexus/source/testing/Test';

// The module the parent a case starts preloads to enter Node's environment as it starts, as every program does.
const enterNodeEnvironment = Path.join(import.meta.dirname, '..', 'environment', 'EnterNodeEnvironment.ts');

Test.group('Program.runWithLiveOutput', function() {
    Test.case('captures each complete line, the final unterminated line, and the original text', async function() {
        const lines: string[] = [];
        const result = await Program.runWithLiveOutput(
            Process.runtimePath(),
            ['--eval', 'process.stdout.write("one\\ntwo\\nthree")'],
            {
                silent: true,
                onOutputLine: function(line, stream) {
                    lines.push(`${stream} ${line}`);
                    return false;
                },
            },
        );
        Assert.succeeded(result);
        Assert.equal(result.combinedOutput, 'one\ntwo\nthree');
        await waitUntil(() => lines.length === 3, 'the final unterminated line');
        Assert.equal(lines, ['stdout one', 'stdout two', 'stdout three']);
    });

    Test.case('answers an unsuccessful exit with captured output', async function() {
        const result = await Program.runWithLiveOutput(
            Process.runtimePath(),
            ['--eval', 'process.stderr.write("said"); process.exitCode = 2'],
            { silent: true },
        );
        Assert.failed(result);
        Assert.equal(result.failure, 'ExitedWithCode');
        Assert.equal(result.exitCode, 2);
        Assert.equal(result.combinedOutput, 'said');
    });

    Test.case('inherits the environment when no environment is supplied', async function(testContext) {
        testContext.setEnvironmentVariable('PROGRAM_LIVE_INHERITED', 'inherited');
        const result = await Program.runWithLiveOutput(
            Process.runtimePath(),
            ['--eval', 'process.stdout.write(process.env.PROGRAM_LIVE_INHERITED ?? "")'],
            { silent: true },
        );
        Assert.succeeded(result);
        Assert.equal(result.combinedOutput, 'inherited');
    });
});

Test.case('live output decodes split UTF-8 per stream and merges text in delivery order', async function(testContext) {
    const directory = testContext.temporaryDirectory();
    // Acknowledgements from the line observer keep the writes in separate chunks and establish their order across pipes.
    const script = [
        "const fs = require('node:fs'), { setTimeout: sleep } = require('node:timers/promises');",
        'const wait = async (name) => { while(!fs.existsSync(name)) await sleep(5); };',
        'setTimeout(() => process.exit(3), 10_000).unref();',
        '(async () => {',
        'process.stdout.write(Uint8Array.of(111, 110, 101, 10, 240, 159));',
        "await wait('first');",
        "process.stderr.write('middle\\n');",
        "await wait('second');",
        // The last two smile bytes, then an interior byte order mark (BOM). The final line ends only when the stream closes.
        'process.stdout.write(Uint8Array.of(152, 128, 239, 187, 191, 10, 116, 97, 105, 108));',
        "await wait('third');",
        '})();',
    ].join('\n');
    const lines: string[] = [];
    const acknowledgements = ['first', 'second', 'third'];
    const result = await Program.runWithLiveOutput(Process.runtimePath(), ['--eval', script], {
        directory,
        silent: true,
        onOutputLine: function(line, stream) {
            const marker = acknowledgements[lines.length];
            lines.push(`${stream} ${line}`);
            if(marker !== undefined) Assert.succeeded(File.write(Path.join(directory, marker), 'read'));
            return false;
        },
    });
    Assert.succeeded(result);
    Assert.equal(result.combinedOutput, 'one\nmiddle\n😀\uFEFF\ntail');
    Assert.equal(result.standardOutput, 'one\n😀\uFEFF\ntail');
    Assert.equal(result.standardError, 'middle\n');
    await waitUntil(() => lines.length === 4, 'the unterminated line on close');
    Assert.equal(lines, ['stdout one', 'stderr middle', 'stdout 😀\uFEFF', 'stdout tail']);
});

/*
 * A child that writes to its two streams in turn, with no observer answering it, is heard in the order it wrote: each
 * piece reaches the transcript before the next is written, so the merged text keeps the child's own order across pipes.
 */
Test.case('merges writes to both streams in the order the child made them, unacknowledged', async function() {
    const script = [
        "const { setTimeout: sleep } = require('node:timers/promises');",
        '(async () => {',
        "for(const [stream, text] of [['stdout', 'one\\n'], ['stderr', 'two\\n'], ['stdout', 'three\\n'], ['stderr', 'four\\n'], ['stderr', 'five\\n'], ['stdout', 'six\\n']]) {",
        '    process[stream].write(text);',
        '    await sleep(100);',
        '}',
        '})();',
    ].join('\n');
    const lines: string[] = [];
    const result = await Program.runWithLiveOutput(Process.runtimePath(), ['--eval', script], {
        silent: true,
        onOutputLine: function(line, stream) {
            lines.push(`${stream} ${line}`);
            return false;
        },
    });
    Assert.succeeded(result);
    Assert.equal(result.combinedOutput, 'one\ntwo\nthree\nfour\nfive\nsix\n');
    Assert.equal(result.standardOutput, 'one\nthree\nsix\n');
    Assert.equal(result.standardError, 'two\nfour\nfive\n');
    Assert.equal(lines, ['stdout one', 'stderr two', 'stdout three', 'stderr four', 'stderr five', 'stdout six']);
});

Test.table(
    'prints the lines selected by the observer and every line on a verbose run',
    [
        { name: 'a silent run', silent: true, output: 'show one\nshow last\n', error: '' },
        { name: 'a verbose run', silent: false, output: 'show one\nquiet\nshow last\n', error: 'quiet error\n' },
    ],
    async function(testContext, row) {
        // Have an independent parent capture the terminal output so a test need not patch this process's streams.
        const programPath = Path.join(import.meta.dirname, 'Program.ts');
        const child = 'process.stdout.write("show one\\nquiet\\nshow last"); process.stderr.write("quiet error\\n");';
        const parent = [
            `import { Program } from ${encodeJson(programPath)};`,
            `const result = await Program.runWithLiveOutput(process.execPath, ['--eval', ${encodeJson(child)}], {`,
            `    silent: ${String(row.silent)},`,
            '    onOutputLine: (line) => line.startsWith("show"),',
            '});',
            'if(result.outcome === "Failure") process.exitCode = 1;',
        ].join('\n');
        const result = await Program.runAsynchronously(
            Process.runtimePath(),
            ['--import', 'tsx', '--import', enterNodeEnvironment, '--input-type=module', '--eval', parent],
            {
                environmentChanges: { FORCE_COLOR: undefined },
            },
        );
        Assert.succeeded(result);
        Assert.equal(result.standardOutput, row.output);
        Assert.equal(result.standardError, row.error);
    },
);

Test.case(
    'a live run returns its exit snapshot while a descendant can still report later lines',
    async function(testContext) {
        const directory = testContext.temporaryDirectory();
        const release = Path.join(directory, 'continue');
        const grandchild = [
            "const fs = require('node:fs');",
            `const checking = setInterval(() => { if(fs.existsSync(${encodeJson(release)})) { clearInterval(checking); process.stdout.write('late\\n'); } }, 5);`,
            'setTimeout(() => process.exit(3), 5000).unref();',
        ].join('\n');
        const child = [
            `require('node:child_process').spawn(process.execPath, ['--eval', ${encodeJson(grandchild)}], { stdio: ['ignore', 'inherit', 'ignore'] }).unref();`,
            "process.stdout.write('early\\n');",
        ].join('\n');
        const lines: string[] = [];
        const result = await Program.runWithLiveOutput(Process.runtimePath(), ['--eval', child], {
            silent: true,
            onOutputLine: function(line) {
                lines.push(line);
                return false;
            },
        });
        Assert.succeeded(result);
        Assert.equal(result.combinedOutput, 'early\n');
        Assert.succeeded(File.write(release, 'continue'));
        await waitUntil(() => lines.length === 2, 'the descendant line after its parent exited');
        Assert.equal(lines, ['early', 'late']);
        Assert.equal(result.combinedOutput, 'early\n');
    },
);
