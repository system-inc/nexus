// Holds the faulty file system to failing as a disk fails, in the house's result shape, and to losing on a crash exactly
// what was never flushed.

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { requireSuccessOutcome } from '@nexus/source/errors/Outcome';
import { FileStream } from '@nexus/source/file-system/FileStream';
import { runWithFileSystem } from '@nexus/source/file-system/FileSystem';
import type { FileSystemFaultyAdapterInterface } from '@nexus/source/file-system/FileSystemFaultyAdapter';
import { fileSystemFaultyAdapter } from '@nexus/source/file-system/FileSystemFaultyAdapter';
import { fileSystemMemoryAdapter } from '@nexus/source/file-system/FileSystemMemoryAdapter';
import type { SimulationFaultRatesType } from '@nexus/source/testing/SimulationFaults';
import { SimulationFaults } from '@nexus/source/testing/SimulationFaults';
import { SimulationTrace } from '@nexus/source/testing/SimulationTrace';
import { Test } from '@nexus/source/testing/Test';

const documentPath = '/data/document.txt';

// A faulty file system under seed, at rates, holding the document as its disk started, flushed.
function faultyFileSystem(seed: number, rates: SimulationFaultRatesType = {}): FileSystemFaultyAdapterInterface {
    return fileSystemFaultyAdapter(
        fileSystemMemoryAdapter({ [documentPath]: 'the old text' }),
        new SimulationFaults(seed, new SimulationTrace()),
        { rates },
    );
}

// The text at path, read through fileSystem.
function textAt(fileSystem: FileSystemFaultyAdapterInterface, path: string): string {
    return requireSuccessOutcome(fileSystem.file.readText(path)).text;
}

// What the document holds after a write in place under seed, and a crash before anything flushed it.
function documentAfterCrashBeforeFlush(seed: number): string {
    const fileSystem = faultyFileSystem(seed);
    Assert.succeeded(fileSystem.file.write(documentPath, 'the new text, longer'));
    fileSystem.crash();
    return textAt(fileSystem.restart(), documentPath);
}

Test.group('a faulty file system', function() {
    Test.case('answers as the memory file system does while nothing goes wrong', function() {
        const fileSystem = faultyFileSystem(1);
        Assert.equal(textAt(fileSystem, documentPath), 'the old text');
        Assert.succeeded(fileSystem.file.write('/data/other.txt', 'other'));
        Assert.succeeded(fileSystem.file.move('/data/other.txt', '/data/moved.txt'));
        Assert.equal(textAt(fileSystem, '/data/moved.txt'), 'other');
        Assert.has(fileSystem.file.readText('/data/other.txt'), { outcome: 'Failure', failure: 'NotFound' });
    });

    Test.case('fails a write as a failing disk does, leaving the file as it was', function() {
        const fileSystem = faultyFileSystem(1, { FileSystemWriteFails: 1 });
        Assert.has(fileSystem.file.write(documentPath, 'never written'), {
            outcome: 'Failure',
            failure: 'DeviceFailed',
            code: 'EIO',
            message: `cannot write ${documentPath}: the disk failed to read or write`,
        });
        Assert.equal(textAt(fileSystem, documentPath), 'the old text');
    });

    Test.case('fails a partial write in place after writing only the first part of it', function() {
        const fileSystem = faultyFileSystem(2, { FileSystemWritePartial: 1 });
        const content = 'the new text, longer';
        Assert.has(fileSystem.file.write(documentPath, content), { outcome: 'Failure', failure: 'DeviceFailed' });
        const kept = textAt(fileSystem, documentPath);
        Assert.true(kept.length < content.length && content.startsWith(kept), `kept '${kept}', a strict prefix`);
    });

    Test.case('fails a partial atomic write leaving the old file whole', function() {
        const fileSystem = faultyFileSystem(2, { FileSystemWritePartial: 1 });
        Assert.has(fileSystem.file.write(documentPath, 'the new text', { atomic: true }), {
            outcome: 'Failure',
            failure: 'DeviceFailed',
        });
        Assert.equal(textAt(fileSystem, documentPath), 'the old text');
    });

    Test.case('fills its disk, then writes only into the space a write in place or a removal frees', function() {
        const fileSystem = faultyFileSystem(3, { FileSystemDiskFills: 1 });
        // The disk fills as the first write begins; the old text's twelve bytes are freed by emptying it, and no more.
        Assert.has(fileSystem.file.write(documentPath, 'a text of twenty bytes'), {
            outcome: 'Failure',
            failure: 'DiskFull',
            code: 'ENOSPC',
        });
        Assert.equal(textAt(fileSystem, documentPath), 'a text of tw');
        Assert.has(fileSystem.file.write('/data/new.txt', 'x'), { outcome: 'Failure', failure: 'DiskFull' });
        Assert.equal(textAt(fileSystem, '/data/new.txt'), '', 'the file is made, and nothing fits in it');
        Assert.has(fileSystem.file.write(documentPath, 'more', { atomic: true }), {
            outcome: 'Failure',
            failure: 'DiskFull',
        });
        Assert.equal(textAt(fileSystem, documentPath), 'a text of tw', 'an atomic write that fails leaves the file');
        Assert.has(fileSystem.file.remove(documentPath), { outcome: 'Success', removed: true });
        Assert.succeeded(fileSystem.file.write('/data/new.txt', 'twelve bytes'));
        Assert.equal(textAt(fileSystem, '/data/new.txt'), 'twelve bytes');
    });

    Test.case('fails a flush as a failing disk does, leaving what it would have flushed unflushed', function() {
        const fileSystem = faultyFileSystem(4, { FileSystemFlushFails: 1 });
        Assert.has(fileSystem.file.flushToDisk(documentPath), {
            outcome: 'Failure',
            failure: 'DeviceFailed',
            message: `cannot flush ${documentPath}: the disk failed to read or write`,
        });
    });

    Test.case('loses a write in place to a crash before its flush, as the seed picks', function() {
        const kept = new Set(
            Array.from({ length: 40 }, function(unused, seed) {
                return documentAfterCrashBeforeFlush(seed);
            }),
        );
        Assert.true(kept.has('the old text'), 'some seed loses everything written since the flush');
        Assert.true(kept.has('the new text, longer'), 'some seed keeps it all');
        Assert.true(
            [...kept].some(function(text) {
                return text !== 'the old text' && 'the new text, longer'.startsWith(text);
            }),
            'some seed tears it, keeping only its first part',
        );
        Assert.equal(
            documentAfterCrashBeforeFlush(9),
            documentAfterCrashBeforeFlush(9),
            'the same seed, the same loss',
        );
    });

    Test.case('keeps a write through a crash once it is flushed, or written durable', function() {
        for(let seed = 0; seed < 20; seed++) {
            const fileSystem = faultyFileSystem(seed);
            Assert.succeeded(fileSystem.file.write(documentPath, 'flushed after'));
            Assert.succeeded(fileSystem.file.flushToDisk(documentPath));
            Assert.succeeded(fileSystem.file.write('/data/durable.txt', 'durable', { durable: true }));
            fileSystem.crash();
            const restarted = fileSystem.restart();
            Assert.equal(textAt(restarted, documentPath), 'flushed after');
            Assert.equal(textAt(restarted, '/data/durable.txt'), 'durable');
        }
    });

    Test.case('crashes as an operation starts on the seed, the operation throwing and changing nothing', function() {
        const fileSystem = faultyFileSystem(5, { FileSystemCrash: 1 });
        Assert.throws(
            function() {
                return fileSystem.file.write(documentPath, 'never written');
            },
            { message: /the simulated machine crashed/u },
        );
        Assert.true(fileSystem.crashed());
        Assert.equal(textAt(fileSystem.restart(), documentPath), 'the old text');
    });

    Test.case('ends a life at a crash, refusing every call into it and every writer it opened', function() {
        const fileSystem = faultyFileSystem(6);
        const opened = fileSystem.stream.openAppender(documentPath, { append: true });
        Assert.succeeded(opened);
        fileSystem.crash();
        Assert.throws(
            function() {
                return fileSystem.file.readText(documentPath);
            },
            { message: /the simulated machine crashed/u },
        );
        Assert.throws(
            function() {
                return fileSystem.file.exists(documentPath);
            },
            { message: /the simulated machine crashed/u },
        );
        Assert.throws(
            function() {
                return opened.appender.append(' and more');
            },
            { message: /the simulated machine crashed/u },
        );
        const restarted = fileSystem.restart();
        Assert.false(restarted.crashed());
        Assert.succeeded(restarted.file.write('/data/after.txt', 'after'));
    });

    Test.case(
        'reads a file as a readable stream, and a crash midway errors the stream as it ends the life',
        async function() {
            const fileSystem = faultyFileSystem(7);

            await runWithFileSystem(fileSystem, async function() {
                const whole = await FileStream.openReadableStream(documentPath);
                Assert.succeeded(whole);
                Assert.equal(await new Response(whole.stream).text(), 'the old text');

                const opened = await FileStream.openReadableStream(documentPath, { pieceSizeInBytes: 4 });
                Assert.succeeded(opened);
                const reader = opened.stream.getReader();
                Assert.equal((await reader.read()).value, utf8ToBytes('the '));
                fileSystem.crash();

                await Assert.rejects(reader.read(), { message: /the simulated machine crashed/u });
            });
        },
    );

    Test.case('starts again only after it crashed', function() {
        Assert.throws(
            function() {
                faultyFileSystem(1).restart();
            },
            { message: /starts again only after it crashed/u },
        );
    });
});
