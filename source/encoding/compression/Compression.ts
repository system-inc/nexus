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
 */

// Dependencies - Node
import * as NodeBuffer from 'node:buffer';
import * as NodeZlib from 'node:zlib';

// Dependencies - Nexus
import { concatenateBytes, utf8ToBytes } from '@nexus/source/encoding/ByteEncoding';
import { isErrorNumberException } from '@nexus/source/errors/ErrorNumberException';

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

/**
 * The content compressed in the format asked for: text as UTF-8, bytes as they are. A level outside the format's range
 * is the caller's defect, so it throws a RangeError.
 *
 * @example
 * const packed = bytesToBase64(compress(script, { format: 'Gzip', level: 9 }));
 */
export function compress(content: string | Uint8Array, options: CompressOptionsInterface): Uint8Array<ArrayBuffer> {
    const bytes = typeof content === 'string' ? utf8ToBytes(content) : content;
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
    switch(options.format) {
        case 'Zstandard':
            return plainBytes(
                NodeZlib.zstdCompressSync(bytes, {
                    params: {
                        [NodeZlib.constants.ZSTD_c_checksumFlag]: 1,
                        ...(options.level === undefined
                            ? {}
                            : { [NodeZlib.constants.ZSTD_c_compressionLevel]: options.level }),
                    },
                }),
            );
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
    if(!Number.isSafeInteger(options.maximumBytes) || options.maximumBytes < 0) {
        throw new RangeError(`maximumBytes is a whole number from 0, not ${String(options.maximumBytes)}`);
    }
    if(options.format === 'Zstandard') {
        return decompressZstandard(bytes, options);
    }
    return readWithNode(bytes, options.maximumBytes, options);
}
