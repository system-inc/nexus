// Dependencies - Nexus
import { bytesToUtf8 } from '@nexus/source/encoding/ByteEncoding';
import type {
    FileTypeValidatorInterface,
    FileValidationResultInterface,
} from '@nexus/source/file-types/FileTypeValidator';

// Validates PDF files by checking for the PDF header magic bytes.
export class PdfValidator implements FileTypeValidatorInterface {
    readonly patterns = ['application/pdf'];

    validate(mimeType: string, data: ArrayBuffer): FileValidationResultInterface {
        const bytes = new Uint8Array(data);

        if(bytes.length < 5) {
            return { valid: false, error: 'File too small to be a valid PDF' };
        }

        // PDF files start with %PDF-
        const header = bytesToUtf8(bytes.slice(0, 5));

        if(header !== '%PDF-') {
            return { valid: false, error: 'Invalid PDF: missing PDF header' };
        }

        // Optionally check for PDF version (e.g., %PDF-1.4, %PDF-2.0)
        const versionBytes = bytes.slice(5, 8);
        const version = bytesToUtf8(versionBytes);
        const versionMatch = /^(\d\.\d)/.exec(version);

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
