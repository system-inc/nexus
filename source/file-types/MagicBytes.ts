/*
 * Reading a file's leading bytes, shared by the validators that decide whether a file's magic number
 * agrees with the MIME type it claims. `ImageValidator`, `PdfValidator` and `VideoValidator` each live
 * in their own file beside this one and are chosen together by `selectFileValidator`.
 */

// Dependencies - Nexus
import { bytesToAscii } from '@nexus/source/encoding/ByteEncoding';

/**
 * The four-character brand that follows an `ftyp` box header, at bytes 8 through 11.
 *
 * Read through a subarray rather than four indexed lookups, so a buffer shorter than
 * 12 bytes yields a short string that matches no brand. Every caller already refuses
 * such a buffer, so this only decides what the unreachable case would do.
 */
export function readFileTypeBrand(bytes: Uint8Array): string {
    return bytesToAscii(bytes.subarray(8, 12));
}
