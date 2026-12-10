/*
 * Checks which file system work is in: the one runWithFileSystem handed it, through everything it awaits, the innermost
 * when runs nest, each run's own when runs go on at once, and the machine's own outside every run.
 */

// Dependencies - Node
import * as NodeAsyncHooks from 'node:async_hooks';

// Dependencies - Nexus
import { delay } from '@nexus/source/coordination/Delay';
import { Assert } from '@nexus/source/errors/Assert';
import { File } from '@nexus/source/file-system/File';
import { currentFileSystem, runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import { fileSystemMemoryAdapter } from '@nexus/source/file-system/FileSystemMemoryAdapter';
import { Path } from '@nexus/source/file-system/Path';
import { FileSystemNativeAdapter } from '@nexus/source/file-system/native/FileSystemNativeAdapter';
import { Test } from '@nexus/source/testing/Test';

// Runs work in the context the file loaded in, outside every case, so outside the seal the runner runs each case in.
const outsideEveryCase = NodeAsyncHooks.AsyncLocalStorage.snapshot();

Test.group('FileSystem', function() {
    Test.case("answers the machine's own outside every run", function() {
        outsideEveryCase(function() {
            Assert.same(currentFileSystem(), FileSystemNativeAdapter);
        });
    });

    Test.case('holds the file system it was handed through every await', async function() {
        const files = fileSystemMemoryAdapter();

        await runWithFileSystem(files, async function() {
            Assert.same(currentFileSystem(), files);
            await delay(1);
            Assert.same(currentFileSystem(), files);
            await new Promise(function(resolve) {
                setImmediate(resolve);
            });
            Assert.same(currentFileSystem(), files);
        });
    });

    Test.case('answers the innermost run when runs nest, and the outer one after', async function() {
        const outer = fileSystemMemoryAdapter();
        const inner = fileSystemMemoryAdapter();

        await runWithFileSystem(outer, async function() {
            await runWithFileSystem(inner, async function() {
                await delay(1);
                Assert.same(currentFileSystem(), inner);
            });
            Assert.same(currentFileSystem(), outer);
        });
    });

    Test.case('keeps each of two runs going on at once to its own', async function() {
        const first = fileSystemMemoryAdapter({ '/name.txt': 'first' });
        const second = fileSystemMemoryAdapter({ '/name.txt': 'second' });
        // Each reads after a turn of the event loop, so the two interleave.
        const nameAfterATurn = async function(): Promise<unknown> {
            await delay(1);
            return File.readText('/name.txt');
        };

        const names = await Promise.all([
            runWithFileSystem(first, nameAfterATurn),
            runWithFileSystem(second, nameAfterATurn),
        ]);

        Assert.equal(names, [
            { outcome: 'Success', text: 'first' },
            { outcome: 'Success', text: 'second' },
        ]);
    });

    Test.case('lets a case run its work in memory, leaving its own directory untouched', function(testContext) {
        const directory = testContext.temporaryDirectory();
        const path = Path.join(directory, 'Made in memory.txt');

        const read = runWithFileSystem(fileSystemMemoryAdapter(), function() {
            Assert.succeeded(File.write(path, 'text', { createDirectories: true }));
            return File.readText(path);
        });

        Assert.equal(read, { outcome: 'Success', text: 'text' });
        Assert.true(File.missing(path));
    });
});
