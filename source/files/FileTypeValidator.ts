/**
 * Interface for file type validators.
 * Validators check that file content matches the claimed MIME type.
 */
export interface FileTypeValidatorInterface {
    /**
     * MIME type patterns this validator handles.
     * Example: ['image/*'], ['application/pdf'], ['video/*']
     */
    readonly patterns: string[];

    /**
     * Validates that the file content matches the claimed MIME type.
     *
     * The result may be a promise but does not have to be. Magic-byte validation reads an
     * ArrayBuffer the caller already holds, so every validator shipped here answers
     * synchronously; requiring a promise would make all three claim an asynchrony none of them
     * has, and oblige every caller to await a value that is already in hand. The union keeps the
     * door open for a validator that genuinely needs I/O, without taxing the ones that do not.
     *
     * @param mimeType The claimed MIME type from Content-Type header
     * @param data The file content as ArrayBuffer
     * @returns Validation result with detected type info
     */
    validate: (
        mimeType: string,
        data: ArrayBuffer,
    ) => FileValidationResultInterface | Promise<FileValidationResultInterface>;
}

// Result of file validation.
export interface FileValidationResultInterface {
    // Whether the file content is valid for the claimed type.
    valid: boolean;

    /**
     * The actual MIME type detected from file content.
     * Present when validation succeeds.
     */
    detectedMimeType?: string;

    /**
     * The correct file extension for the detected type.
     * Present when validation succeeds.
     */
    extension?: string;

    /**
     * Error message explaining why validation failed.
     * Present when validation fails.
     */
    error?: string;
}
