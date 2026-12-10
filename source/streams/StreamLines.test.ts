// Holds readLines to the lines it reads from chunks cut wherever a stream cuts them, fed by generators the cases write.

// Dependencies - Node
import * as NodeStream from 'node:stream';

// Dependencies - Nexus
import { utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { Assert } from '@nexus/source/errors/Assert';
import { encodeJson } from '@nexus/source/serialization/Json';
import type { ByteStreamReaderInterface, ByteStreamResultType } from '@nexus/source/streams/ByteStream';
import type { StreamLineResultType, StreamLinesOptionsInterface } from '@nexus/source/streams/StreamLines';
import { readLines } from '@nexus/source/streams/StreamLines';
import { Test } from '@nexus/source/testing/Test';

// A source that hands over the chunks given, in order, then ends.
async function* chunksOf(chunks: readonly (string | Uint8Array)[]): AsyncGenerator<string | Uint8Array> {
    for(const chunk of chunks) {
        yield chunk;
    }
}

// A byte stream that hands over the chunks given, then closes as ended says.
function byteStreamOf(chunks: readonly string[], ended: ByteStreamResultType): ByteStreamReaderInterface {
    return {
        pieces: async function*() {
            for(const chunk of chunks) {
                yield utf8ToBytes(chunk);
            }
        },
        closed: Promise.resolve(ended),
        stopReading: function() {
            // Every piece is already in hand, so there is nothing to stop.
        },
    };
}

// Every result readLines answers for the source, in order.
async function readAll(
    source: AsyncIterable<string | Uint8Array> | ByteStreamReaderInterface,
    options: StreamLinesOptionsInterface = {},
): Promise<StreamLineResultType[]> {
    const results: StreamLineResultType[] = [];
    for await(const result of readLines(source, options)) {
        results.push(result);
    }
    return results;
}

// The lines of results that all succeeded.
function linesOf(results: readonly StreamLineResultType[]): string[] {
    return results.map(function(result) {
        Assert.succeeded(result);
        return result.line;
    });
}

Test.group('readLines', function() {
    Test.case('reads lines split anywhere across chunks, without their newlines', async function() {
        const results = await readAll(chunksOf(['fir', 'st\nsec', 'ond\n', '\nthird\n']));

        Assert.equal(linesOf(results), ['first', 'second', '', 'third']);
    });

    Test.case('reads a last line that has no newline', async function() {
        Assert.equal(linesOf(await readAll(chunksOf(['one\ntwo']))), ['one', 'two']);
    });

    Test.case('reads nothing from a source that ends at once', async function() {
        Assert.equal(await readAll(chunksOf([])), []);
    });

    Test.case('drops a carriage return before a newline, and keeps one anywhere else', async function() {
        Assert.equal(linesOf(await readAll(chunksOf(['dos\r\nmid\rline\n']))), ['dos', 'mid\rline']);
    });

    Test.case('keeps a character whose bytes are split across chunks whole', async function() {
        const bytes = utf8ToBytes('é✓\n');
        const results = await readAll(chunksOf([bytes.subarray(0, 1), bytes.subarray(1, 3), bytes.subarray(3)]));

        Assert.equal(linesOf(results), ['é✓']);
    });

    Test.case('ends a line only at a newline, never at the separators JSON leaves raw in a string', async function() {
        // U+2028 and U+2029, spelled by their numbers, which a source file can't hold raw inside a string.
        const frame = encodeJson({
            error: `line${String.fromCodePoint(0x2028)}separator${String.fromCodePoint(0x2029)}paragraph`,
        });

        Assert.equal(linesOf(await readAll(chunksOf([`${frame}\n`]))), [frame]);
    });

    Test.case('ends the read with TooLong at a line past the bound, without waiting for its end', async function() {
        // The source never ends: the bound alone must stop the read.
        const neverEnding = async function*(): AsyncGenerator<string> {
            yield 'short\n';
            while(true) {
                yield 'x'.repeat(64);
            }
        };

        const results = await readAll(neverEnding(), { maximumLineBytes: 100 });

        Assert.equal(results.slice(0, 1), [{ outcome: 'Success', line: 'short' }]);
        Assert.equal(results.slice(1), [
            {
                outcome: 'Failure',
                failure: 'TooLong',
                message: 'a line is longer than 100 bytes',
                code: undefined,
            },
        ]);
    });

    Test.case('reads a line exactly at the bound', async function() {
        Assert.equal(linesOf(await readAll(chunksOf(['1234\n']), { maximumLineBytes: 4 }))[0], '1234');
    });

    Test.case('ends the read with Interrupted when the source fails, after the lines it held', async function() {
        const failing = async function*(): AsyncGenerator<string> {
            yield 'kept\nhalf';
            throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
        };

        Assert.equal(await readAll(failing()), [
            { outcome: 'Success', line: 'kept' },
            {
                outcome: 'Failure',
                failure: 'Interrupted',
                message: 'the input failed before its end: read ECONNRESET',
                code: 'ECONNRESET',
            },
        ]);
    });

    Test.case('reads a byte stream to its end, its last line too', async function() {
        Assert.equal(linesOf(await readAll(byteStreamOf(['one\ntw', 'o\nthree'], { outcome: 'Success' }))), [
            'one',
            'two',
            'three',
        ]);
    });

    Test.case('ends the read with Interrupted when a byte stream closes with a failure', async function() {
        const reset = byteStreamOf(['kept\nhalf'], {
            outcome: 'Failure',
            failure: 'Reset',
            message: 'the stream failed: read ECONNRESET',
            code: 'ECONNRESET',
        });

        Assert.equal(await readAll(reset), [
            { outcome: 'Success', line: 'kept' },
            {
                outcome: 'Failure',
                failure: 'Interrupted',
                message: 'the input failed before its end: the stream failed: read ECONNRESET',
                code: 'ECONNRESET',
            },
        ]);
    });

    Test.case('lets a bug the source throws go on up', async function() {
        const broken = async function*(): AsyncGenerator<string> {
            yield 'kept\n';
            throw new TypeError('the source is wrong');
        };

        await Assert.rejects(readAll(broken()), { name: 'TypeError', message: /the source is wrong/u });
    });

    Test.case('reads a Node stream, and leaves it open when the reader stops early', async function() {
        const stream = new NodeStream.PassThrough();
        stream.end('first\nsecond\n');
        const lines = readLines(stream.iterator({ destroyOnReturn: false }));

        Assert.equal(await lines.next(), { done: false, value: { outcome: 'Success', line: 'first' } });
        await lines.return();

        Assert.false(stream.destroyed);
    });

    Test.case('refuses a bound that is not a positive whole number', async function() {
        await Assert.rejects(readAll(chunksOf(['a\n']), { maximumLineBytes: 0 }), {
            name: 'RangeError',
            message: /maximumLineBytes must be a positive whole number, not 0/u,
        });
    });
});
