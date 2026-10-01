// Dependencies - Nexus
import type { FileTypeValidatorInterface, FileValidationResultInterface } from '@nexus/source/files/FileTypeValidator';

// Validates PDF files by checking for the PDF header magic bytes.
export class PdfValidator implements FileTypeValidatorInterface {
    readonly patterns = ['application/pdf'];

    validate(mimeType: string, data: ArrayBuffer): FileValidationResultInterface {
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
