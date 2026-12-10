/*
 * The house's byte stream (ByteStream.ts) held in memory with no world behind it, for a test's stand-in or a seeded
 * simulation pretending to be a child's pipe or a socket. What a writer writes, its reader's pieces hand over, in
 * order, each write its own piece; the writer's end ends the reading, and closed answers Success once every piece
 * written before it was read.
 *
 * Two forms. memoryByteStream is one direction, a writer and the reader it feeds, as a pipe is: a child's input, or one
 * of its outputs. memoryByteStreamPair is two of those crossed, two ends each reading what the other writes, as a
 * connection is. The one-way form is the primitive because a child's streams are each one way, and a pair standing in
 * for one would leave a second direction nobody uses: a reader that never closes and a writer whose bytes go nowhere.
 *
 * A write answers at once, its bytes queued for the reader. The shape's write answers once the bytes have left this
 * process, and here the queue is the other side's buffer, so bytes queued have left the writer as surely as bytes in a
 * socket's buffer have. Answering only once the reader took them would leave a test that writes and then reads, on one
 * task, waiting on itself. The cost is that nothing slows a writer whose reader falls behind; a simulation that wants a
 * slow reader to hold its writer back has the writer wait on the reader itself.
 *
 * The world's failures come by fail, with a kind from the shape's own set, as a reset or a reader gone would: what was
 * not yet read is let go, as a reset lets it go, the reader's pieces end, its closed answers the failure, and every
 * write and end after answers it too. A reader that stops reading leaves every later write answering ReaderGone, as a
 * pipe whose reader closed does; one that leaves its pieces early lets every later write go, as the native reader
 * does by reading on. What the caller does wrong throws: writing after its own end, as the shape says, and reading
 * with a second reader, which the shape's one reader rules out.
 *
 * @example
 * const output = memoryByteStream();
 * Assert.succeeded(await output.writer.write(utf8ToBytes('ready\n')));
 * Assert.succeeded(await output.writer.end());
 * for await(const read of readLines(output.reader)) {
 *     handleLine(read);
 * }
 */

// Dependencies - Nexus
import type {
    ByteStreamFailureInterface,
    ByteStreamFailureKindType,
    ByteStreamInterface,
    ByteStreamReaderInterface,
    ByteStreamResultType,
    ByteStreamWriterInterface,
} from '@nexus/source/streams/ByteStream';

// The kinds a memory stream fails with. Stopped is no failure of the world's, only stopReading's own answer.
export type MemoryByteStreamFailureKindType = Exclude<ByteStreamFailureKindType, 'Stopped'>;

export interface MemoryByteStreamFailOptionsInterface {
    // What the failure says. Absent is the kind's own message.
    readonly message?: string;
    // The world's own name for why (`ECONNRESET`, `EPIPE`), as a simulation pretending to be Node would say it.
    // Absent is none.
    readonly code?: string;
}

// One direction: a writer, the reader it feeds, and how the world fails it.
export interface MemoryByteStreamInterface {
    readonly reader: ByteStreamReaderInterface;
    readonly writer: ByteStreamWriterInterface;
    /*
     * Fails the stream as the world would. The reader's pieces end at once, what it had not read let go, and its closed
     * answers the failure, unless it had already closed; every write and end from here answers the failure too. Only
     * the first failure counts.
     */
    readonly fail: (failure: MemoryByteStreamFailureKindType, options?: MemoryByteStreamFailOptionsInterface) => void;
}

// Two ends of a connection, each reading what the other writes, and how the world fails it.
export interface MemoryByteStreamPairInterface {
    readonly left: ByteStreamInterface;
    readonly right: ByteStreamInterface;
    // Fails both directions, as a reset connection fails for both its ends.
    readonly fail: (failure: MemoryByteStreamFailureKindType, options?: MemoryByteStreamFailOptionsInterface) => void;
}

// What each kind says when fail is given no message.
const failureMessages: Readonly<Record<MemoryByteStreamFailureKindType, string>> = {
    Reset: 'the stream was reset by its other side',
    ReaderGone: 'what the stream writes to has no reader any more',
    Closed: 'the stream is closed to writing',
    Other: 'the stream failed',
};

// The answer for a read this side stopped before the stream's end.
const stoppedFailure: ByteStreamFailureInterface = {
    outcome: 'Failure',
    failure: 'Stopped',
    message: 'reading stopped before the stream ended',
    code: undefined,
};

// The answer for a write once the reader stopped reading.
const readerGoneFailure: ByteStreamFailureInterface = {
    outcome: 'Failure',
    failure: 'ReaderGone',
    message: 'the reader stopped reading, so what is written has no reader',
    code: undefined,
};

// One direction of bytes held in memory, a writer and the reader it feeds.
export function memoryByteStream(): MemoryByteStreamInterface {
    // Pieces written and not yet read, oldest first.
    const queue: Uint8Array[] = [];
    // The reader waiting for a piece, the end or a failure, woken by whichever comes.
    let waiting: PromiseWithResolvers<void> | undefined;
    let readerTaken = false;
    // The reader left its pieces before the end, so what comes after is let go as it arrives.
    let readerLeft = false;
    let stopped = false;
    let writerEnded = false;
    let failure: ByteStreamFailureInterface | undefined;
    const closing = Promise.withResolvers<ByteStreamResultType>();
    let closed = false;

    const close = function(result: ByteStreamResultType): void {
        if(!closed) {
            closed = true;
            closing.resolve(result);
        }
    };
    const wake = function(): void {
        waiting?.resolve();
        waiting = undefined;
    };

    return {
        reader: {
            pieces: function() {
                if(readerTaken) {
                    throw new TypeError('a byte stream is read by one reader, and this one is already read');
                }
                readerTaken = true;
                return (async function*() {
                    try {
                        while(true) {
                            const piece = queue.shift();
                            if(piece !== undefined) {
                                yield piece;
                                continue;
                            }
                            // A failure or a stop has already closed the stream, and let go what was queued.
                            if(failure !== undefined || stopped) return;
                            if(writerEnded) {
                                close({ outcome: 'Success' });
                                return;
                            }
                            waiting = Promise.withResolvers<void>();
                            await waiting.promise;
                        }
                    }
                    finally {
                        // A reader that leaves before the end lets the rest go, so the writer never waits on it, and
                        // the stream closes at the writer's end as it would have.
                        if(!closed) {
                            readerLeft = true;
                            queue.length = 0;
                            if(writerEnded) close({ outcome: 'Success' });
                        }
                    }
                })();
            },
            closed: closing.promise,
            stopReading: function() {
                if(closed) return;
                stopped = true;
                queue.length = 0;
                close(stoppedFailure);
                wake();
            },
        },
        writer: {
            write: function(bytes) {
                if(writerEnded) {
                    throw new TypeError('the stream was ended, so nothing more can be written to it');
                }
                if(failure !== undefined) return Promise.resolve(failure);
                if(stopped) return Promise.resolve(readerGoneFailure);
                // An empty write is no piece, as it is none on a pipe. A reader that left lets every write go.
                if(bytes.byteLength > 0 && !readerLeft) {
                    // A copy, since the write answers before the bytes are read and the writer may then reuse its own.
                    queue.push(bytes.slice());
                    wake();
                }
                return Promise.resolve({ outcome: 'Success' });
            },
            end: function() {
                writerEnded = true;
                if(failure !== undefined) return Promise.resolve(failure);
                // Every piece already read closes the stream now; otherwise its reader closes it at the last piece.
                if(queue.length === 0) close({ outcome: 'Success' });
                wake();
                return Promise.resolve({ outcome: 'Success' });
            },
        },
        fail: function(kind, options = {}) {
            if(failure !== undefined) return;
            failure = {
                outcome: 'Failure',
                failure: kind,
                message: options.message ?? failureMessages[kind],
                code: options.code,
            };
            queue.length = 0;
            close(failure);
            wake();
        },
    };
}

// Two ends of a connection held in memory, each reading what the other writes, each direction its own stream.
export function memoryByteStreamPair(): MemoryByteStreamPairInterface {
    const leftToRight = memoryByteStream();
    const rightToLeft = memoryByteStream();
    return {
        left: {
            pieces: rightToLeft.reader.pieces,
            closed: rightToLeft.reader.closed,
            stopReading: rightToLeft.reader.stopReading,
            write: leftToRight.writer.write,
            end: leftToRight.writer.end,
        },
        right: {
            pieces: leftToRight.reader.pieces,
            closed: leftToRight.reader.closed,
            stopReading: leftToRight.reader.stopReading,
            write: rightToLeft.writer.write,
            end: rightToLeft.writer.end,
        },
        fail: function(failure, options) {
            leftToRight.fail(failure, options);
            rightToLeft.fail(failure, options);
        },
    };
}
