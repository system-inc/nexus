// Dependencies - Nexus
import type { FileTypeValidatorInterface } from '@nexus/source/file-types/FileTypeValidator';
import { ImageValidator } from '@nexus/source/file-types/ImageValidator';
import { PdfValidator } from '@nexus/source/file-types/PdfValidator';
import { VideoValidator } from '@nexus/source/file-types/VideoValidator';

/**
 * The file extensions that name an image format.
 *
 * Wider than the set any one validator recognizes, because this answers "did the caller mean an
 * image", not "can we parse it". A client that sends `application/octet-stream` for a `.heic` still
 * gets routed to the image validator, which is the point.
 */
export const ImageFileExtensions: ReadonlySet<string> = new Set([
    'jpg',
    'jpeg',
    'png',
    'gif',
    'webp',
    'bmp',
    'tiff',
    'ico',
    'avif',
    'heic',
    'heif',
    'svg',
]);

// The file extensions that name a video format. Same reasoning as the image set above.
export const VideoFileExtensions: ReadonlySet<string> = new Set([
    'mp4',
    'mov',
    'm4v',
    'webm',
    'mkv',
    'avi',
    'ogv',
    'flv',
    '3gp',
    '3g2',
]);

/**
 * The validator that should inspect a file, or null when nothing here can check it.
 *
 * Dispatches on the MIME type first and falls back to the extension, because a browser that cannot
 * identify a file sends `application/octet-stream` and the extension is then the only signal left.
 * Returning null rather than throwing keeps the decision separate from the policy: what to do about
 * an unvalidatable file belongs to the caller, which is why this returns a choice instead of a
 * verdict.
 *
 * @example
 * selectFileValidator('image/png', 'png') // Returns an ImageValidator
 * selectFileValidator('application/octet-stream', 'mp4') // Returns a VideoValidator
 * selectFileValidator('text/csv', 'csv') // Returns null
 */
export function selectFileValidator(mimeType: string, extension: string): FileTypeValidatorInterface | null {
    const normalizedExtension = extension.toLowerCase();
    const normalizedMimeType = mimeType || 'application/octet-stream';

    if(normalizedMimeType.startsWith('image/') || ImageFileExtensions.has(normalizedExtension)) {
        return new ImageValidator();
    }
    if(normalizedMimeType.startsWith('video/') || VideoFileExtensions.has(normalizedExtension)) {
        return new VideoValidator();
    }
    if(normalizedMimeType === 'application/pdf' || normalizedExtension === 'pdf') {
        return new PdfValidator();
    }

    return null;
}
