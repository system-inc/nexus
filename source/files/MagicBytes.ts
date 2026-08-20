/*
 * Reading a file's leading bytes to decide whether its content matches the type it claims.
 *
 * Three validators implementing one interface, always chosen together by `selectFileValidator` and
 * never imported individually. The split cost a reader three files to learn what one question is
 * answered here: does this file's magic number agree with its MIME type.
 */

// Dependencies - Nexus
import { bytesToAscii } from '@nexus/source/encoding/ByteEncoding';
import type { FileTypeValidatorInterface, FileValidationResultInterface } from '@nexus/source/files/FileTypeValidator';

/**
 * The four-character brand that follows an `ftyp` box header, at bytes 8 through 11.
 *
 * Read through a subarray rather than four indexed lookups, so a buffer shorter than
 * 12 bytes yields a short string that matches no brand. Every caller already refuses
 * such a buffer, so this only decides what the unreachable case would do.
 */
function readFileTypeBrand(bytes: Uint8Array): string {
    return bytesToAscii(bytes.subarray(8, 12));
}

/**
 * Validates image files by checking magic bytes.
 * Supports JPEG, PNG, GIF, WebP, and SVG formats.
 */
export class ImageValidator implements FileTypeValidatorInterface {
    readonly patterns = ['image/*'];

    async validate(mimeType: string, data: ArrayBuffer): Promise<FileValidationResultInterface> {
        const bytes = new Uint8Array(data);

        if(bytes.length < 12) {
            return {
                valid: false,
                error: 'File too small to be a valid image',
            };
        }

        const detected = this.detectImageType(bytes);
        if(!detected) {
            return {
                valid: false,
                error: 'Invalid image: unrecognized format',
            };
        }

        const claimedSubtype = mimeType.split('/')[1]?.toLowerCase();
        if(!this.typesMatch(claimedSubtype, detected.type)) {
            return {
                valid: false,
                error: `MIME type mismatch: claimed ${mimeType}, detected image/${detected.type}`,
            };
        }

        return {
            valid: true,
            detectedMimeType: `image/${detected.type}`,
            extension: detected.extension,
        };
    }

    private detectImageType(bytes: Uint8Array): { type: string; extension: string } | null {
        // JPEG: FF D8 FF
        if(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
            return { type: 'jpeg', extension: 'jpg' };
        }

        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if(
            bytes[0] === 0x89 &&
            bytes[1] === 0x50 &&
            bytes[2] === 0x4e &&
            bytes[3] === 0x47 &&
            bytes[4] === 0x0d &&
            bytes[5] === 0x0a &&
            bytes[6] === 0x1a &&
            bytes[7] === 0x0a
        ) {
            return { type: 'png', extension: 'png' };
        }

        // GIF: 47 49 46 38 (GIF8)
        if(bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
            return { type: 'gif', extension: 'gif' };
        }

        // WebP: 52 49 46 46 ... 57 45 42 50 (RIFF....WEBP)
        if(
            bytes[0] === 0x52 &&
            bytes[1] === 0x49 &&
            bytes[2] === 0x46 &&
            bytes[3] === 0x46 &&
            bytes[8] === 0x57 &&
            bytes[9] === 0x45 &&
            bytes[10] === 0x42 &&
            bytes[11] === 0x50
        ) {
            return { type: 'webp', extension: 'webp' };
        }

        // BMP: 42 4D (BM)
        if(bytes[0] === 0x42 && bytes[1] === 0x4d) {
            return { type: 'bmp', extension: 'bmp' };
        }

        // TIFF: 49 49 2A 00 (little endian) or 4D 4D 00 2A (big endian)
        if(
            (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
            (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
        ) {
            return { type: 'tiff', extension: 'tiff' };
        }

        // ICO: 00 00 01 00
        if(bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) {
            return { type: 'x-icon', extension: 'ico' };
        }

        // AVIF: Check for ftyp box with avif brand
        if(this.isAvif(bytes)) {
            return { type: 'avif', extension: 'avif' };
        }

        // HEIC/HEIF: Check for ftyp box with heic/heif brand
        const heicResult = this.isHeic(bytes);
        if(heicResult) {
            return heicResult;
        }

        // SVG: Check for XML/SVG markers in text
        const svgResult = this.isSvg(bytes);
        if(svgResult) {
            return { type: 'svg+xml', extension: 'svg' };
        }

        return null;
    }

    private isAvif(bytes: Uint8Array): boolean {
        // AVIF files have ftyp box with 'avif' brand
        if(bytes.length < 12) return false;

        // Check for ftyp box
        if(bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
            // Check for 'avif' brand
            const brand = readFileTypeBrand(bytes);
            return brand === 'avif' || brand === 'avis';
        }
        return false;
    }

    private isHeic(bytes: Uint8Array): { type: string; extension: string } | null {
        // HEIC/HEIF files have ftyp box with various brands
        if(bytes.length < 12) return null;

        // Check for ftyp box
        if(bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
            const brand = readFileTypeBrand(bytes);
            if(brand === 'heic' || brand === 'heix') {
                return { type: 'heic', extension: 'heic' };
            }
            if(brand === 'heif' || brand === 'hevx' || brand === 'mif1') {
                return { type: 'heif', extension: 'heif' };
            }
        }
        return null;
    }

    private isSvg(bytes: Uint8Array): boolean {
        // Check first 1000 bytes for SVG markers
        const checkLength = Math.min(bytes.length, 1000);
        const text = new TextDecoder().decode(bytes.slice(0, checkLength));
        const lowerText = text.toLowerCase();

        // SVG files typically start with <?xml or <svg
        if(lowerText.includes('<svg')) {
            return true;
        }
        if(lowerText.includes('<?xml') && lowerText.includes('svg')) {
            return true;
        }
        return false;
    }

    private typesMatch(claimed: string | undefined, detected: string): boolean {
        if(!claimed) return false;

        const claimedLower = claimed.toLowerCase();
        const detectedLower = detected.toLowerCase();

        // Exact match
        if(claimedLower === detectedLower) return true;

        // Handle jpeg/jpg equivalence
        if(
            (claimedLower === 'jpeg' || claimedLower === 'jpg') &&
            (detectedLower === 'jpeg' || detectedLower === 'jpg')
        ) {
            return true;
        }

        // Handle svg+xml variants
        if(
            (claimedLower === 'svg+xml' || claimedLower === 'svg') &&
            (detectedLower === 'svg+xml' || detectedLower === 'svg')
        ) {
            return true;
        }

        return false;
    }
}

// Validates PDF files by checking for the PDF header magic bytes.
export class PdfValidator implements FileTypeValidatorInterface {
    readonly patterns = ['application/pdf'];

    async validate(mimeType: string, data: ArrayBuffer): Promise<FileValidationResultInterface> {
        const bytes = new Uint8Array(data);

        if(bytes.length < 5) {
            return { valid: false, error: 'File too small to be a valid PDF' };
        }

        // PDF files start with %PDF-
        const header = new TextDecoder().decode(bytes.slice(0, 5));

        if(header !== '%PDF-') {
            return { valid: false, error: 'Invalid PDF: missing PDF header' };
        }

        // Optionally check for PDF version (e.g., %PDF-1.4, %PDF-2.0)
        const versionBytes = bytes.slice(5, 8);
        const version = new TextDecoder().decode(versionBytes);
        const versionMatch = version.match(/^(\d\.\d)/);

        if(!versionMatch) {
            // Some PDFs might not have a standard version format immediately
            // Still consider it valid if it has the %PDF- header
        }

        return {
            valid: true,
            detectedMimeType: 'application/pdf',
            extension: 'pdf',
        };
    }
}

/**
 * Validates video files by checking magic bytes.
 * Supports MP4, MOV, WebM, AVI, and MKV formats.
 */
export class VideoValidator implements FileTypeValidatorInterface {
    readonly patterns = ['video/*'];

    async validate(mimeType: string, data: ArrayBuffer): Promise<FileValidationResultInterface> {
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

        // WebM/MKV: EBML header (1A 45 DF A3)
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

        // AVI: RIFF....AVI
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

            // Handle VINT encoding for size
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
                // Neither VINT width bit is set. Preserved from the original, which
                // fell through both branches and used the raw byte as the length.
                size = firstSizeByte;
                dataStart = sizeStart + 1;
            }

            if(dataStart + size <= bytes.length) {
                const docType = new TextDecoder().decode(bytes.slice(dataStart, dataStart + size));
                return docType.toLowerCase().trim();
            }
        }

        return null;
    }
}
