// Dependencies - Node
import * as NodeChildProcess from 'node:child_process';

// Dependencies - Nexus
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { Directory } from '@nexus/source/file-system/Directory';
import { File } from '@nexus/source/file-system/File';
import { Path } from '@nexus/source/file-system/Path';
import { encodeJson } from '@nexus/source/serialization/Json';
import { Process } from '@nexus/source/system/Process';
import { blockStandardStreams } from '@nexus/source/system/StandardStreams';
import { Test } from '@nexus/source/testing/Test';
import { Clock } from '@nexus/source/time/Clock';

/*
 * The truncation is real only through a real pipe to a slow reader, so these run a child process.
 * The child writes 1 MiB to stdout and exits; this process reads the pipe, pausing 5 ms per chunk.
 * Measured on Node 24.14.1 on macOS: without blocking, 65,536 bytes arrive.
 *
 * The child inherits this process's exec arguments, so the TypeScript loader that runs this test
 * also runs the child, and the child imports the helper from its source file.
 */
const oneMebibyte = 1024 * 1024;
const temporaryDirectory = requireSuccessOutcome(Directory.createTemporary('standard-streams-')).path;
const helperPath = Path.join(import.meta.dirname, 'StandardStreams.ts');
const childPath = Path.join(temporaryDirectory, 'Child.ts');
requireSuccessOutcome(
    File.write(
        childPath,
        [
            `import { requireSuccessOutcome } from ${encodeJson(Path.join(import.meta.dirname, '../errors/Outcome.ts'))};`,
            `import { File } from ${encodeJson(Path.join(import.meta.dirname, '../file-system/File.ts'))};`,
            `import { blockStandardStreams } from ${encodeJson(helperPath)};`,
            `const [mode, markerPath] = process.argv.slice(2);`,
            `if(mode === 'blocking') blockStandardStreams();`,
            `process.stdout.write('x'.repeat(${oneMebibyte}));`,
            `process.exit(0);`,
            `requireSuccessOutcome(File.write(markerPath, 'code after the exit ran'));`,
        ].join('\n'),
    ),
);

Test.afterAll(function() {
    Assert.succeeded(Directory.remove(temporaryDirectory));
});

// Runs the child through a slow reader and answers the bytes that arrived and whether the marker exists.
function runChild(mode: 'blocking' | 'bare'): Promise<{ bytes: number; markerExists: boolean }> {
    const markerPath = Path.join(temporaryDirectory, `marker-${mode}.txt`);
    return new Promise(function(resolve, reject) {
        const child = NodeChildProcess.spawn(
            Process.runtimePath(),
            [...process.execArgv, childPath, mode, markerPath],
            {
                stdio: ['ignore', 'pipe', 'inherit'],
            },
        );
        child.on('error', reject);
        let bytes = 0;
        child.stdout.on('data', function(chunk: Uint8Array) {
            bytes += chunk.length;
            child.stdout.pause();
            Clock.schedule(function() {
                child.stdout.resume();
            }, 5);
        });
        child.on('close', function(code, signal) {
            if(code !== 0) {
                reject(new Error(`the stream fixture exited with ${code ?? signal}`));
                return;
            }
            resolve({ bytes, markerExists: File.exists(markerPath) });
        });
    });
}

Test.case(
    'with stdout blocking, every byte written before process.exit arrives, and nothing after it runs',
    async function() {
        const run = await runChild('blocking');
        Assert.equal(run.bytes, oneMebibyte);
        Assert.equal(run.markerExists, false);
    },
);

Test.case('without it, a slow reader receives only part of what was written', async function() {
    // The control: proves the test above can fail, and that the pipe is really asynchronous here.
    const run = await runChild('bare');
    Assert.true(run.bytes < oneMebibyte, `expected a truncated read, got all ${run.bytes} bytes`);
});

Test.case('a pipe handle without setBlocking warns once, however many times it is asked', function() {
    // A handle the helper reads as a pipe (by its constructor's name) that has no setBlocking.
    const pipeHandleWithoutSetBlocking = { constructor: { name: 'Pipe' } };
    const stream = Object.assign(Object.create(process.stdout) as NodeJS.WriteStream, {
        _handle: pipeHandleWithoutSetBlocking,
    });
    const warnings: string[] = [];
    function recordWarning(warning: Error): void {
        warnings.push(warning.message);
    }
    process.on('warning', recordWarning);
    blockStandardStreams([stream]);
    blockStandardStreams([stream]);
    // Warnings are delivered on the next tick, so the listener stays until they have arrived.
    return new Promise<void>(function(resolve) {
        setImmediate(function() {
            process.off('warning', recordWarning);
            Assert.count(warnings, 1);
            Assert.matches(warnings[0] ?? '', /no setBlocking on a Pipe handle/);
            resolve();
        });
    });
});
