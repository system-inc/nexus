/*
 * Compressing bytes in memory and reading them back, in the three formats the house keeps: Zstandard for databases and
 * their backups, Gzip for logs and scripts sent to a remote `gzip -dc`, and Deflate inside git's objects.
 *
 * decompress takes the most bytes it may make as a required option, since what it reads often came from elsewhere, a
 * download or a pack, and a few kilobytes can decompress to gigabytes. It answers a result in Adamic's host shape,
 * `{ outcome: 'Success', bytes }` or `{ outcome: 'Failure', failure, message }`: data past the bound, cut off, or not
 * of its format is the world saying no, where Node throws each, the bound as a RangeError a catch would take for a bug.
 *
 * Node's Zstandard reader is wrong in two ways this module answers for. It reads only the first frame of several,
 * dropping the rest as if they weren't there, though the format says a reader reads every frame in order, as the zstd
 * command does and as a file written in parts holds. And it answers a frame cut off anywhere as a success with no
 * bytes, so a backup that downloaded halfway restores as an empty database. So the frames are found here first, by the
 * headers the format gives every frame and block, and each read on its own: a frame that ends early is Truncated.
 *
 * A Zstandard frame compress writes carries the checksum the format allows, which Node leaves off and the zstd command
 * writes, so damage in its middle reads as Invalid rather than as other bytes.
 *
 * Each format reads what comes after its data as its own tools do. Zstandard refuses bytes after its last frame, as
 * zstd does. Gzip reads member after member, as `gzip -d` does, and lets zeros after the last one go, as a tape's
 * padding is. Deflate stops at its stream's end and leaves what follows unread, since git keeps its objects as Deflate
 * streams one after another in a pack.
 *
 * Deflate here is Deflate in its zlib wrapper, with a header and a checksum, as Node's deflate, git and the web's
 * CompressionStream('deflate') all mean by it.
 *
 * compressInPieces and decompressInPieces do the same for a file or a stream of any size, a piece at a time, so memory
 * holds a piece and the format's own window rather than the whole: a database snapshot of gigabytes, or an archive tar
 * reads as it comes out. Each holds every check the whole-buffer form holds, Zstandard's frames and blocks walked by
 * their headers as the bytes pass, and answers the same failures, with Interrupted for a source that failed before its
 * end and the file system's own failure for a file that couldn't be read or written.
 */

// Dependencies - Node
import * as NodeBuffer from 'node:buffer';
import * as NodeStreamPromises from 'node:stream/promises';
import * as NodeZlib from 'node:zlib';

// Dependencies - Nexus
import { concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { BugError, rethrowIfBug } from '@nexus/source/errors/Bug';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';
import { File } from '@nexus/source/file-system/File';
import { FileStream } from '@nexus/source/file-system/FileStream';
import type { FileSystemFailureInterface } from '@nexus/source/file-system/FileSystemResult';
import { randomUuid } from '@nexus/source/security/random/Random';

export type CompressionFormatType = 'Zstandard' | 'Gzip' | 'Deflate';

export interface CompressOptionsInterface {
    readonly format: CompressionFormatType;
    /*
     * How hard to compress, trading time for size: a whole number from 1 to 22 for Zstandard, 3 unless given, and from
     * 0, which stores without compressing, to 9 for Gzip and Deflate, 6 unless given.
     */
    readonly level?: number;
}

export interface DecompressOptionsInterface {
    readonly format: CompressionFormatType;
    // The most bytes the data may decompress to, a whole number from 0; past it, decompress stops and answers TooLarge.
    readonly maximumBytes: number;
}

/*
 * Why data didn't decompress, as a closed set:
 * - TooLarge: it decompresses to more than maximumBytes; no more than that much is made before it stops.
 * - Truncated: it ends before its data does, as a download or a write cut short leaves it, or it is empty.
 * - Invalid: it is not of the format, it is damaged so that its checksum or its data doesn't hold, or for Zstandard,
 *   bytes that are no frame follow its last frame.
 */
export type CompressionFailureKindType = 'TooLarge' | 'Truncated' | 'Invalid';

export interface CompressionFailureInterface {
    readonly outcome: 'Failure';
    readonly failure: CompressionFailureKindType;
    // Says the format, and for Invalid what the format's reader found: "the data is not valid Gzip: incorrect header check".
    readonly message: string;
}

export type DecompressResultType =
    { readonly outcome: 'Success'; readonly bytes: Uint8Array<ArrayBuffer> } | CompressionFailureInterface;

// The levels each format takes. Node clamps a Zstandard level past 22 to 22 without a word, so the range is held here.
const levelRanges: Readonly<Record<CompressionFormatType, { readonly lowest: number; readonly highest: number }>> = {
    Zstandard: { lowest: 1, highest: 22 },
    Gzip: { lowest: 0, highest: 9 },
    Deflate: { lowest: 0, highest: 9 },
};

/*
 * Node's bytes as a plain Uint8Array over the same memory, with no copy, so a caller never holds a Buffer, whose slice
 * shares its memory where a Uint8Array's copies, and which compares unequal to the same bytes in a Uint8Array.
 */
function plainBytes(buffer: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.length);
}

// Throws a RangeError for a level outside the format's range, the caller's defect.
function refuseBadLevel(options: CompressOptionsInterface): void {
    const range = levelRanges[options.format];
    if(
        options.level !== undefined &&
        (!Number.isInteger(options.level) || options.level < range.lowest || options.level > range.highest)
    ) {
        throw new RangeError(
            `a ${options.format} level is a whole number from ${String(range.lowest)} to ` +
                `${String(range.highest)}, not ${String(options.level)}`,
        );
    }
}

// The parameters Node's Zstandard writer takes for the options: the checksum always, and the level when given.
function zstandardParameters(options: CompressOptionsInterface): Record<number, number> {
    return {
        [NodeZlib.constants.ZSTD_c_checksumFlag]: 1,
        ...(options.level === undefined ? {} : { [NodeZlib.constants.ZSTD_c_compressionLevel]: options.level }),
    };
}

/**
 * The content compressed in the format asked for: text as UTF-8, bytes as they are. A level outside the format's range
 * is the caller's defect, so it throws a RangeError.
 *
 * @example
 * const packed = bytesToBase64(compress(script, { format: 'Gzip', level: 9 }));
 */
export function compress(content: string | Uint8Array, options: CompressOptionsInterface): Uint8Array<ArrayBuffer> {
    const bytes = typeof content === 'string' ? utf8ToBytes(content) : content;
    refuseBadLevel(options);
    switch(options.format) {
        case 'Zstandard':
            return plainBytes(NodeZlib.zstdCompressSync(bytes, { params: zstandardParameters(options) }));
        case 'Gzip':
            return plainBytes(NodeZlib.gzipSync(bytes, options.level === undefined ? {} : { level: options.level }));
        case 'Deflate':
            return plainBytes(NodeZlib.deflateSync(bytes, options.level === undefined ? {} : { level: options.level }));
    }
}

// A failure with its message.
function compressionFailure(
    failure: CompressionFailureKindType,
    format: CompressionFormatType,
    details: { readonly maximumBytes?: number; readonly words?: string },
): CompressionFailureInterface {
    const messages: Readonly<Record<CompressionFailureKindType, string>> = {
        TooLarge: `the ${format} data decompresses to more than ${String(details.maximumBytes)} bytes`,
        Truncated: `the ${format} data is cut off before its end`,
        Invalid: `the data is not valid ${format}: ${details.words ?? 'it is damaged'}`,
    };
    return { outcome: 'Failure', failure, message: messages[failure] };
}

/*
 * The failure a code of Node's reader names, or undefined for one that is no failure of the data's. Node says output
 * past maxOutputLength with a RangeError of its own code, data that ends early with zlib's Z_BUF_ERROR, and damage
 * with Z_DATA_ERROR or one of zstd's own codes.
 */
function failureOfCode(
    code: string,
    words: string,
    options: DecompressOptionsInterface,
): CompressionFailureInterface | undefined {
    if(code === 'ERR_BUFFER_TOO_LARGE') {
        return compressionFailure('TooLarge', options.format, { maximumBytes: options.maximumBytes });
    }
    if(code === 'Z_BUF_ERROR') {
        return compressionFailure('Truncated', options.format, {});
    }
    if(code === 'Z_DATA_ERROR' || code.startsWith('ZSTD_error_')) {
        return compressionFailure('Invalid', options.format, { words: words.toLowerCase() });
    }
    return undefined;
}

// Reads bytes with Node's reader for the format, making at most most bytes, or answers the failure it threw.
function readWithNode(bytes: Uint8Array, most: number, options: DecompressOptionsInterface): DecompressResultType {
    // Node takes no bound below one byte, so a bound of zero is held by the length check after.
    const maximumOutputLength = Math.min(Math.max(most, 1), NodeBuffer.constants.MAX_LENGTH);
    let decompressed: Uint8Array<ArrayBuffer>;
    try {
        switch(options.format) {
            case 'Zstandard':
                decompressed = NodeZlib.zstdDecompressSync(bytes, { maxOutputLength: maximumOutputLength });
                break;
            case 'Gzip':
                decompressed = NodeZlib.gunzipSync(bytes, { maxOutputLength: maximumOutputLength });
                break;
            case 'Deflate':
                decompressed = NodeZlib.inflateSync(bytes, { maxOutputLength: maximumOutputLength });
                break;
        }
    }
    catch(error) {
        // The try holds only Node's reader, which says each failure of the data's by a code; anything else, as an
        // allocation the system refused, goes on up.
        if(!isErrorNumberException(error) || error.code === undefined) {
            throw error;
        }
        const failure = failureOfCode(error.code, error.message, options);
        if(failure === undefined) {
            throw error;
        }
        return failure;
    }
    if(decompressed.length > most) {
        return compressionFailure('TooLarge', options.format, { maximumBytes: options.maximumBytes });
    }
    return { outcome: 'Success', bytes: plainBytes(decompressed) };
}

// The four bytes every Zstandard frame opens with, 0xFD2FB528 little-endian.
const zstandardMagic = [0x28, 0xb5, 0x2f, 0xfd] as const;

// A skippable frame opens with 0x184D2A50 to 0x184D2A5F little-endian: any of sixteen first bytes, then these three.
const skippableMagicTail = [0x2a, 0x4d, 0x18] as const;

// The Zstandard frames found in bytes, each whole, skippable frames left out, or why the bytes aren't whole frames.
type ZstandardFramesType =
    | { readonly outcome: 'Frames'; readonly frames: readonly Uint8Array[] }
    | { readonly outcome: 'Truncated' }
    | { readonly outcome: 'Invalid'; readonly words: string };

// A little-endian whole number of length bytes at offset, which the caller has checked are there.
function littleEndianAt(bytes: Uint8Array, offset: number, length: number): number {
    let value = 0;
    for(let index = length - 1; index >= 0; index--) {
        value = value * 256 + (bytes[offset + index] ?? 0);
    }
    return value;
}

// Whether the bytes from offset to the end are the start of the expected bytes, as a frame cut off in its magic is.
function isCutOffIn(bytes: Uint8Array, offset: number, expected: readonly number[]): boolean {
    const remaining = bytes.subarray(offset);
    return (
        remaining.length < expected.length &&
        remaining.every(function(byte, index) {
            return byte === expected[index];
        })
    );
}

/*
 * The length of the Zstandard frame at offset, read from its header and its blocks' headers as RFC 8878 lays them out,
 * without decoding a block: undefined when the bytes end before the frame does, or words for a header the format
 * doesn't allow.
 */
function zstandardFrameLength(bytes: Uint8Array, offset: number): number | undefined | { readonly words: string } {
    // The frame header descriptor, after the magic: bits 7 and 6 size the content's size field, bit 5 says one segment,
    // bit 3 is reserved, bit 2 says a checksum ends the frame, bits 1 and 0 size the dictionary's identifier.
    const descriptor = bytes[offset + 4];
    if(descriptor === undefined) {
        return undefined;
    }
    if((descriptor & 0b1000) !== 0) {
        return { words: 'a frame header sets its reserved bit' };
    }
    const contentSizeFlag = descriptor >> 6;
    const singleSegment = (descriptor & 0b10_0000) !== 0;
    const contentSizeLength = [singleSegment ? 1 : 0, 2, 4, 8][contentSizeFlag] ?? 0;
    const dictionaryLength = [0, 1, 2, 4][descriptor & 0b11] ?? 0;
    const windowLength = singleSegment ? 0 : 1;
    let position = offset + 5 + windowLength + dictionaryLength + contentSizeLength;
    while(true) {
        if(position + 3 > bytes.length) {
            return undefined;
        }
        // A block header: bit 0 says the last block, bits 1 and 2 its type, the other 21 its size.
        const header = littleEndianAt(bytes, position, 3);
        const lastBlock = (header & 1) === 1;
        const blockType = (header >> 1) & 0b11;
        const blockSize = header >> 3;
        if(blockType === 3) {
            return { words: 'a block is of the reserved type' };
        }
        // A run-length block holds the one byte it repeats; a raw or compressed block holds its size in bytes.
        position += 3 + (blockType === 1 ? 1 : blockSize);
        if(lastBlock) {
            break;
        }
    }
    position += (descriptor & 0b100) === 0 ? 0 : 4;
    return position > bytes.length ? undefined : position - offset;
}

// Every Zstandard frame in bytes, in order, each sliced whole for Node's reader, which reads only one.
function zstandardFrames(bytes: Uint8Array): ZstandardFramesType {
    if(bytes.length === 0) {
        return { outcome: 'Truncated' };
    }
    const frames: Uint8Array[] = [];
    let offset = 0;
    while(offset < bytes.length) {
        if(isCutOffIn(bytes, offset, zstandardMagic)) {
            return { outcome: 'Truncated' };
        }
        const firstByte = bytes[offset] ?? 0;
        const isSkippable =
            firstByte >= 0x50 &&
            firstByte <= 0x5f &&
            (isCutOffIn(bytes, offset + 1, skippableMagicTail) ||
                skippableMagicTail.every(function(byte, index) {
                    return bytes[offset + 1 + index] === byte;
                }));
        if(isSkippable) {
            if(offset + 8 > bytes.length) {
                return { outcome: 'Truncated' };
            }
            offset += 8 + littleEndianAt(bytes, offset + 4, 4);
            if(offset > bytes.length) {
                return { outcome: 'Truncated' };
            }
            continue;
        }
        const isFrame = zstandardMagic.every(function(byte, index) {
            return bytes[offset + index] === byte;
        });
        if(!isFrame) {
            const words = offset === 0 ? 'it opens with no frame' : 'bytes that are no frame follow its last frame';
            return { outcome: 'Invalid', words };
        }
        const length = zstandardFrameLength(bytes, offset);
        if(length === undefined) {
            return { outcome: 'Truncated' };
        }
        if(typeof length === 'object') {
            return { outcome: 'Invalid', words: length.words };
        }
        frames.push(bytes.subarray(offset, offset + length));
        offset += length;
    }
    return { outcome: 'Frames', frames };
}

// Reads every Zstandard frame in order, holding maximumBytes across them all.
function decompressZstandard(bytes: Uint8Array, options: DecompressOptionsInterface): DecompressResultType {
    const found = zstandardFrames(bytes);
    if(found.outcome === 'Truncated') {
        return compressionFailure('Truncated', options.format, {});
    }
    if(found.outcome === 'Invalid') {
        return compressionFailure('Invalid', options.format, { words: found.words });
    }
    const pieces: Uint8Array<ArrayBuffer>[] = [];
    let made = 0;
    for(const frame of found.frames) {
        const read = readWithNode(frame, options.maximumBytes - made, options);
        if(read.outcome === 'Failure') {
            return read;
        }
        pieces.push(read.bytes);
        made += read.bytes.length;
    }
    return {
        outcome: 'Success',
        bytes: pieces.length === 1 && pieces[0] !== undefined ? pieces[0] : concatenateBytes(pieces),
    };
}

// Throws a RangeError for a maximumBytes that isn't a whole number from 0, the caller's defect.
function refuseBadMaximum(options: DecompressOptionsInterface): void {
    if(!Number.isSafeInteger(options.maximumBytes) || options.maximumBytes < 0) {
        throw new RangeError(`maximumBytes is a whole number from 0, not ${String(options.maximumBytes)}`);
    }
}

/**
 * The bytes compressed data holds, making no more than maximumBytes of them, or why it can't: TooLarge, Truncated or
 * Invalid. A maximumBytes that isn't a whole number from 0 is the caller's defect, so it throws a RangeError.
 *
 * @example
 * const restored = decompress(downloaded, { format: 'Zstandard', maximumBytes: 16 * 1024 ** 3 });
 * if(restored.outcome === 'Failure') return restored;
 * File.write(databasePath, restored.bytes);
 */
export function decompress(bytes: Uint8Array, options: DecompressOptionsInterface): DecompressResultType {
    refuseBadMaximum(options);
    if(options.format === 'Zstandard') {
        return decompressZstandard(bytes, options);
    }
    return readWithNode(bytes, options.maximumBytes, options);
}

/*
 * Where compressInPieces and decompressInPieces read: a file, by its path, a piece at a time, or bytes from anything
 * that hands them over in order, as a socket, a child's output, or a Node or web stream does. A source left early,
 * because the call failed, is ended through its iterator's return, which destroys a Node stream.
 */
export type CompressionSourceType = { readonly path: string } | { readonly pieces: AsyncIterable<Uint8Array> };

/*
 * Where they write. A file, by its path, is written beside it under a name only this call holds and renamed over it
 * once every byte is written and checked, so a reader never finds part of one, and whatever was at the path stays as it
 * was when the call fails. A write function is handed each piece in order, and a promise it answers is waited on before
 * the next, so a slow consumer slows the read rather than letting pieces pile up; what it throws goes on up, as its
 * own. A decompress that fails after handing a write function some pieces has handed it part of the data.
 */
export type CompressionDestinationType =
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

export interface CompressionInPiecesSuccessInterface {
    readonly outcome: 'Success';
    // How many bytes came from the source.
    readonly readBytes: number;
    // How many bytes went to the destination.
    readonly writtenBytes: number;
}

export type CompressInPiecesResultType =
    CompressionInPiecesSuccessInterface | CompressionInterruptedInterface | FileSystemFailureInterface;

export type DecompressInPiecesResultType =
    | CompressionInPiecesSuccessInterface
    | CompressionFailureInterface
    | CompressionInterruptedInterface
    | FileSystemFailureInterface;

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
    path: string,
): AsyncGenerator<Uint8Array<ArrayBuffer>, FileSystemFailureInterface | undefined, undefined> {
    const opened = FileStream.openReader(path);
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
function removeWritingFile(writingPath: string): void {
    // cohere-disable-next-line nexus/correctness-require-used-outcome -- a writing file left behind is named as one, and the call answers its own failure
    File.remove(writingPath);
}

/*
 * The destination opened for writing: a file is written beside its path, under the process's id and a random UUID as
 * File.write's atomic write names its own, so no other writer shares the name, and renamed over the path once finished.
 */
function openDestination(
    destination: CompressionDestinationType,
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
    const writingPath = `${destination.path}.${String(process.pid)}.${randomUuid()}.writing`;
    const opened = FileStream.openAppender(writingPath, { onlyIfMissing: true });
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
                const placed = closed.outcome === 'Failure' ? closed : File.move(writingPath, destination.path);
                if(placed.outcome === 'Failure') {
                    removeWritingFile(writingPath);
                    return placed;
                }
                return undefined;
            },
            abandon: function() {
                // cohere-disable-next-line nexus/correctness-require-used-outcome -- the failure that ended the call is the one to answer, and the remove after says the rest
                opened.appender.close();
                removeWritingFile(writingPath);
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
     * whatever Node's reader says after it, as a frame cut off that Node then reads as ending well.
     */
    failure: InPiecesFailureType | undefined = undefined;
    // What the caller's write threw, which goes on up once the call has let its destination go.
    thrown: { readonly thrown: unknown } | undefined = undefined;

    constructor(
        source: CompressionSourceType,
        writer: PiecesWriterInterface,
        format: CompressionFormatType,
        maximumBytes: number,
    ) {
        this.source = 'path' in source ? filePieces(source.path) : streamPieces(source.pieces);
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
        (isCutOffIn(bytes, 1, skippableMagicTail) ||
            skippableMagicTail.every(function(byte, index) {
                return bytes[1 + index] === byte;
            }))
    );
}

/*
 * Reads every Zstandard frame in the source in order, as decompress does: skippable frames passed over, each frame's
 * header and blocks walked as its bytes pass to a reader of Node's of its own, since Node's reads only one frame, and
 * the walk's own failure kept above Node's, since Node reads a frame cut off as one that ended well.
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
            if(run.sourceFailure !== undefined || isCutOffIn(run.held, 0, zstandardMagic) || opensSkippable(run.held)) {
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
        const isFrame = zstandardMagic.every(function(byte, index) {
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
        await transformPieces(
            run,
            zstandardFrameBytes(run, descriptor, headerLength),
            NodeZlib.createZstdDecompress({ chunkSize: madePieceSizeInBytes }),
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
    source: CompressionSourceType,
    destination: CompressionDestinationType,
    format: CompressionFormatType,
    maximumBytes: number,
    pass: (run: PiecesRun) => Promise<void>,
): Promise<CompressionInPiecesSuccessInterface | InPiecesFailureType> {
    const opened = openDestination(destination);
    if(opened.outcome === 'Failure') {
        return opened;
    }
    const run = new PiecesRun(source, opened.writer, format, maximumBytes);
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
            return NodeZlib.createGzip({ chunkSize: madePieceSizeInBytes, ...levelOptions });
        case 'Deflate':
            return NodeZlib.createDeflate({ chunkSize: madePieceSizeInBytes, ...levelOptions });
    }
}

// Whether a failure is one of the data's, TooLarge, Truncated or Invalid, which only a decompress meets.
function isDataFailure(failure: InPiecesFailureType): failure is CompressionFailureInterface {
    return failure.failure === 'TooLarge' || failure.failure === 'Truncated' || failure.failure === 'Invalid';
}

// compressInPieces once its options have been checked.
async function compressCheckedInPieces(
    source: CompressionSourceType,
    destination: CompressionDestinationType,
    options: CompressOptionsInterface,
): Promise<CompressInPiecesResultType> {
    const compressed = await runInPieces(
        source,
        destination,
        options.format,
        Number.POSITIVE_INFINITY,
        async function(run) {
            await transformPieces(run, remainingPieces(run), compressorFor(options), undefined);
        },
    );
    if(compressed.outcome === 'Success') {
        return compressed;
    }
    // A compress has no bound and walks no frames, so a failure of the data's here is this module's defect.
    if(isDataFailure(compressed)) {
        throw new BugError(`compressInPieces met a failure only a decompress has: ${compressed.message}`);
    }
    return compressed;
}

/**
 * Compresses a file or a stream of any size a piece at a time, as compress does a buffer, into a file or a write
 * function, holding a piece in memory rather than the whole. A file destination is replaced only once the whole is
 * written. Answers how many bytes were read and written, or the failure that stopped it: Interrupted for a source that
 * failed, or the file system's for a file that couldn't be read or written. A level outside the format's range is the
 * caller's defect, so it throws a RangeError.
 *
 * Node's Zstandard writer works on one thread, where the zstd command's `-T0` works on every core, so a large file at a
 * high level takes several times as long here.
 *
 * @example
 * const compressed = await compressInPieces({ path: copyPath }, { path: `${copyPath}.zst` }, { format: 'Zstandard' });
 * if(compressed.outcome === 'Failure') return compressed;
 */
export function compressInPieces(
    source: CompressionSourceType,
    destination: CompressionDestinationType,
    options: CompressOptionsInterface,
): Promise<CompressInPiecesResultType> {
    refuseBadLevel(options);
    return compressCheckedInPieces(source, destination, options);
}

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
 * const restored = await decompressInPieces({ path: archivePath }, { path: databasePath }, {
 *     format: 'Zstandard',
 *     maximumBytes: 64 * 1024 ** 3,
 * });
 * if(restored.outcome === 'Failure') return restored;
 */
export function decompressInPieces(
    source: CompressionSourceType,
    destination: CompressionDestinationType,
    options: DecompressOptionsInterface,
): Promise<DecompressInPiecesResultType> {
    refuseBadMaximum(options);
    return runInPieces(source, destination, options.format, options.maximumBytes, async function(run) {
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
}
