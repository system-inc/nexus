// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import type {
    FileTypeValidatorInterface,
    FileValidationResultInterface,
} from '@nexus/source/file-types/FileTypeValidator';
import { readFileTypeBrand } from '@nexus/source/file-types/MagicBytes';

/**
 * Validates image files by checking magic bytes.
 * Supports JPEG, PNG, GIF, WebP, and SVG formats.
 */
export class ImageValidator implements FileTypeValidatorInterface {
    readonly patterns = ['image/*'];

    validate(mimeType: string, data: ArrayBuffer): FileValidationResultInterface {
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

        // `ICO`: 00 00 01 00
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
        const text = bytesToUtf8(bytes.slice(0, checkLength));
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
