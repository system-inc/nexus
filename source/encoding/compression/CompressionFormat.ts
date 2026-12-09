// Parameters, bounds, error codes and frame headers shared by whole-buffer and streaming codecs.

// Dependencies - Node
import * as NodeZlib from 'node:zlib';

// Dependencies - Nexus
import type {
    CompressionFailureInterface,
    CompressionFailureKindType,
    CompressionFormatType,
    CompressOptionsInterface,
    DecompressOptionsInterface,
} from '@nexus/source/encoding/compression/Compression';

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
export function plainBytes(buffer: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.length);
}

/*
 * The long window's bounds in bytes. 1 KiB is the least window Zstandard has; past 128 MiB a frame needs its reader told
 * to allow more memory, which neither Node's reader nor the zstd command does unless asked, so a longer window would
 * write archives nothing reads by default.
 */
const longWindowRange = { lowest: 1024, highest: 128 * 1024 * 1024 } as const;

/*
 * Throws a RangeError for options that are the caller's defect: a level outside the format's range, or a long window
 * that isn't a power of two within its bounds or is asked of a format other than Zstandard.
 */
export function refuseBadCompressOptions(options: CompressOptionsInterface): void {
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
    if(options.longWindowBytes === undefined) {
        return;
    }
    if(options.format !== 'Zstandard') {
        throw new RangeError(`a long window is Zstandard's alone, and ${options.format} has none`);
    }
    if(
        !Number.isInteger(Math.log2(options.longWindowBytes)) ||
        options.longWindowBytes < longWindowRange.lowest ||
        options.longWindowBytes > longWindowRange.highest
    ) {
        throw new RangeError(
            `a long window is a power of two from ${String(longWindowRange.lowest)} to ` +
                `${String(longWindowRange.highest)} bytes, not ${String(options.longWindowBytes)}`,
        );
    }
}

/*
 * The parameters Node's Zstandard writer takes for the options: the checksum always, the level when given, and for a
 * long window the window's size as a power of two with long-distance matching on, as the zstd command's `--long` sets.
 */
export function zstandardParameters(options: CompressOptionsInterface): Record<number, number> {
    return {
        [NodeZlib.constants.ZSTD_c_checksumFlag]: 1,
        ...(options.level === undefined ? {} : { [NodeZlib.constants.ZSTD_c_compressionLevel]: options.level }),
        ...(options.longWindowBytes === undefined
            ? {}
            : {
                  [NodeZlib.constants.ZSTD_c_windowLog]: Math.log2(options.longWindowBytes),
                  [NodeZlib.constants.ZSTD_c_enableLongDistanceMatching]: 1,
              }),
    };
}

// A failure with its message.
export function compressionFailure(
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
export function failureOfCode(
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

// The four bytes every Zstandard frame opens with, 0xFD2FB528 little-endian.
export const ZstandardMagic = [0x28, 0xb5, 0x2f, 0xfd] as const;

// A skippable frame opens with 0x184D2A50 to 0x184D2A5F little-endian: any of sixteen first bytes, then these three.
export const SkippableMagicTail = [0x2a, 0x4d, 0x18] as const;

// A little-endian whole number of length bytes at offset, which the caller has checked are there.
export function littleEndianAt(bytes: Uint8Array, offset: number, length: number): number {
    let value = 0;
    for(let index = length - 1; index >= 0; index--) {
        value = value * 256 + (bytes[offset + index] ?? 0);
    }
    return value;
}

// Whether the bytes from offset to the end are the start of the expected bytes, as a frame cut off in its magic is.
export function isCutOffIn(bytes: Uint8Array, offset: number, expected: readonly number[]): boolean {
    const remaining = bytes.subarray(offset);
    return (
        remaining.length < expected.length &&
        remaining.every(function(byte, index) {
            return byte === expected[index];
        })
    );
}

// The decoder accepts its window bound as a base-two exponent. Leave its default in effect when none is requested.
export function zstandardDecoderParameters(maximumWindowBytes?: number): Record<number, number> {
    if(maximumWindowBytes === undefined) return {};
    const windowLog = Math.log2(maximumWindowBytes);
    if(!Number.isInteger(windowLog) || windowLog < 10 || windowLog > 30) {
        throw new RangeError('maximumWindowBytes must be a power of two from 1 KiB to 1 GiB');
    }
    return { [NodeZlib.constants.ZSTD_d_windowLogMax]: windowLog };
}

// Throws a RangeError for a maximumBytes that isn't a whole number from 0, the caller's defect.
export function refuseBadMaximum(options: DecompressOptionsInterface): void {
    if(options.maximumWindowBytes !== undefined && options.format !== 'Zstandard') {
        throw new RangeError('maximumWindowBytes is only supported for Zstandard');
    }
    if(options.maximumWindowBytes !== undefined) zstandardDecoderParameters(options.maximumWindowBytes);
    if(!Number.isSafeInteger(options.maximumBytes) || options.maximumBytes < 0) {
        throw new RangeError(`maximumBytes is a whole number from 0, not ${String(options.maximumBytes)}`);
    }
}

// RFC 8878 section 3.1.1. A single-segment frame uses its content size as its window.
// The caller supplies a complete frame header, including the optional dictionary and size fields.
export function zstandardWindowExceeds(bytes: Uint8Array, maximum: number): boolean {
    const descriptor = bytes[4] ?? 0;
    if((descriptor & 0x20) === 0) {
        const encoded = bytes[5] ?? 0;
        const base = 2 ** (10 + (encoded >> 3));
        return base + (base / 8) * (encoded & 7) > maximum;
    }
    const sizeBytes = 2 ** (descriptor >> 6);
    const dictionaryBytes = [0, 1, 2, 4][descriptor & 3] ?? 0;
    const size = littleEndianAt(bytes, 5 + dictionaryBytes, sizeBytes);
    return size + (sizeBytes === 2 ? 256 : 0) > maximum;
}
