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

// Throws a RangeError for a level outside the format's range, the caller's defect.
export function refuseBadLevel(options: CompressOptionsInterface): void {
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
export function zstandardParameters(options: CompressOptionsInterface): Record<number, number> {
    return {
        [NodeZlib.constants.ZSTD_c_checksumFlag]: 1,
        ...(options.level === undefined ? {} : { [NodeZlib.constants.ZSTD_c_compressionLevel]: options.level }),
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

// Throws a RangeError for a maximumBytes that isn't a whole number from 0, the caller's defect.
export function refuseBadMaximum(options: DecompressOptionsInterface): void {
    if(!Number.isSafeInteger(options.maximumBytes) || options.maximumBytes < 0) {
        throw new RangeError(`maximumBytes is a whole number from 0, not ${String(options.maximumBytes)}`);
    }
}
