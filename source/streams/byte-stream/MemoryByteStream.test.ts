// Holds a byte stream held in memory to the shape every byte stream keeps: pieces in order, an end its reader meets,
// failures and stops answered by closed, and the caller's own defects thrown.

// Dependencies - Nexus
import { bytesAreEqual, bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import type { ByteStreamReaderInterface } from '@nexus/source/streams/ByteStream';
import { readLines } from '@nexus/source/streams/StreamLines';
import { memoryByteStream, memoryByteStreamPair } from '@nexus/source/streams/byte-stream/MemoryByteStream';
import { Test } from '@nexus/source/testing/Test';

// Each piece the reader's pieces hand over, as text.
async function readPieces(reader: ByteStreamReaderInterface): Promise<string[]> {
    const pieces: string[] = [];
    for await(const piece of reader.pieces()) {
        pieces.push(bytesToUtf8(piece));
    }
    return pieces;
}

Test.group('memoryByteStream', function() {
    Test.case('hands over each write as its own piece, in order, and closes with Success at the end', async function() {
        const stream = memoryByteStream();
        Assert.succeeded(await stream.writer.write(utf8ToBytes('one')));
        Assert.succeeded(await stream.writer.write(utf8ToBytes('two')));
        Assert.succeeded(await stream.writer.write(new Uint8Array()));
        Assert.succeeded(await stream.writer.write(utf8ToBytes('three')));
        Assert.succeeded(await stream.writer.end());

        Assert.equal(await readPieces(stream.reader), ['one', 'two', 'three']);
        Assert.equal(await stream.reader.closed, { outcome: 'Success' });
    });

    Test.case('wakes a reader already waiting for each write and for the end', async function() {
        const stream = memoryByteStream();
        const read = readPieces(stream.reader);
        await Promise.resolve();
        Assert.succeeded(await stream.writer.write(utf8ToBytes('late')));
        await Promise.resolve();
        Assert.succeeded(await stream.writer.write(utf8ToBytes('later')));
        Assert.succeeded(await stream.writer.end());

        Assert.equal(await read, ['late', 'later']);
        Assert.equal(await stream.reader.closed, { outcome: 'Success' });
    });

    Test.case('keeps the bytes as written, though the writer reuses its buffer before they are read', async function() {
        const stream = memoryByteStream();
        const buffer = utf8ToBytes('kept');
        Assert.succeeded(await stream.writer.write(buffer));
        buffer.fill(0);
        Assert.succeeded(await stream.writer.end());

        Assert.equal(await readPieces(stream.reader), ['kept']);
    });

    Test.case('closes with Success at an end with nothing written, before anything reads it', async function() {
        const stream = memoryByteStream();
        Assert.succeeded(await stream.writer.end());

        Assert.equal(await stream.reader.closed, { outcome: 'Success' });
        Assert.equal(await readPieces(stream.reader), []);
    });

    Test.case('ends at a failure without throwing, answering it to closed, to writes and to end', async function() {
        const stream = memoryByteStream();
        Assert.succeeded(await stream.writer.write(utf8ToBytes('read')));
        const pieces = stream.reader.pieces()[Symbol.asyncIterator]();
        const first = await pieces.next();
        Assert.equal(first.done === true ? undefined : bytesToUtf8(first.value), 'read');
        Assert.succeeded(await stream.writer.write(utf8ToBytes('never read')));
        stream.fail('Reset', { code: 'ECONNRESET' });

        const reset = {
            outcome: 'Failure',
            failure: 'Reset',
            message: 'the stream was reset by its other side',
            code: 'ECONNRESET',
        } as const;
        Assert.equal(await pieces.next(), { done: true, value: undefined });
        Assert.equal(await stream.reader.closed, reset);
        Assert.equal(await stream.writer.write(utf8ToBytes('after')), reset);
        Assert.equal(await stream.writer.end(), reset);
    });

    Test.case('keeps the first failure, and says the message given', async function() {
        const stream = memoryByteStream();
        stream.fail('Other', { message: 'the simulated pipe broke' });
        stream.fail('Reset');

        Assert.equal(await stream.reader.closed, {
            outcome: 'Failure',
            failure: 'Other',
            message: 'the simulated pipe broke',
            code: undefined,
        });
        Assert.equal(await readPieces(stream.reader), []);
    });

    Test.case('answers Stopped at stopReading, letting the rest go, and ReaderGone to a later write', async function() {
        const stream = memoryByteStream();
        Assert.succeeded(await stream.writer.write(utf8ToBytes('never read')));
        stream.reader.stopReading();

        Assert.equal(await readPieces(stream.reader), []);
        Assert.equal(await stream.reader.closed, {
            outcome: 'Failure',
            failure: 'Stopped',
            message: 'reading stopped before the stream ended',
            code: undefined,
        });
        const written = await stream.writer.write(utf8ToBytes('after'));
        Assert.failed(written);
        Assert.equal(written.failure, 'ReaderGone');
        Assert.succeeded(await stream.writer.end());
    });

    Test.case('ends a reader waiting for a piece once its reading is stopped', async function() {
        const stream = memoryByteStream();
        const read = readPieces(stream.reader);
        await Promise.resolve();
        stream.reader.stopReading();

        Assert.equal(await read, []);
        Assert.has(await stream.reader.closed, { failure: 'Stopped' });
    });

    Test.case('keeps Success when its reading is stopped after the end', async function() {
        const stream = memoryByteStream();
        Assert.succeeded(await stream.writer.write(utf8ToBytes('all')));
        Assert.succeeded(await stream.writer.end());
        Assert.equal(await readPieces(stream.reader), ['all']);
        stream.reader.stopReading();

        Assert.equal(await stream.reader.closed, { outcome: 'Success' });
    });

    Test.case('lets the rest go once its reader leaves early, and closes with Success at the end', async function() {
        const stream = memoryByteStream();
        Assert.succeeded(await stream.writer.write(utf8ToBytes('first')));
        Assert.succeeded(await stream.writer.write(utf8ToBytes('second')));
        const pieces = stream.reader.pieces()[Symbol.asyncIterator]();
        Assert.has(await pieces.next(), { done: false });
        await pieces.return?.();
        Assert.succeeded(await stream.writer.write(utf8ToBytes('third')));
        Assert.succeeded(await stream.writer.end());

        Assert.equal(await stream.reader.closed, { outcome: 'Success' });
    });

    Test.case('throws a TypeError for a write after its own end', async function() {
        const stream = memoryByteStream();
        Assert.succeeded(await stream.writer.end());

        Assert.throws(
            function() {
                return stream.writer.write(utf8ToBytes('late'));
            },
            { name: 'TypeError', message: /was ended/u },
        );
    });

    Test.case('throws a TypeError for a second reader', function() {
        const stream = memoryByteStream();
        stream.reader.pieces();

        Assert.throws(stream.reader.pieces, { name: 'TypeError', message: /one reader/u });
    });

    Test.case('carries text byte for byte through readLines, in pieces cut mid-character', async function(testContext) {
        const text = `first line\nsecond, café ✓\n\nan emoji 🙂 and more\n${'long '.repeat(400)}\nlast\n`;
        const bytes = utf8ToBytes(text);
        const stream = memoryByteStream();
        let offset = 0;
        while(offset < bytes.length) {
            const length = testContext.random.pick([1, 2, 3, 5, 64]);
            Assert.succeeded(await stream.writer.write(bytes.subarray(offset, offset + length)));
            offset += length;
        }
        Assert.succeeded(await stream.writer.end());

        const lines: Uint8Array[] = [];
        for await(const read of readLines(stream.reader)) {
            Assert.succeeded(read);
            lines.push(utf8ToBytes(`${read.line}\n`));
        }
        Assert.true(bytesAreEqual(concatenateBytes(lines), bytes));
        Assert.equal(await stream.reader.closed, { outcome: 'Success' });
    });

    Test.case('ends a read of lines as Interrupted at a failure', async function() {
        const stream = memoryByteStream();
        const reads = readLines(stream.reader)[Symbol.asyncIterator]();
        Assert.succeeded(await stream.writer.write(utf8ToBytes('whole\npart')));
        Assert.has(await reads.next(), { value: { outcome: 'Success', line: 'whole' } });
        stream.fail('Reset', { code: 'ECONNRESET' });

        Assert.has(await reads.next(), {
            value: { outcome: 'Failure', failure: 'Interrupted', code: 'ECONNRESET' },
        });
        Assert.has(await reads.next(), { done: true });
    });
});

Test.group('memoryByteStreamPair', function() {
    Test.case('lets each end read what the other writes, both ways at once', async function() {
        const pair = memoryByteStreamPair();
        const leftReads = readPieces(pair.left);
        const rightReads = readPieces(pair.right);
        Assert.succeeded(await pair.left.write(utf8ToBytes('asked')));
        Assert.succeeded(await pair.right.write(utf8ToBytes('answered')));
        Assert.succeeded(await pair.left.end());
        Assert.succeeded(await pair.right.end());

        Assert.equal(await rightReads, ['asked']);
        Assert.equal(await leftReads, ['answered']);
    });

    Test.case("ends the other end's reading at one end's end, its own reading still open", async function() {
        const pair = memoryByteStreamPair();
        Assert.succeeded(await pair.left.end());

        Assert.equal(await pair.right.closed, { outcome: 'Success' });
        Assert.succeeded(await pair.right.write(utf8ToBytes('still heard')));
        Assert.succeeded(await pair.right.end());
        Assert.equal(await readPieces(pair.left), ['still heard']);
    });

    Test.case('fails both ends at once', async function() {
        const pair = memoryByteStreamPair();
        pair.fail('Reset');

        Assert.has(await pair.left.closed, { failure: 'Reset' });
        Assert.has(await pair.right.closed, { failure: 'Reset' });
        Assert.has(await pair.left.write(utf8ToBytes('after')), { failure: 'Reset' });
    });
});
