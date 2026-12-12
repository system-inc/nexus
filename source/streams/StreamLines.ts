/*
 * Reading a stream a line at a time: `readLines`, over anything that hands over text or bytes in chunks, as standard
 * input, a socket or a child's output does. A line ends at `\n` alone, a `\r` before it dropped, and nowhere else.
 * node:readline also ends a line at a lone `\r`, at U+2028 and at U+2029, and Json.encode leaves both of those raw
 * inside a string, so a frame of newline-delimited JSON that quoted one was cut mid-string (LoomHubClient.ts says what
 * that cost). Lines are split as bytes, at the newline's byte, which no other UTF-8 character's bytes contain, so a
 * character split across two chunks is read whole.
 *
 * Each read answers a result in Adamic's host shape, and the read ends after a failure: TooLong for a line past the
 * bound asked for, said as soon as it passes rather than when the line ends, since a peer that sends no newline would
 * otherwise be held without end; Interrupted for a source that failed before its end. readline has no bound at all.
 */

// Dependencies - Nexus
import { bytesToUtf8, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import type { ByteStreamReaderInterface } from '@nexus/source/streams/ByteStream';
import { LineSplitter } from '@nexus/source/streams/LineSplitter';

/*
 * Why a read of lines ended before its source did:
 * - TooLong: a line is longer than the maximumLineBytes asked for.
 * - Interrupted: the source failed, as a connection reset or a stream destroyed with an error does, named in code, or
 *   a byte stream's reading was stopped before its end.
 */
export type StreamLinesFailureKindType = 'TooLong' | 'Interrupted';

export interface StreamLinesOptionsInterface {
    // The most bytes one line may hold, its newline left out, a positive whole number. Absent is no bound.
    readonly maximumLineBytes?: number;
}

export interface StreamLinesFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: StreamLinesFailureKindType;
    readonly message: string;
    // The system's name for why the source failed (`ECONNRESET`, `ERR_STREAM_PREMATURE_CLOSE`); undefined when it gave
    // none, and for TooLong.
    readonly code: string | undefined;
}

// One read: the next line, or why the read ended early. The read's end is the end of the iteration.
export type StreamLineResultType = { readonly outcome: 'Success'; readonly line: string } | StreamLinesFailureInterface;

// The line's text, its bytes read as UTF-8 and a carriage return before its newline dropped.
function lineText(bytes: Uint8Array): string {
    const text = bytesToUtf8(bytes);
    return text.endsWith('\r') ? text.slice(0, -1) : text;
}

// The pieces a source hands over: an iterable's own, or a byte stream's.
function sourcePieces(
    source: AsyncIterable<string | Uint8Array> | ByteStreamReaderInterface,
): AsyncIterable<string | Uint8Array> {
    return 'pieces' in source ? source.pieces() : source;
}

/**
 * Each line of the source, in order, then the end, or a failure that ends the read. A byte stream (ByteStream.ts) ends
 * its pieces at a failure and says it in closed, which ends the read as Interrupted. A Node stream is read through its
 * `iterator({ destroyOnReturn: false })` when a reader that stops early should leave it open for the next, as standard
 * input should; iterating the stream itself destroys it when the loop breaks.
 *
 * @example
 * for await(const read of readLines(socket, { maximumLineBytes: 1_048_576 })) {
 *     if(read.outcome === 'Failure') return read;
 *     handleFrame(read.line);
 * }
 */
export async function* readLines(
    source: AsyncIterable<string | Uint8Array> | ByteStreamReaderInterface,
    options: StreamLinesOptionsInterface = {},
): AsyncGenerator<StreamLineResultType, void, undefined> {
    if(
        options.maximumLineBytes !== undefined &&
        (!Number.isSafeInteger(options.maximumLineBytes) || options.maximumLineBytes < 1)
    ) {
        throw new RangeError(
            `maximumLineBytes must be a positive whole number, not ${String(options.maximumLineBytes)}`,
        );
    }
    // The lines each chunk completed, handed over before the next chunk is read.
    const completed: Uint8Array[] = [];
    const splitter = new LineSplitter(options.maximumLineBytes, function(line) {
        completed.push(line);
    });
    const tooLong: StreamLinesFailureInterface = {
        outcome: 'Failure',
        failure: 'TooLong',
        message: `a line is longer than ${String(options.maximumLineBytes)} bytes`,
        code: undefined,
    };

    // A line the splitter finished past the bound keeps only its first bytes, so it is no line to hand over.
    const resultOf = function(line: Uint8Array): StreamLineResultType {
        return options.maximumLineBytes !== undefined && line.length > options.maximumLineBytes
            ? tooLong
            : { outcome: 'Success', line: lineText(line) };
    };

    try {
        for await(const chunk of sourcePieces(source)) {
            splitter.push(typeof chunk === 'string' ? utf8ToBytes(chunk) : chunk);
            for(const line of completed.splice(0)) {
                const result = resultOf(line);
                yield result;
                if(result.outcome === 'Failure') {
                    return;
                }
            }
            // A line still arriving that has already passed the bound ends the read now, not at a newline that may
            // never come.
            if(splitter.tooLong) {
                yield tooLong;
                return;
            }
        }
    }
    catch(error) {
        // The try holds the source's reads and this generator's own yields; a yield throws only what the consumer
        // throws into it, which a for-await loop never does. A source fails as the world does, with a code or not.
        rethrowIfBug(error);
        yield {
            outcome: 'Failure',
            failure: 'Interrupted',
            message: `the input failed before its end: ${Error.isError(error) ? error.message : String(error)}`,
            code: isErrorNumberException(error) ? error.code : undefined,
        };
        return;
    }
    // A byte stream's pieces end at a failure too, which its closed says.
    const ended = 'pieces' in source ? await source.closed : undefined;
    if(ended?.outcome === 'Failure') {
        yield {
            outcome: 'Failure',
            failure: 'Interrupted',
            message: `the input failed before its end: ${ended.message}`,
            code: ended.code,
        };
        return;
    }
    // A last line with no newline, which only the source's end completes.
    splitter.finish();
    for(const line of completed.splice(0)) {
        yield resultOf(line);
    }
}
