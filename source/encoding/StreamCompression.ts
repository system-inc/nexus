/*
 * Streaming compression and decompression of files or caller-owned byte streams. Each piece is written before
 * the next output piece is handed on, and a file is published only when its complete contents have been checked.
 *
 * Zstandard compresses on every core: the input is cut into pieces, each compressed on a thread of its own into a whole
 * frame (see CompressionWorkers.ts), and the frames written in the input's order, which any Zstandard reader reads as
 * one stream, since the format reads every frame in order.
 */

// Dependencies - Node
import * as NodeStreamPromises from 'node:stream/promises';
import * as NodeZlib from 'node:zlib';

// Dependencies - Nexus
import { concatenateBytes } from '@nexus/source/encoding/ByteEncoding';
import type {
    CompressionFailureInterface,
    CompressionFormatType,
    CompressOptionsInterface,
    DecompressOptionsInterface,
} from '@nexus/source/encoding/Compression';
import {
    compressionFailure,
    failureOfCode,
    isCutOffIn,
    littleEndianAt,
    plainBytes,
    refuseBadCompressOptions,
    refuseBadMaximum,
    SkippableMagicTail,
    zstandardDecoderParameters,
    ZstandardMagic,
    zstandardParameters,
    zstandardWindowExceeds,
} from '@nexus/source/encoding/CompressionFormat';
import {
    type CompressedPieceType,
    startCompressionWorkers,
    type StartCompressionWorkersType,
} from '@nexus/source/encoding/stream-compression/CompressionWorkers';
import { BugError, rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { bestEffort } from '@nexus/source/errors/Outcome';
import { File, type FileInterface } from '@nexus/source/file-system/File';
import { FileStream, type FileStreamInterface } from '@nexus/source/file-system/FileStream';
import type { FileSystemFailureInterface } from '@nexus/source/file-system/FileSystemResult';
import { Random } from '@nexus/source/security/Random';
import { Machine } from '@nexus/source/system/Machine';

/*
 * Where StreamCompression.compress and StreamCompression.decompress read: a file, by its path, a piece at a time, or bytes from anything
 * that hands them over in order, as a socket, a child's output, or a Node or web stream does. A source left early,
 * because the call failed, is ended through its iterator's return, which destroys a Node stream.
 */
export type StreamCompressionSourceType = { readonly path: string } | { readonly pieces: AsyncIterable<Uint8Array> };

/*
 * Where they write. A file, by its path, is written beside it under a name only this call holds and renamed over it
 * once every byte is written and checked, so a reader never finds part of one, and whatever was at the path stays as it
 * was when the call fails. A write function is handed each piece in order, and a promise it answers is waited on before
 * the next, so a slow consumer slows the read rather than letting pieces pile up; what it throws goes on up, as its
 * own. A decompress that fails after handing a write function some pieces has handed it part of the data.
 */
export type StreamCompressionDestinationType =
    { readonly path: string } | { readonly write: (bytes: Uint8Array<ArrayBuffer>) => void | Promise<void> };

// A source that failed before its end, as a connection reset or a stream destroyed with an error does.
export interface CompressionInterruptedInterface {
    readonly outcome: 'Failure';
    readonly failure: 'Interrupted';
    // "the input failed before its end: read ECONNRESET".
    readonly message: string;
    // The system's name for why the source failed (`ECONNRESET`); undefined when it gave none.
    readonly code: string | undefined;
}

export interface StreamCompressOptionsInterface extends CompressOptionsInterface {
    /*
     * How many threads compress Zstandard at once, a whole number from 1, every processor the process may use unless
     * given. One compresses as a single stream on Node's own writer, as an input that fits in one piece always does.
     * Gzip and Deflate compress on one thread whatever this says.
     */
    readonly threads?: number;
}

export interface StreamCompressionSuccessInterface {
    readonly outcome: 'Success';
    // How many bytes came from the source.
    readonly readBytes: number;
    // How many bytes went to the destination.
    readonly writtenBytes: number;
}

export type StreamCompressionResultType =
    StreamCompressionSuccessInterface | CompressionInterruptedInterface | FileSystemFailureInterface;

export type StreamDecompressionResultType =
    | StreamCompressionSuccessInterface
    | CompressionFailureInterface
    | CompressionInterruptedInterface
    | FileSystemFailureInterface;

// The file operations a path endpoint uses. A caller supplying pieces and a writer needs none of them.
export interface StreamCompressionFilesInterface {
    readonly file: Pick<FileInterface, 'move' | 'remove'>;
    readonly fileStream: Pick<FileStreamInterface, 'openAppender' | 'openReader'>;
}

// How a Zstandard compress on several threads shares its work out.
export interface StreamCompressionSharingInterface {
    // Starts the threads for one call, which the call terminates at its end.
    readonly startWorkers: StartCompressionWorkersType;
    // How many bytes of input each thread compresses into a frame; absent, the size pieceBytesFor picks for the options.
    readonly pieceBytes?: number;
}

export interface StreamCompressionInterface {
    /**
     * Compresses a file or a stream of any size a piece at a time, as compress does a buffer, into a file or a write
     * function, holding a piece in memory rather than the whole. A file destination is replaced only once the whole is
     * written. Answers how many bytes were read and written, or the failure that stopped it: Interrupted for a source that
     * failed, or the file system's for a file that couldn't be read or written. A level, long window or thread count
     * outside its range is the caller's defect, so it throws a RangeError, and a thread that couldn't compress, as one
     * out of memory, throws too.
     *
     * Zstandard compresses on every core unless told fewer threads, as the zstd command's `-T0` does, a piece of the input
     * per thread, holding a few pieces per thread in memory. Each piece is a frame that can't reach back into the piece
     * before it, so the output runs a few percent larger than one stream's (see pieceBytesFor).
     *
     * @example
     * const compressed = await StreamCompression.compress({ path: copyPath }, { path: `${copyPath}.zst` }, { format: 'Zstandard' });
     * if(compressed.outcome === 'Failure') return compressed;
     */
    readonly compress: (
        source: StreamCompressionSourceType,
        destination: StreamCompressionDestinationType,
        options: StreamCompressOptionsInterface,
    ) => Promise<StreamCompressionResultType>;
    /**
     * Decompresses a file or a stream of any size a piece at a time, as decompress does a buffer, into a file or a write
     * function, holding a piece and the format's window in memory rather than the whole, with every check decompress
     * makes: TooLarge past maximumBytes, with nothing past it written; Truncated for a source that ends early or is empty;
     * Invalid for data not of its format, damaged, or for Zstandard followed by bytes that are no frame. Interrupted says
     * the source failed, and the file system's own failure a file that couldn't be read or written. A file destination is
     * replaced only once every check has passed. A maximumBytes that isn't a whole number from 0 is the caller's defect,
     * so it throws a RangeError.
     *
     * Zstandard's window is up to 128 MiB, the most the zstd command reads without `--long` or `--memory`, so that is the
     * most a frame holds in memory however large the file.
     *
     * @example
     * const restored = await StreamCompression.decompress({ path: archivePath }, { path: databasePath }, {
     *     format: 'Zstandard',
     *     maximumBytes: 64 * 1024 ** 3,
     * });
     * if(restored.outcome === 'Failure') return restored;
     */
    readonly decompress: (
        source: StreamCompressionSourceType,
        destination: StreamCompressionDestinationType,
        options: DecompressOptionsInterface,
    ) => Promise<StreamDecompressionResultType>;
}

// Any failure a call in pieces answers.
type InPiecesFailureType = CompressionFailureInterface | CompressionInterruptedInterface | FileSystemFailureInterface;

// How many bytes a file source is read in at a time.
const filePieceSizeInBytes = 256 * 1024;

/*
 * How many bytes Node's readers and writers hand over at a time, past zlib's own 16 KiB, so a gigabyte reaches a file
 * in thousands of writes rather than tens of thousands.
 */
const madePieceSizeInBytes = 128 * 1024;

// A file's pieces in order, read through one descriptor, ending with the failure that stopped the read, if any.
async function* filePieces(
    fileStream: Pick<FileStreamInterface, 'openReader'>,
    path: string,
): AsyncGenerator<Uint8Array<ArrayBuffer>, FileSystemFailureInterface | undefined, undefined> {
    const opened = fileStream.openReader(path);
    if(opened.outcome === 'Failure') {
        return opened;
    }
    try {
        let fromByte = 0;
        while(true) {
            const read = opened.reader.readRange({ fromByte, length: filePieceSizeInBytes });
            if(read.outcome === 'Failure') {
                return read;
            }
            if(read.bytes.length === 0) {
                return undefined;
            }
            fromByte += read.bytes.length;
            yield read.bytes;
        }
    }
    finally {
        opened.reader.close();
    }
}

// A stream's pieces in order, ending with no failure of its own: a stream that fails throws, which the reader keeps.
async function* streamPieces(
    pieces: AsyncIterable<Uint8Array>,
): AsyncGenerator<Uint8Array, FileSystemFailureInterface | undefined, undefined> {
    for await(const piece of pieces) {
        yield piece;
    }
    return undefined;
}

// Where a call in pieces writes, and how it settles the destination once the call has ended.
interface PiecesWriterInterface {
    // Writes one piece, answering a failure of the file system's, or undefined once the piece is written.
    readonly write: (bytes: Uint8Array<ArrayBuffer>) => Promise<FileSystemFailureInterface | undefined>;
    // Puts what was written in place, once every piece is written and checked.
    readonly finish: () => FileSystemFailureInterface | undefined;
    // Lets what was written go, after a failure.
    readonly abandon: () => void;
}

/*
 * Removes a file a call wrote beside its destination and won't put in place. A remove the system refuses leaves it,
 * named as writing, which no reader takes for a whole file, so the call's own failure is the one it answers.
 */
function removeWritingFile(file: Pick<FileInterface, 'remove'>, writingPath: string): void {
    bestEffort(
        file.remove(writingPath),
        'a writing file left behind is named as one, and the call answers its own failure',
    );
}

/*
 * The destination opened for writing: a file is written beside its path, under the process's id and a random UUID as
 * File.write's atomic write names its own, so no other writer shares the name, and renamed over the path once finished.
 */
function openDestination(
    files: StreamCompressionFilesInterface,
    destination: StreamCompressionDestinationType,
): { readonly outcome: 'Success'; readonly writer: PiecesWriterInterface } | FileSystemFailureInterface {
    if('write' in destination) {
        return {
            outcome: 'Success',
            writer: {
                write: async function(bytes) {
                    await destination.write(bytes);
                    return undefined;
                },
                finish: function() {
                    return undefined;
                },
                abandon: function() {
                    // What a write function was handed is the caller's, so there is nothing of this call's to let go.
                },
            },
        };
    }
    const writingPath = `${destination.path}.${String(process.pid)}.${Random.uuid()}.writing`;
    const opened = files.fileStream.openAppender(writingPath, { onlyIfMissing: true });
    if(opened.outcome === 'Failure') {
        return opened;
    }
    return {
        outcome: 'Success',
        writer: {
            write: async function(bytes) {
                const appended = opened.appender.append(bytes);
                return appended.outcome === 'Failure' ? appended : undefined;
            },
            finish: function() {
                const closed = opened.appender.close();
                const placed = closed.outcome === 'Failure' ? closed : files.file.move(writingPath, destination.path);
                if(placed.outcome === 'Failure') {
                    removeWritingFile(files.file, writingPath);
                    return placed;
                }
                return undefined;
            },
            abandon: function() {
                bestEffort(
                    opened.appender.close(),
                    'the failure that ended the call is the one to answer, and the remove after says the rest',
                );
                removeWritingFile(files.file, writingPath);
            },
        },
    };
}

/*
 * One call in pieces as it runs: its source, read a piece at a time, its destination, how much it has written, and the
 * failure that ended it. It keeps the bytes it has read and not yet handed on, so a header split across two pieces is
 * read whole, and keeps the failure that ended the source early rather than throwing it.
 */
class PiecesRun {
    readonly source: AsyncGenerator<Uint8Array, FileSystemFailureInterface | undefined, undefined>;
    readonly writer: PiecesWriterInterface;
    readonly format: CompressionFormatType;
    // The most bytes the call may write: a decompress's maximumBytes, and no bound for a compress.
    readonly maximumBytes: number;
    held: Uint8Array = new Uint8Array(0);
    readBytes = 0;
    writtenBytes = 0;
    sourceEnded = false;
    // Why the source ended early: it failed, or its file couldn't be read.
    sourceFailure: CompressionInterruptedInterface | FileSystemFailureInterface | undefined = undefined;
    /*
     * The first failure the call met, from the frame walk, the bound, the source or the destination. It stands above
     * whatever Node's reader says after it, as a frame cut off that Node before 24.22 and 26.10 reads as ending well.
     */
    failure: InPiecesFailureType | undefined = undefined;
    // What the caller's write threw, which goes on up once the call has let its destination go.
    thrown: { readonly thrown: unknown } | undefined = undefined;

    constructor(
        source: AsyncGenerator<Uint8Array, FileSystemFailureInterface | undefined, undefined>,
        writer: PiecesWriterInterface,
        format: CompressionFormatType,
        maximumBytes: number,
    ) {
        this.source = source;
        this.writer = writer;
        this.format = format;
        this.maximumBytes = maximumBytes;
    }

    // Reads one more piece onto what is held: false when the source has ended, or failed, which sourceFailure says.
    async readMore(): Promise<boolean> {
        if(this.sourceEnded) {
            return false;
        }
        let next: IteratorResult<Uint8Array, FileSystemFailureInterface | undefined>;
        try {
            next = await this.source.next();
        }
        catch(error) {
            // The try holds only the source's read. A source fails as the world does, with a code or not.
            rethrowIfBug(error);
            this.sourceEnded = true;
            this.sourceFailure = {
                outcome: 'Failure',
                failure: 'Interrupted',
                message: `the input failed before its end: ${Error.isError(error) ? error.message : String(error)}`,
                code: isErrorNumberException(error) ? error.code : undefined,
            };
            return false;
        }
        if(next.done === true) {
            this.sourceEnded = true;
            this.sourceFailure = next.value;
            return false;
        }
        this.readBytes += next.value.length;
        // Only a header's few bytes are ever held when more is read, so joining them copies little.
        this.held = this.held.length === 0 ? next.value : concatenateBytes([this.held, next.value]);
        return true;
    }

    // Holds at least count bytes, reading as needed: false when the source ends first.
    async hold(count: number): Promise<boolean> {
        while(this.held.length < count) {
            if(!(await this.readMore())) {
                return false;
            }
        }
        return true;
    }

    // The next count bytes, taken off what is held, which holds at least that many.
    take(count: number): Uint8Array {
        const taken = this.held.subarray(0, count);
        this.held = this.held.subarray(count);
        return taken;
    }

    // Up to most bytes, from what is held or else from the next piece: undefined when the source has ended.
    async takeUpTo(most: number): Promise<Uint8Array | undefined> {
        if(this.held.length === 0 && !(await this.readMore())) {
            return undefined;
        }
        return this.take(Math.min(most, this.held.length));
    }

    // Ends the source, as a call that stops before the source's end must, so a file it opened is closed.
    async closeSource(): Promise<void> {
        await this.source.return(undefined);
    }

    // Keeps a failure as the run's, unless the run has already met one.
    fail(failure: InPiecesFailureType): void {
        this.failure ??= failure;
    }

    // Keeps the run's failure when its source ends early: the source's own failure, or Truncated for one that just ended.
    failAtEarlyEnd(): void {
        this.fail(this.sourceFailure ?? compressionFailure('Truncated', this.format, {}));
    }

    // Hands one piece Node made to the destination, within the bound: false once the run has failed and must stop.
    async writeMade(bytes: Uint8Array<ArrayBuffer>): Promise<boolean> {
        if(this.writtenBytes + bytes.length > this.maximumBytes) {
            this.fail(compressionFailure('TooLarge', this.format, { maximumBytes: this.maximumBytes }));
            return false;
        }
        let written: FileSystemFailureInterface | undefined;
        try {
            written = await this.writer.write(plainBytes(bytes));
        }
        catch(thrown) {
            // The try holds only the caller's write, whose throw is the caller's own, kept to go on up as it was.
            rethrowIfBug(thrown);
            this.thrown = { thrown };
            throw thrown;
        }
        if(written !== undefined) {
            this.fail(written);
            return false;
        }
        this.writtenBytes += bytes.length;
        return true;
    }
}

// Every byte left in the source, a piece at a time, keeping the source's failure as the run's.
async function* remainingPieces(run: PiecesRun): AsyncGenerator<Uint8Array, void, undefined> {
    while(true) {
        const piece = await run.takeUpTo(Number.POSITIVE_INFINITY);
        if(piece === undefined) {
            if(run.sourceFailure !== undefined) {
                run.fail(run.sourceFailure);
            }
            return;
        }
        yield piece;
    }
}

/*
 * Runs input through one of Node's transforms, handing what it makes to the destination until the run's bound, and
 * keeps how it failed as the run's. A decompress maps what Node's reader threw to the failure its code names.
 */
async function transformPieces(
    run: PiecesRun,
    input: AsyncIterable<Uint8Array>,
    transform: NodeZlib.Zlib & NodeJS.ReadWriteStream,
    decompressOptions: DecompressOptionsInterface | undefined,
): Promise<void> {
    try {
        await NodeStreamPromises.pipeline(
            input,
            transform,
            async function(made: AsyncIterable<Uint8Array<ArrayBuffer>>) {
                for await(const bytes of made) {
                    if(!(await run.writeMade(bytes))) {
                        return;
                    }
                }
            },
        );
    }
    catch(error) {
        rethrowIfBug(error);
        // The caller's own throw goes on up as it was, not as the pipeline's word for it.
        if(run.thrown !== undefined) {
            throw run.thrown.thrown;
        }
        // A failure the run already kept caused this one, as a pipeline stopped early says.
        if(run.failure !== undefined) {
            return;
        }
        // Otherwise the pipeline holds only Node's transform, which says each failure of the data's by a code.
        if(decompressOptions === undefined || !isErrorNumberException(error) || error.code === undefined) {
            throw error;
        }
        const failure = failureOfCode(error.code, error.message, decompressOptions);
        if(failure === undefined) {
            throw error;
        }
        run.fail(failure);
    }
}

/*
 * The bytes of the Zstandard frame whose header the run holds first, headerLength of them, through its last block
 * and its checksum, walked by the blocks' headers as the bytes pass. A frame that ends early or breaks the format ends
 * the walk with the run's failure kept.
 */
async function* zstandardFrameBytes(
    run: PiecesRun,
    descriptor: number,
    headerLength: number,
): AsyncGenerator<Uint8Array, void, undefined> {
    yield run.take(headerLength);
    while(true) {
        if(!(await run.hold(3))) {
            run.failAtEarlyEnd();
            return;
        }
        // A block header: bit 0 says the last block, bits 1 and 2 its type, the other 21 its size.
        const header = littleEndianAt(run.held, 0, 3);
        const blockType = (header >> 1) & 0b11;
        if(blockType === 3) {
            run.fail(compressionFailure('Invalid', run.format, { words: 'a block is of the reserved type' }));
            return;
        }
        yield run.take(3);
        // A run-length block holds the one byte it repeats; a raw or compressed block holds its size in bytes.
        let remaining = blockType === 1 ? 1 : header >> 3;
        while(remaining > 0) {
            const piece = await run.takeUpTo(remaining);
            if(piece === undefined) {
                run.failAtEarlyEnd();
                return;
            }
            remaining -= piece.length;
            yield piece;
        }
        if((header & 1) === 1) {
            break;
        }
    }
    if((descriptor & 0b100) !== 0) {
        if(!(await run.hold(4))) {
            run.failAtEarlyEnd();
            return;
        }
        yield run.take(4);
    }
}

// Whether the bytes open with a skippable frame's magic, or with as much of it as they hold.
function opensSkippable(bytes: Uint8Array): boolean {
    const firstByte = bytes[0] ?? 0;
    return (
        firstByte >= 0x50 &&
        firstByte <= 0x5f &&
        (isCutOffIn(bytes, 1, SkippableMagicTail) ||
            SkippableMagicTail.every(function(byte, index) {
                return bytes[1 + index] === byte;
            }))
    );
}

/*
 * Reads every Zstandard frame in the source in order, as decompress does: skippable frames passed over, each frame's
 * header and blocks walked as its bytes pass to a reader of Node's of its own, and the walk's own failure kept above
 * Node's, since Node's reader before 24.22 and 26.10 reads only one frame and reads a frame cut off as one that ended
 * well.
 */
async function decompressZstandardPieces(run: PiecesRun, options: DecompressOptionsInterface): Promise<void> {
    let isFirst = true;
    while(run.failure === undefined) {
        if(!(await run.hold(1))) {
            // The end between frames is the source's end, unless the source failed, or held nothing at all.
            if(run.sourceFailure !== undefined || run.readBytes === 0) {
                run.failAtEarlyEnd();
            }
            return;
        }
        if(!(await run.hold(4))) {
            if(run.sourceFailure !== undefined || isCutOffIn(run.held, 0, ZstandardMagic) || opensSkippable(run.held)) {
                run.failAtEarlyEnd();
                return;
            }
        }
        if(opensSkippable(run.held)) {
            if(!(await run.hold(8))) {
                run.failAtEarlyEnd();
                return;
            }
            let remaining = littleEndianAt(run.held, 4, 4);
            run.take(8);
            while(remaining > 0) {
                const piece = await run.takeUpTo(remaining);
                if(piece === undefined) {
                    run.failAtEarlyEnd();
                    return;
                }
                remaining -= piece.length;
            }
            isFirst = false;
            continue;
        }
        const isFrame = ZstandardMagic.every(function(byte, index) {
            return run.held[index] === byte;
        });
        if(!isFrame) {
            const words = isFirst ? 'it opens with no frame' : 'bytes that are no frame follow its last frame';
            run.fail(compressionFailure('Invalid', run.format, { words }));
            return;
        }
        if(!(await run.hold(5))) {
            run.failAtEarlyEnd();
            return;
        }
        // The frame header descriptor, after the magic, laid out as zstandardFrameLength reads it.
        const descriptor = run.held[4] ?? 0;
        if((descriptor & 0b1000) !== 0) {
            run.fail(compressionFailure('Invalid', run.format, { words: 'a frame header sets its reserved bit' }));
            return;
        }
        const singleSegment = (descriptor & 0b10_0000) !== 0;
        const contentSizeLength = [singleSegment ? 1 : 0, 2, 4, 8][descriptor >> 6] ?? 0;
        const dictionaryLength = [0, 1, 2, 4][descriptor & 0b11] ?? 0;
        const headerLength = 5 + (singleSegment ? 0 : 1) + dictionaryLength + contentSizeLength;
        if(!(await run.hold(headerLength))) {
            run.failAtEarlyEnd();
            return;
        }
        if(options.maximumWindowBytes !== undefined && zstandardWindowExceeds(run.held, options.maximumWindowBytes)) {
            run.fail(
                compressionFailure('Invalid', run.format, {
                    words: `frame window exceeds ${options.maximumWindowBytes} bytes`,
                }),
            );
            return;
        }
        await transformPieces(
            run,
            zstandardFrameBytes(run, descriptor, headerLength),
            NodeZlib.createZstdDecompress({
                chunkSize: Math.max(64, Math.min(madePieceSizeInBytes, run.maximumBytes - run.writtenBytes + 1)),
                params: zstandardDecoderParameters(options.maximumWindowBytes),
            }),
            options,
        );
        isFirst = false;
    }
}

/*
 * Runs a call in pieces from its source to its destination, and answers how it went. The destination is put in place
 * only after every check has passed; on a failure, or a throw of the caller's write, it is let go.
 */
async function runInPieces(
    files: StreamCompressionFilesInterface,
    source: StreamCompressionSourceType,
    destination: StreamCompressionDestinationType,
    format: CompressionFormatType,
    maximumBytes: number,
    pass: (run: PiecesRun) => Promise<void>,
): Promise<StreamCompressionSuccessInterface | InPiecesFailureType> {
    const opened = openDestination(files, destination);
    if(opened.outcome === 'Failure') {
        return opened;
    }
    const pieces = 'path' in source ? filePieces(files.fileStream, source.path) : streamPieces(source.pieces);
    const run = new PiecesRun(pieces, opened.writer, format, maximumBytes);
    let finished = false;
    try {
        await pass(run);
        await run.closeSource();
        if(run.failure !== undefined) {
            return run.failure;
        }
        const placed = run.writer.finish();
        finished = true;
        if(placed !== undefined) {
            return placed;
        }
        return { outcome: 'Success', readBytes: run.readBytes, writtenBytes: run.writtenBytes };
    }
    finally {
        if(!finished) {
            run.writer.abandon();
            await run.closeSource();
        }
    }
}

// Node's writer for the format, at the level asked for, Zstandard's with its checksum.
function compressorFor(options: CompressOptionsInterface): NodeZlib.Zlib & NodeJS.ReadWriteStream {
    const levelOptions = options.level === undefined ? {} : { level: options.level };
    switch(options.format) {
        case 'Zstandard':
            return NodeZlib.createZstdCompress({
                chunkSize: madePieceSizeInBytes,
                params: zstandardParameters(options),
            });
        case 'Gzip':
            return NodeZlib.createGzip({ ...levelOptions, chunkSize: madePieceSizeInBytes });
        case 'Deflate':
            return NodeZlib.createDeflate({ ...levelOptions, chunkSize: madePieceSizeInBytes });
    }
}

// Throws a RangeError for a thread count that isn't a whole number from 1, the caller's defect.
function refuseBadThreads(options: StreamCompressOptionsInterface): void {
    if(options.threads !== undefined && (!Number.isSafeInteger(options.threads) || options.threads < 1)) {
        throw new RangeError(`threads is a whole number from 1, not ${String(options.threads)}`);
    }
}

/*
 * How many bytes of input each thread compresses into a frame of its own. A frame can't reach back into the piece
 * before it, so each piece starts with none of the window one stream would have, and the larger the piece the less of
 * it starts that way, while memory holds a few pieces per thread. Measured on 865 MiB of the house's conversations as a
 * tar, at level 19 with a 128 MiB long window, against the zstd command's own threads on one stream: pieces of 8 MiB
 * came out 12.7% larger, of 32 MiB 4.6%, of 64 MiB 2.7%, and of 128 MiB 1.4%.
 *
 * So a piece is 32 MiB, four of level 19's 8 MiB windows, as the zstd command gives each of its own threads four
 * windows of work. A long window grows the piece to half the window, 64 MiB for 128 MiB, which halves what the window
 * loses for twice the memory, about 2 GiB of pieces in flight on sixteen threads.
 */
function pieceBytesFor(options: CompressOptionsInterface): number {
    const pieceBytes = 32 * 1024 * 1024;
    return options.longWindowBytes === undefined ? pieceBytes : Math.max(pieceBytes, options.longWindowBytes / 2);
}

/*
 * How many pieces per thread may be read and not yet written: one compressing and one waiting, read ahead or done and
 * waiting on an earlier piece, so no thread waits on the read and memory holds no more than this many pieces per thread.
 */
const piecesInFlightPerThread = 2;

// The next piece of the source, up to pieceBytes of it, in a buffer of its own: undefined once the source has ended.
async function nextPiece(run: PiecesRun, pieceBytes: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
    // Allocated at the piece's full size once bytes come, its pages taken only as they are filled.
    let piece: Uint8Array<ArrayBuffer> | undefined;
    let filled = 0;
    while(filled < pieceBytes) {
        const bytes = await run.takeUpTo(pieceBytes - filled);
        if(bytes === undefined) {
            break;
        }
        // Copied rather than kept, so a source that reuses its buffer for its next piece changes nothing here.
        piece ??= new Uint8Array(pieceBytes);
        piece.set(bytes, filled);
        filled += bytes.length;
    }
    return piece?.subarray(0, filled);
}

// The first piece, then every byte left in the source, as remainingPieces reads it.
async function* firstThenRemaining(
    first: Uint8Array | undefined,
    run: PiecesRun,
): AsyncGenerator<Uint8Array, void, undefined> {
    if(first !== undefined) {
        yield first;
    }
    yield* remainingPieces(run);
}

// Writes a piece's frame once it is compressed: false once the run has failed and must stop.
async function writeFrame(run: PiecesRun, compressing: Promise<CompressedPieceType> | undefined): Promise<boolean> {
    if(compressing === undefined) {
        return true;
    }
    const compressed = await compressing;
    if(compressed.outcome === 'Thrown') {
        throw compressed.thrown;
    }
    return run.writeMade(compressed.frame);
}

/*
 * Compresses the run's source to Zstandard on as many as threads threads, a piece each, and writes their frames in the
 * input's order. Reading waits while the most pieces in flight are, so a slow destination slows the read. The threads
 * are terminated at the end, however the run ends.
 */
async function compressZstandardInParallel(
    run: PiecesRun,
    options: CompressOptionsInterface,
    threads: number,
    sharing: StreamCompressionSharingInterface,
): Promise<void> {
    const pieceBytes = sharing.pieceBytes ?? pieceBytesFor(options);
    const first = await nextPiece(run, pieceBytes);
    // An input that fits in one piece has nothing to share out, so it compresses as one thread does, starting none.
    if(first === undefined || !(await run.hold(1))) {
        await transformPieces(run, firstThenRemaining(first, run), compressorFor(options), undefined);
        return;
    }
    const workers = sharing.startWorkers(threads, zstandardParameters(options));
    try {
        const inFlight: Promise<CompressedPieceType>[] = [];
        let piece: Uint8Array<ArrayBuffer> | undefined = first;
        while(piece !== undefined) {
            inFlight.push(workers.compress(piece));
            if(inFlight.length >= threads * piecesInFlightPerThread && !(await writeFrame(run, inFlight.shift()))) {
                return;
            }
            piece = await nextPiece(run, pieceBytes);
        }
        if(run.sourceFailure !== undefined) {
            run.fail(run.sourceFailure);
            return;
        }
        while(inFlight.length > 0) {
            if(!(await writeFrame(run, inFlight.shift()))) {
                return;
            }
        }
    }
    finally {
        await workers.terminate();
    }
}

// StreamCompression.compress once its options have been checked.
async function compressCheckedInPieces(
    files: StreamCompressionFilesInterface,
    sharing: StreamCompressionSharingInterface,
    source: StreamCompressionSourceType,
    destination: StreamCompressionDestinationType,
    options: StreamCompressOptionsInterface,
): Promise<StreamCompressionResultType> {
    const threads = options.threads ?? Machine.processorCount();
    const compressed = await runInPieces(
        files,
        source,
        destination,
        options.format,
        Number.POSITIVE_INFINITY,
        async function(run) {
            if(options.format === 'Zstandard' && threads > 1) {
                await compressZstandardInParallel(run, options, threads, sharing);
            }
            else {
                await transformPieces(run, remainingPieces(run), compressorFor(options), undefined);
            }
        },
    );
    if(compressed.outcome === 'Success') {
        return compressed;
    }
    // A compress has no bound and walks no frames, so a failure of the data's here is this module's defect.
    if('path' in compressed || compressed.failure === 'Interrupted') return compressed;
    throw new BugError(`StreamCompression.compress met a failure only a decompress has: ${compressed.message}`);
}

/*
 * Bind a stream codec to the file capabilities used for path endpoints, and to how a Zstandard compress shares its work
 * out, which a test hands in to set how long each piece takes and how large it is.
 */
export function streamCompressionOver(
    files: StreamCompressionFilesInterface,
    sharing: StreamCompressionSharingInterface = { startWorkers: startCompressionWorkers },
): StreamCompressionInterface {
    return {
        compress: function(source, destination, options) {
            refuseBadCompressOptions(options);
            refuseBadThreads(options);
            return compressCheckedInPieces(files, sharing, source, destination, options);
        },
        decompress: function(source, destination, options) {
            refuseBadMaximum(options);
            return runInPieces(files, source, destination, options.format, options.maximumBytes, async function(run) {
                if(options.format === 'Zstandard') {
                    await decompressZstandardPieces(run, options);
                }
                else {
                    const decompressor =
                        options.format === 'Gzip'
                            ? NodeZlib.createGunzip({ chunkSize: madePieceSizeInBytes })
                            : NodeZlib.createInflate({ chunkSize: madePieceSizeInBytes });
                    await transformPieces(run, remainingPieces(run), decompressor, options);
                }
            });
        },
    };
}

export const StreamCompression: StreamCompressionInterface = streamCompressionOver({
    file: File,
    fileStream: FileStream,
});
