/*
 * A stream of bytes as the house carries it, whatever world it comes from: a child's pipe (Program), a socket, a
 * connection a server upgraded, a simulation's pump. One shape for all of them, so a reader of lines (StreamLines.ts)
 * or a copy from one to another is written once.
 *
 * Neither side throws for what the world does. A reader's pieces end when the stream does, for any reason, and its
 * closed answers why: Success for the stream's own end, or a Failure saying what cut it short. A write and an end
 * answer the same way. What the caller does wrong, as writing after its own end, throws, since that is the code's
 * defect and no answer from the world.
 */

// Dependencies - Nexus
import type { SystemFailureKindType } from '@nexus/source/system/SystemFailure';

/*
 * Why a stream's reading or writing ended before its end, as a closed set, the shared kinds (SystemFailure.ts) and two
 * of a stream's own:
 * - Reset: the other side reset the connection, or this side aborted it (`ECONNRESET`, `ECONNABORTED`).
 * - ReaderGone: what was being written to has no reader any more (`EPIPE`).
 * - Stopped: this side stopped reading before the stream's end (stopReading), so what was read is only part of it.
 * - Closed: the stream was closed to writing before the bytes could go.
 * - Other: every other reason, named in code.
 */
export type ByteStreamFailureKindType =
    Extract<SystemFailureKindType, 'Reset' | 'ReaderGone' | 'Other'> | 'Stopped' | 'Closed';

export interface ByteStreamFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: ByteStreamFailureKindType;
    // "the stream was reset by its other side".
    readonly message: string;
    // The world's own name for why (`ECONNRESET`, `EPIPE`); undefined when it gave none, and for Stopped.
    readonly code: string | undefined;
}

// How a stream's reading ended, or how a write or an end went: Success, or why not.
export type ByteStreamResultType = { readonly outcome: 'Success' } | ByteStreamFailureInterface;

// The reading side of a stream, read by one reader.
export interface ByteStreamReaderInterface {
    /*
     * The stream's bytes, each piece as the world gave it, read as the reader asks, so a reader that falls behind
     * leaves the writer waiting rather than this process holding what it wrote. The pieces end when the stream ends,
     * whether at its end, by a failure or by stopReading; closed says which. A reader that leaves before the end lets
     * the rest go unread, so the writer never waits on it.
     */
    readonly pieces: () => AsyncIterable<Uint8Array>;
    /*
     * Settles once the stream has closed, after its last piece was read, its reading stopped, or it failed: Success
     * for the stream's own end, or the failure that ended it.
     */
    readonly closed: Promise<ByteStreamResultType>;
    // Closes this side's reading at once, letting the rest go; closed then answers Stopped, unless it had already ended.
    readonly stopReading: () => void;
}

// The writing side of a stream.
export interface ByteStreamWriterInterface {
    /*
     * Writes the bytes and answers once they have left this process, so a writer that awaits each write goes no faster
     * than its reader takes them, or why they couldn't go. Writing after end is the caller's defect, a TypeError.
     */
    readonly write: (bytes: Uint8Array) => Promise<ByteStreamResultType>;
    // Ends the stream after every write before it, so its reader meets the end, and answers once it has ended.
    readonly end: () => Promise<ByteStreamResultType>;
}

// A stream read and written, as a connection is.
export interface ByteStreamInterface extends ByteStreamReaderInterface, ByteStreamWriterInterface {}
