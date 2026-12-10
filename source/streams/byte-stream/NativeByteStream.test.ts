// Holds a Node stream, read and written as the house's byte stream, to answering what the world does rather than throwing.

// Dependencies - Node
import * as NodeStream from 'node:stream';

// Dependencies - Nexus
import { bytesToUtf8, concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import type { ByteStreamReaderInterface } from '@nexus/source/streams/ByteStream';
import { nativeByteStreamReader, nativeByteStreamWriter } from '@nexus/source/streams/byte-stream/NativeByteStream';
import { Test } from '@nexus/source/testing/Test';

// Everything the reader's pieces hand over, as text.
async function readText(reader: ByteStreamReaderInterface): Promise<string> {
    const pieces: Uint8Array[] = [];
    for await(const piece of reader.pieces()) {
        pieces.push(piece);
    }
    return bytesToUtf8(concatenateBytes(pieces));
}

Test.group('nativeByteStreamReader', function() {
    Test.case('hands over every piece as plain bytes, and closes with Success at the end', async function() {
        const stream = new NodeStream.PassThrough();
        const reader = nativeByteStreamReader(stream);
        stream.end('first\nsecond\n');

        Assert.equal(await readText(reader), 'first\nsecond\n');
        Assert.equal(await reader.closed, { outcome: 'Success' });
    });

    Test.case('ends its pieces at a failure without throwing, and closes with its kind', async function() {
        const stream = new NodeStream.PassThrough();
        const reader = nativeByteStreamReader(stream);
        stream.write('kept');
        const read = readText(reader);
        stream.destroy(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }));

        Assert.equal(await read, 'kept');
        Assert.equal(await reader.closed, {
            outcome: 'Failure',
            failure: 'Reset',
            message: 'the stream failed: read ECONNRESET',
            code: 'ECONNRESET',
        });
    });

    Test.case('answers Stopped once its reading is stopped before the end', async function() {
        const stream = new NodeStream.PassThrough();
        const reader = nativeByteStreamReader(stream);
        stream.write('never read');
        reader.stopReading();

        Assert.equal(await readText(reader), '');
        Assert.equal(await reader.closed, {
            outcome: 'Failure',
            failure: 'Stopped',
            message: 'reading stopped before the stream ended',
            code: undefined,
        });
    });
});

Test.group('nativeByteStreamWriter', function() {
    Test.case('answers Success for a write and for the end, in order', async function() {
        const stream = new NodeStream.PassThrough();
        const writer = nativeByteStreamWriter(stream);
        const reader = nativeByteStreamReader(stream);
        const read = readText(reader);

        Assert.equal(await writer.write(utf8ToBytes('one ')), { outcome: 'Success' });
        Assert.equal(await writer.write(utf8ToBytes('two')), { outcome: 'Success' });
        Assert.equal(await writer.end(), { outcome: 'Success' });
        Assert.equal(await read, 'one two');
    });

    Test.case('answers Closed for a write to a stream already closed', async function() {
        const stream = new NodeStream.PassThrough();
        const writer = nativeByteStreamWriter(stream);
        stream.destroy();

        const written = await writer.write(utf8ToBytes('late'));
        Assert.failed(written);
        Assert.equal(written.failure, 'Closed');
    });

    Test.case('throws a TypeError for a write after its own end', async function() {
        const writer = nativeByteStreamWriter(new NodeStream.PassThrough());
        const ended = writer.end();

        Assert.throws(
            function() {
                return writer.write(utf8ToBytes('late'));
            },
            { name: 'TypeError', message: /was ended/u },
        );
        Assert.equal(await ended, { outcome: 'Success' });
    });
});
