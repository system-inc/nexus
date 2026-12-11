// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import type {
    FileTypeValidatorInterface,
    FileValidationResultInterface,
} from '@nexus/source/file-types/FileTypeValidator';
import { readFileTypeBrand } from '@nexus/source/file-types/MagicBytes';

/**
 * Validates video files by checking magic bytes.
 * Supports MP4, MOV, WebM, AVI, and MKV formats.
 */
export class VideoValidator implements FileTypeValidatorInterface {
    readonly patterns = ['video/*'];

    validate(mimeType: string, data: ArrayBuffer): FileValidationResultInterface {
        const bytes = new Uint8Array(data);

        if(bytes.length < 12) {
            return {
                valid: false,
                error: 'File too small to be a valid video',
            };
        }

        const detected = this.detectVideoType(bytes);
        if(!detected) {
            return {
                valid: false,
                error: 'Invalid video: unrecognized format',
            };
        }

        return {
            valid: true,
            detectedMimeType: `video/${detected.type}`,
            extension: detected.extension,
        };
    }

    private detectVideoType(bytes: Uint8Array): { type: string; extension: string } | null {
        // MP4/MOV/M4V: ftyp box at offset 4
        // Common brands: isom, iso2, mp41, mp42, M4V, qt
        if(bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
            const brand = readFileTypeBrand(bytes);

            // QuickTime MOV
            if(brand === 'qt  ') {
                return { type: 'quicktime', extension: 'mov' };
            }

            // M4V (Apple video)
            if(brand === 'M4V ' || brand === 'M4VP') {
                return { type: 'x-m4v', extension: 'm4v' };
            }

            // MP4 (most common brands)
            if(
                brand === 'isom' ||
                brand === 'iso2' ||
                brand === 'iso3' ||
                brand === 'iso4' ||
                brand === 'iso5' ||
                brand === 'iso6' ||
                brand === 'mp41' ||
                brand === 'mp42' ||
                brand === 'avc1' ||
                brand === 'dash' ||
                brand === 'msdh' ||
                brand === 'msix'
            ) {
                return { type: 'mp4', extension: 'mp4' };
            }

            // 3GP/3G2
            if(brand === '3gp4' || brand === '3gp5' || brand === '3gp6') {
                return { type: '3gpp', extension: '3gp' };
            }
            if(brand === '3g2a' || brand === '3g2b' || brand === '3g2c') {
                return { type: '3gpp2', extension: '3g2' };
            }

            // Generic MP4-like container
            return { type: 'mp4', extension: 'mp4' };
        }

        // WebM/MKV: Extensible Binary Meta Language (EBML) header (1A 45 DF A3)
        if(bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
            // Need to check DocType to distinguish WebM from MKV
            // WebM has DocType "webm", MKV has "matroska"
            const docType = this.findEbmlDocType(bytes);
            if(docType === 'webm') {
                return { type: 'webm', extension: 'webm' };
            }
            if(docType === 'matroska') {
                return { type: 'x-matroska', extension: 'mkv' };
            }
            // Default to WebM if we can't determine
            return { type: 'webm', extension: 'webm' };
        }

        // AVI: `RIFF....AVI`
        if(
            bytes[0] === 0x52 &&
            bytes[1] === 0x49 &&
            bytes[2] === 0x46 &&
            bytes[3] === 0x46 &&
            bytes[8] === 0x41 &&
            bytes[9] === 0x56 &&
            bytes[10] === 0x49 &&
            bytes[11] === 0x20
        ) {
            return { type: 'x-msvideo', extension: 'avi' };
        }

        // OGG Video: OggS header
        if(bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) {
            // Could be audio or video OGG, assume video for video/* pattern
            return { type: 'ogg', extension: 'ogv' };
        }

        // FLV: FLV header
        if(bytes[0] === 0x46 && bytes[1] === 0x4c && bytes[2] === 0x56 && bytes[3] === 0x01) {
            return { type: 'x-flv', extension: 'flv' };
        }

        return null;
    }

    private findEbmlDocType(bytes: Uint8Array): string | null {
        // DocType element ID is 0x4282
        // Search within first 100 bytes for DocType
        const searchLimit = Math.min(bytes.length, 100);

        /*
         * The scan stops 10 bytes short of the search limit. That margin is what keeps
         * the size and payload reads below in bounds today, so the explicit guards on
         * those reads are currently unreachable rather than redundant. Widening the scan
         * would find a DocType in the last few bytes of the window, which this migration
         * deliberately leaves alone.
         */
        for(let byteIndex = 0; byteIndex < searchLimit - 10; byteIndex++) {
            if(bytes[byteIndex] !== 0x42 || bytes[byteIndex + 1] !== 0x82) {
                continue;
            }

            // Found DocType element, read the string
            // Skip element ID (2 bytes) and size (variable)
            const sizeStart = byteIndex + 2;
            const firstSizeByte = bytes[sizeStart];

            /*
             * A DocType element whose size byte is past the end of the buffer is
             * truncated. Unreachable while the scan keeps its 10-byte margin, but the
             * previous code depended on that margin without saying so: it read undefined,
             * computed a NaN length, and was rejected only because every comparison
             * against NaN is false.
             */
            if(firstSizeByte === undefined) {
                return null;
            }

            let size: number;
            let dataStart: number;

            // Handle variable-length integer (VINT) encoding for size
            if(firstSizeByte & 0x80) {
                size = firstSizeByte & 0x7f;
                dataStart = sizeStart + 1;
            }
            else if(firstSizeByte & 0x40) {
                const secondSizeByte = bytes[sizeStart + 1];

                /*
                 * The two-byte form needs both bytes. Also unreachable behind the scan
                 * margin, and the more dangerous of the two if that margin ever moves: the
                 * missing byte read as zero rather than as NaN, so a truncated size decoded
                 * as a valid length of 0, passed the bounds check below, and returned an
                 * empty DocType as a parsed value.
                 */
                if(secondSizeByte === undefined) {
                    return null;
                }

                size = ((firstSizeByte & 0x3f) << 8) | secondSizeByte;
                dataStart = sizeStart + 2;
            }
            else {
                // Neither variable-length integer (VINT) width bit is set. Preserved from the original, which
                // fell through both branches and used the raw byte as the length.
                size = firstSizeByte;
                dataStart = sizeStart + 1;
            }

            if(dataStart + size <= bytes.length) {
                const docType = bytesToUtf8(bytes.slice(dataStart, dataStart + size));
                return docType.toLowerCase().trim();
            }
        }

        return null;
    }
}
